from io import StringIO
from pathlib import Path

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings

from apps.accounts.kerberos import KerberosAuthResult
from apps.accounts.models import User


@pytest.mark.django_db
def test_seed_admin_is_idempotent_and_creates_local_superuser(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DJANGO_SUPERUSER_USERNAME", "  Admin.Local ")
    monkeypatch.setenv("DJANGO_SUPERUSER_PASSWORD", "super-secret-pass")

    out_first = StringIO()
    call_command("seed_admin", stdout=out_first)

    out_second = StringIO()
    call_command("seed_admin", stdout=out_second)

    assert User.objects.filter(username="admin.local").count() == 1
    admin = User.objects.get(username="admin.local")
    assert admin.is_superuser is True
    assert admin.is_staff is True
    assert admin.is_active is True
    assert admin.ad_upn is None
    assert admin.account_status == User.AccountStatus.ACTIVE
    assert admin.check_password("super-secret-pass") is True
    assert "Superuser created: admin.local" in out_first.getvalue()
    assert "Superuser updated: admin.local" in out_second.getvalue()


@pytest.mark.django_db
def test_seed_admin_reads_password_file_and_repairs_altered_flags(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    pw_file = tmp_path / "admin_pw"
    pw_file.write_text("file-secret-pass\n", encoding="utf-8")

    monkeypatch.setenv("DJANGO_SUPERUSER_USERNAME", "root.atomed")
    monkeypatch.setenv("DJANGO_SUPERUSER_PASSWORD_FILE", str(pw_file))
    monkeypatch.delenv("DJANGO_SUPERUSER_PASSWORD", raising=False)

    call_command("seed_admin", stdout=StringIO())
    admin = User.objects.get(username="root.atomed")
    admin.is_superuser = False
    admin.ad_upn = "root@hospital.local"
    admin.account_status = User.AccountStatus.BLOCKED
    admin.save()

    call_command("seed_admin", stdout=StringIO())
    admin.refresh_from_db()
    assert admin.is_superuser is True
    assert admin.ad_upn is None
    assert admin.account_status == User.AccountStatus.ACTIVE
    assert admin.check_password("file-secret-pass") is True


@pytest.mark.django_db
def test_seed_admin_requires_username_and_password(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DJANGO_SUPERUSER_USERNAME", raising=False)
    monkeypatch.delenv("DJANGO_SUPERUSER_PASSWORD", raising=False)
    monkeypatch.delenv("DJANGO_SUPERUSER_PASSWORD_FILE", raising=False)

    with pytest.raises(CommandError):
        call_command("seed_admin")


def test_ad_check_uses_configured_factory_and_never_echoes_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[tuple[str, str, str, int]] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        seen.append((upn, password, dc, timeout))
        if dc == "dc1.local":
            return KerberosAuthResult(ok=True)
        return KerberosAuthResult(ok=False, reason="kdc_timeout")

    monkeypatch.setattr("getpass.getpass", lambda _prompt: "ad-secret-value")
    out = StringIO()

    with override_settings(
        AD_DCS=["dc1.local", "dc2.local"],
        AD_KDC_TIMEOUT=5,
        KERBEROS_CLIENT_FACTORY=fake_factory,
    ):
        call_command("ad_check", upn="maria.silva@hospital.local", stdout=out)

    output = out.getvalue()
    assert seen == [
        ("maria.silva@hospital.local", "ad-secret-value", "dc1.local", 5),
        ("maria.silva@hospital.local", "ad-secret-value", "dc2.local", 5),
    ]
    assert "dc=dc1.local result=ok" in output
    assert "dc=dc2.local result=falha code=None reason=kdc_timeout" in output
    assert "ad-secret-value" not in output


def test_ad_check_rejects_invalid_upn_before_prompt(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail_if_called(_prompt: str) -> str:
        raise AssertionError("getpass should not be called for invalid UPN")

    monkeypatch.setattr("getpass.getpass", fail_if_called)

    with override_settings(AD_DCS=["dc1.local"]):
        with pytest.raises(CommandError):
            call_command("ad_check", upn="invalido-sem-arroba")
