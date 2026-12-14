import pytest
from django.contrib.auth import authenticate
from django.test import RequestFactory, override_settings

from apps.accounts.backends import KerberosBackend, LocalAccountBackend
from apps.accounts.kerberos import KerberosAuthResult
from apps.accounts.models import User


@pytest.mark.django_db
def test_kerberos_backend_authenticates_active_ad_user_with_normalized_username(
    rf: RequestFactory,
) -> None:
    user = User.objects.create_user(username="maria.silva", ad_upn="maria.silva@hospital.local")
    seen: list[tuple[str, str, str, int]] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        seen.append((upn, password, dc, timeout))
        return KerberosAuthResult(ok=True)

    request = rf.post("/login")
    with override_settings(AD_DCS=["dc1.local"], KERBEROS_CLIENT_FACTORY=fake_factory):
        authed = authenticate(request, username="  Maria.Silva ", password="ad-password")

    assert authed == user
    assert seen == [("maria.silva@hospital.local", "ad-password", "dc1.local", 3)]
    assert not getattr(request, "kerberos_unavailable", False)


@pytest.mark.django_db
def test_kerberos_backend_skips_kdc_for_blocked_inactive_missing_or_without_upn(
    rf: RequestFactory,
) -> None:
    User.objects.create_user(
        username="bloqueado.ad",
        ad_upn="bloqueado@hospital.local",
        account_status=User.AccountStatus.BLOCKED,
    )
    User.objects.create_user(
        username="inativo.ad",
        ad_upn="inativo@hospital.local",
        is_active=False,
    )
    User.objects.create_user(username="sem.upn.vazio", ad_upn="")
    User.objects.create_user(username="sem.upn.nulo", ad_upn=None)

    calls: list[str] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        calls.append(upn)
        return KerberosAuthResult(ok=True)

    backend = KerberosBackend()
    request = rf.post("/login")
    with override_settings(AD_DCS=["dc1.local"], KERBEROS_CLIENT_FACTORY=fake_factory):
        assert backend.authenticate(request, username="nao.existe", password="pw") is None
        assert backend.authenticate(request, username="bloqueado.ad", password="pw") is None
        assert backend.authenticate(request, username="inativo.ad", password="pw") is None
        assert backend.authenticate(request, username="sem.upn.vazio", password="pw") is None
        assert backend.authenticate(request, username="sem.upn.nulo", password="pw") is None

    assert calls == []


@pytest.mark.django_db
@pytest.mark.parametrize("reason", ["kdc_unreachable", "kdc_timeout"])
def test_kerberos_backend_marks_request_unavailable_on_kdc_outage(
    rf: RequestFactory, reason: str
) -> None:
    User.objects.create_user(username="12345678901", ad_upn="12345678901@hospital.local")

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        return KerberosAuthResult(False, reason=reason)

    request = rf.post("/login")
    with override_settings(AD_DCS=["dc1.local"], KERBEROS_CLIENT_FACTORY=fake_factory):
        authed = KerberosBackend().authenticate(request, username="12345678901", password="pw")

    assert authed is None
    assert getattr(request, "kerberos_unavailable", False) is True


@pytest.mark.django_db
def test_kerberos_backend_does_not_mark_unavailable_on_invalid_credentials(
    rf: RequestFactory,
) -> None:
    User.objects.create_user(username="maria.silva", ad_upn="maria.silva@hospital.local")

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        return KerberosAuthResult(False, code=24, reason="kdc_error")

    request = rf.post("/login")
    with override_settings(AD_DCS=["dc1.local"], KERBEROS_CLIENT_FACTORY=fake_factory):
        authed = KerberosBackend().authenticate(request, username="maria.silva", password="wrong")

    assert authed is None
    assert getattr(request, "kerberos_unavailable", False) is False


@pytest.mark.django_db
def test_local_account_backend_accepts_only_active_superuser_without_ad_upn(
    rf: RequestFactory,
) -> None:
    admin_none = User.objects.create_superuser(
        username="admin.local",
        password="local-secret-password",
    )
    admin_blank = User.objects.create_superuser(
        username="admin.blank",
        password="local-secret-password",
        ad_upn="",
    )
    regular_user = User.objects.create_user(
        username="medico.sem.upn",
        password="local-secret-password",
        ad_upn=None,
    )
    ad_superuser = User.objects.create_superuser(
        username="admin.com.upn",
        password="local-secret-password",
        ad_upn="admin@hospital.local",
    )
    blocked_superuser = User.objects.create_superuser(
        username="admin.bloqueado",
        password="local-secret-password",
        account_status=User.AccountStatus.BLOCKED,
    )

    backend = LocalAccountBackend()
    request = rf.post("/admin/login/")

    assert (
        backend.authenticate(request, username="  Admin.Local ", password="local-secret-password")
        == admin_none
    )
    assert (
        backend.authenticate(request, username="admin.blank", password="local-secret-password")
        == admin_blank
    )
    assert (
        backend.authenticate(request, username="medico.sem.upn", password="local-secret-password")
        is None
    )
    assert (
        backend.authenticate(request, username="admin.com.upn", password="local-secret-password")
        is None
    )
    assert (
        backend.authenticate(request, username="admin.bloqueado", password="local-secret-password")
        is None
    )
    assert backend.authenticate(request, username="admin.local", password="wrong") is None
    assert backend.authenticate(request, username="inexistente", password="wrong") is None
    assert ad_superuser.is_superuser is True
    assert regular_user.is_superuser is False
    assert blocked_superuser.account_status == User.AccountStatus.BLOCKED


@pytest.mark.django_db
def test_kerberos_backend_get_user_respects_account_status() -> None:
    active = User.objects.create_user(username="ativo", account_status=User.AccountStatus.ACTIVE)
    blocked = User.objects.create_user(
        username="bloqueado",
        account_status=User.AccountStatus.BLOCKED,
    )

    backend = KerberosBackend()
    assert backend.get_user(active.pk) == active
    assert backend.get_user(blocked.pk) is None
    assert backend.get_user(999999) is None
