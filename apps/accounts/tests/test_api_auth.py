from datetime import timedelta
from typing import Any

import pytest
from django.conf import settings
from django.core.cache import cache
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.kerberos import KerberosAuthResult
from apps.accounts.models import User
from apps.accounts.ratelimit import is_login_locked


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    cache.clear()


def test_session_settings_configured_for_long_renewable_sessions() -> None:
    assert settings.SESSION_COOKIE_AGE == 30 * 24 * 60 * 60
    assert settings.SESSION_SAVE_EVERY_REQUEST is True


@pytest.mark.django_db
def test_auth_csrf_login_me_and_logout_flow_with_csrf_and_session() -> None:
    user = User.objects.create_user(
        username="maria.silva",
        ad_upn="maria.silva@hospital.local",
        first_name="Maria",
        last_name="Silva",
        professional_registration_number="CRM-BA 12345",
        department="Cirurgia Geral",
    )

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        return KerberosAuthResult(ok=(upn == "maria.silva@hospital.local" and password == "secret"))

    client = Client(enforce_csrf_checks=True)

    assert client.get("/api/auth/me").status_code == 401
    assert (
        client.post(
            "/api/auth/login",
            data={"username": "maria.silva", "password": "secret"},
            content_type="application/json",
        ).status_code
        == 403
    )

    csrf_resp = client.get("/api/auth/csrf")
    assert csrf_resp.status_code == 200
    assert csrf_resp.json() == {"ok": True}
    csrf_token = client.cookies["csrftoken"].value

    with override_settings(AD_DCS=["dc1.local"], KERBEROS_CLIENT_FACTORY=fake_factory):
        login_resp = client.post(
            "/api/auth/login",
            data={"username": "  Maria.Silva ", "password": "secret"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

    assert login_resp.status_code == 200
    assert login_resp.json() == {
        "id": user.pk,
        "username": "maria.silva",
        "display_name": "Maria Silva",
        "professional_registration_number": "CRM-BA 12345",
        "department": "Cirurgia Geral",
        "is_staff": False,
        "is_team_lead": False,
    }
    assert settings.SESSION_COOKIE_NAME in client.cookies

    session = client.session
    initial_expiry = session.get_expiry_date()
    assert initial_expiry > timezone.now() + timedelta(days=29)

    me_resp = client.get("/api/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json() == login_resp.json()
    assert settings.SESSION_COOKIE_NAME in me_resp.cookies

    logout_no_csrf = client.post("/api/auth/logout")
    assert logout_no_csrf.status_code == 403

    rotated_csrf = client.cookies["csrftoken"].value
    logout_resp = client.post("/api/auth/logout", HTTP_X_CSRFTOKEN=rotated_csrf)
    assert logout_resp.status_code == 200
    assert logout_resp.json() == {"ok": True}

    assert client.get("/api/auth/me").status_code == 401


@pytest.mark.django_db
def test_auth_login_enforces_anti_lockout_and_clears_failures_on_success() -> None:
    User.objects.create_user(
        username="joao.souza",
        ad_upn="joao.souza@hospital.local",
    )
    kdc_calls: list[str] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        kdc_calls.append(password)
        if password == "correta":
            return KerberosAuthResult(ok=True)
        return KerberosAuthResult(ok=False, code=24, reason="kdc_error")

    client = Client()
    with override_settings(
        LOGIN_ATTEMPTS_LIMIT=2,
        AD_DCS=["dc1.local"],
        KERBEROS_CLIENT_FACTORY=fake_factory,
    ):
        resp1 = client.post(
            "/api/auth/login",
            data={"username": "joao.souza", "password": "errada"},
            content_type="application/json",
        )
        assert resp1.status_code == 401
        assert resp1.json() == {"detail": "Credenciais inválidas."}

        resp2 = client.post(
            "/api/auth/login",
            data={"username": "joao.souza", "password": "errada"},
            content_type="application/json",
        )
        assert resp2.status_code == 401
        assert resp2.json() == {"detail": "Credenciais inválidas."}

        resp_locked = client.post(
            "/api/auth/login",
            data={"username": "joao.souza", "password": "correta"},
            content_type="application/json",
        )
        assert resp_locked.status_code == 401
        assert resp_locked.json() == {"detail": "Credenciais inválidas."}
        assert kdc_calls == ["errada", "errada"]

        cache.clear()
        resp_fail_once = client.post(
            "/api/auth/login",
            data={"username": "joao.souza", "password": "errada"},
            content_type="application/json",
        )
        assert resp_fail_once.status_code == 401

        resp_ok = client.post(
            "/api/auth/login",
            data={"username": "joao.souza", "password": "correta"},
            content_type="application/json",
        )
        assert resp_ok.status_code == 200
        assert is_login_locked(resp_ok.wsgi_request, "joao.souza") is False


@pytest.mark.django_db
@pytest.mark.parametrize("reason", ["kdc_timeout", "kdc_unreachable"])
def test_auth_login_returns_503_on_kerberos_outage_without_lockout(reason: str) -> None:
    User.objects.create_user(
        username="ana.costa",
        ad_upn="ana.costa@hospital.local",
    )
    state: dict[str, Any] = {"available": False}

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        if not state["available"]:
            return KerberosAuthResult(ok=False, reason=reason)
        return KerberosAuthResult(ok=True)

    client = Client()
    with override_settings(
        LOGIN_ATTEMPTS_LIMIT=2,
        AD_DCS=["dc1.local"],
        KERBEROS_CLIENT_FACTORY=fake_factory,
    ):
        for _ in range(3):
            resp = client.post(
                "/api/auth/login",
                data={"username": "ana.costa", "password": "secret"},
                content_type="application/json",
            )
            assert resp.status_code == 503
            assert resp.json() == {
                "detail": "Serviço de autenticação temporariamente indisponível."
            }
            assert is_login_locked(resp.wsgi_request, "ana.costa") is False

        state["available"] = True
        recovered = client.post(
            "/api/auth/login",
            data={"username": "ana.costa", "password": "secret"},
            content_type="application/json",
        )
        assert recovered.status_code == 200


@pytest.mark.django_db
def test_auth_login_allows_local_superuser_and_rejects_blocked_user() -> None:
    admin = User.objects.create_superuser(
        username="admin.local",
        password="local-password",
    )
    User.objects.create_user(
        username="bloqueado",
        ad_upn="bloqueado@hospital.local",
        account_status=User.AccountStatus.BLOCKED,
    )

    client = Client()
    admin_resp = client.post(
        "/api/auth/login",
        data={"username": "admin.local", "password": "local-password"},
        content_type="application/json",
    )
    assert admin_resp.status_code == 200
    assert admin_resp.json()["id"] == admin.pk
    assert admin_resp.json()["is_staff"] is True

    client.post("/api/auth/logout")
    blocked_resp = client.post(
        "/api/auth/login",
        data={"username": "bloqueado", "password": "any"},
        content_type="application/json",
    )
    assert blocked_resp.status_code == 401


@pytest.mark.django_db
def test_auth_me_exposes_is_team_lead_without_is_staff() -> None:
    team_lead = User.objects.create_user(
        username="chefe.equipe",
        ad_upn="chefe.equipe@hospital.local",
        is_team_lead=True,
        is_staff=False,
    )
    client = Client()
    client.force_login(team_lead)

    resp = client.get("/api/auth/me")
    assert resp.status_code == 200
    assert resp.json()["is_team_lead"] is True
    assert resp.json()["is_staff"] is False
