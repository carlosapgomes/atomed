from collections.abc import Iterator

import pytest
from django.contrib import admin
from django.core.cache import cache
from django.test import Client, override_settings
from django.urls import reverse

from apps.accounts.kerberos import KerberosAuthResult
from apps.accounts.models import User
from config.admin import AtoMedAdminSite


@pytest.fixture(autouse=True)
def _clear_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


def test_admin_site_configuration() -> None:
    assert isinstance(admin.site, AtoMedAdminSite)
    assert admin.site.site_header == "AtoMed — Administração"
    assert admin.site.site_title == "AtoMed Admin"
    assert admin.site.index_title == "Gestão do Sistema"


@pytest.mark.django_db
def test_admin_login_renders_institutional_title_and_palette(client: Client) -> None:
    response = client.get(reverse("admin:login"))

    assert response.status_code == 200
    html = response.content.decode("utf-8")
    assert "AtoMed — Administração" in html
    assert "AtoMed Admin" in html
    assert "#0F766E" in html
    assert "#115E59" in html


@pytest.mark.django_db
def test_admin_index_renders_gestao_do_sistema_and_palette(client: Client) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    client.force_login(superuser)

    response = client.get(reverse("admin:index"))

    assert response.status_code == 200
    html = response.content.decode("utf-8")
    assert "Gestão do Sistema" in html
    assert "AtoMed — Administração" in html
    assert "#0F766E" in html


@pytest.mark.django_db
@override_settings(
    LOGIN_ATTEMPTS_LIMIT=2,
    LOGIN_ATTEMPTS_WINDOW_SECONDS=300,
    LOGIN_LOCKOUT_SECONDS=300,
)
def test_admin_login_antilockout_blocks_local_superuser_with_generic_error(
    client: Client,
) -> None:
    User.objects.create_superuser(username="admin.local", password="correct-password")
    login_url = reverse("admin:login")

    for _ in range(2):
        resp = client.post(login_url, {"username": "admin.local", "password": "wrong-password"})
        assert resp.status_code == 200

    # Mesmo com a senha correta, a tentativa excedente é bloqueada localmente.
    blocked_resp = client.post(
        login_url,
        {"username": "Admin.Local", "password": "correct-password"},
    )
    assert blocked_resp.status_code == 200
    html = blocked_resp.content.decode("utf-8").lower()
    assert "bloque" not in html
    assert "lockout" not in html


@pytest.mark.django_db
@override_settings(
    AD_DCS=["dc1.local"],
    LOGIN_ATTEMPTS_LIMIT=2,
    LOGIN_ATTEMPTS_WINDOW_SECONDS=300,
    LOGIN_LOCKOUT_SECONDS=300,
)
def test_admin_login_antilockout_prevents_kdc_traffic_after_limit(client: Client) -> None:
    User.objects.create_superuser(
        username="medico.admin",
        ad_upn="medico.admin@hospital.local",
        is_staff=True,
    )
    kdc_calls = 0

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        nonlocal kdc_calls
        kdc_calls += 1
        return KerberosAuthResult(ok=False, code=24, reason="kdc_error")

    login_url = reverse("admin:login")
    with override_settings(KERBEROS_CLIENT_FACTORY=fake_factory):
        for _ in range(2):
            resp = client.post(login_url, {"username": "medico.admin", "password": "wrong"})
            assert resp.status_code == 200

        assert kdc_calls == 2

        blocked_resp = client.post(
            login_url, {"username": "medico.admin", "password": "any-password"}
        )

    assert blocked_resp.status_code == 200
    assert kdc_calls == 2


@pytest.mark.django_db
@override_settings(
    LOGIN_ATTEMPTS_LIMIT=3,
    LOGIN_ATTEMPTS_WINDOW_SECONDS=300,
    LOGIN_LOCKOUT_SECONDS=300,
)
def test_admin_login_clears_failures_on_success_and_ignores_empty_password(
    client: Client,
) -> None:
    User.objects.create_superuser(username="admin.local", password="correct-password")
    login_url = reverse("admin:login")

    # Senha vazia é erro de formulário, não falha de credencial.
    empty_resp = client.post(login_url, {"username": "admin.local", "password": ""})
    assert empty_resp.status_code == 200

    # Duas falhas reais (abaixo do limite 3) seguidas de sucesso zeram o contador.
    for _ in range(2):
        assert (
            client.post(login_url, {"username": "admin.local", "password": "wrong"}).status_code
            == 200
        )

    success_resp = client.post(
        login_url, {"username": "admin.local", "password": "correct-password"}
    )
    assert success_resp.status_code == 302
    assert cache.get("login:failures:user:admin.local") is None


@pytest.mark.django_db
@override_settings(
    AD_DCS=["dc1.local"],
    LOGIN_ATTEMPTS_LIMIT=2,
    LOGIN_ATTEMPTS_WINDOW_SECONDS=300,
    LOGIN_LOCKOUT_SECONDS=300,
)
def test_admin_login_does_not_lock_on_kdc_outage(client: Client) -> None:
    User.objects.create_superuser(
        username="medico.ad",
        ad_upn="medico.ad@hospital.local",
        is_staff=True,
    )

    def unavailable_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        return KerberosAuthResult(ok=False, reason="kdc_unreachable")

    login_url = reverse("admin:login")
    with override_settings(KERBEROS_CLIENT_FACTORY=unavailable_factory):
        for _ in range(3):
            resp = client.post(login_url, {"username": "medico.ad", "password": "some-password"})
            assert resp.status_code == 200

    assert cache.get("login:failures:user:medico.ad") is None
    assert cache.get("login:lockout:user:medico.ad") is None


@pytest.mark.django_db
def test_team_lead_without_staff_cannot_access_admin(client: Client) -> None:
    team_lead = User.objects.create_user(
        username="chefe.equipe",
        password="secret-password",
        is_team_lead=True,
        is_staff=False,
    )
    client.force_login(team_lead)

    index_resp = client.get(reverse("admin:index"))
    assert index_resp.status_code == 302
    assert reverse("admin:login") in index_resp.headers["Location"]

    users_resp = client.get(reverse("admin:accounts_user_changelist"))
    assert users_resp.status_code == 302
    assert reverse("admin:login") in users_resp.headers["Location"]

    anon_client = Client()
    login_resp = anon_client.post(
        reverse("admin:login"),
        {"username": "chefe.equipe", "password": "secret-password"},
    )
    assert login_resp.status_code == 200
