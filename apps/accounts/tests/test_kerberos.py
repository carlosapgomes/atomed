import logging
import socket
from types import SimpleNamespace

import pytest
from asysocks.unicomm.common.target import UniProto  # type: ignore[import-untyped]
from django.test import override_settings
from minikerberos.protocol.errors import KerberosError  # type: ignore[import-untyped]

from apps.accounts import kerberos
from apps.accounts.kerberos import (
    DEFINITIVE_AUTH_CODES,
    KRB_ERR_RESPONSE_TOO_BIG,
    MINIKERBEROS_SENTINEL_CODE,
    KerberosAuthResult,
    validate_password,
    validate_with_failover,
)


class _FakeKerberosError(KerberosError):  # type: ignore[misc]
    def __init__(self, code: int | None = None, *, raw_native_code: int | None = None) -> None:
        Exception.__init__(self, "kerberos error")
        if raw_native_code is not None:
            self.krb_err_msg = SimpleNamespace(native={"error-code": raw_native_code})
        if code is not None:
            self.errorcode = SimpleNamespace(value=code)


def test_validate_password_success_restores_socket_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    created_clients: list[object] = []
    protocols_used: list[object] = []

    class FakeClient:
        def __init__(self, cred: object, target: object) -> None:
            self.cred = cred
            self.target = target
            protocols_used.append(getattr(target, "protocol", None))
            created_clients.append(self)

        def get_TGT(self) -> str:
            assert socket.getdefaulttimeout() == 4
            return "tgt-discarded"

    monkeypatch.setattr(kerberos, "KerbrosClient", FakeClient)

    previous = socket.getdefaulttimeout()
    try:
        socket.setdefaulttimeout(1.5)
        result = validate_password("maria.silva@hospital.local", "secret", "dc1.hospital.local", 4)
        assert result == KerberosAuthResult(ok=True)
        assert socket.getdefaulttimeout() == 1.5
        assert protocols_used == [UniProto.CLIENT_UDP]
        assert len(created_clients) == 1
    finally:
        socket.setdefaulttimeout(previous)


def test_validate_password_retries_tcp_on_response_too_big(monkeypatch: pytest.MonkeyPatch) -> None:
    protocols_used: list[object] = []

    class FakeClient:
        def __init__(self, cred: object, target: object) -> None:
            self.protocol = getattr(target, "protocol", None)
            protocols_used.append(self.protocol)

        def get_TGT(self) -> None:
            if self.protocol is UniProto.CLIENT_UDP:
                raise _FakeKerberosError(raw_native_code=KRB_ERR_RESPONSE_TOO_BIG)

    monkeypatch.setattr(kerberos, "KerbrosClient", FakeClient)

    result = validate_password("12345678901@hospital.local", "secret", "dc1.hospital.local", 3)

    assert result == KerberosAuthResult(ok=True)
    assert protocols_used == [UniProto.CLIENT_UDP, UniProto.CLIENT_TCP]


def test_validate_password_maps_sentinel_code_to_transport(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeClient:
        def __init__(self, cred: object, target: object) -> None:
            pass

        def get_TGT(self) -> None:
            raise _FakeKerberosError(raw_native_code=MINIKERBEROS_SENTINEL_CODE)

    monkeypatch.setattr(kerberos, "KerbrosClient", FakeClient)

    result = validate_password("maria.silva@hospital.local", "secret", "dc1.hospital.local", 3)

    assert result == KerberosAuthResult(ok=False, code=None, reason="kdc_unreachable")


def test_validate_password_maps_timeout_and_oserror(monkeypatch: pytest.MonkeyPatch) -> None:
    class TimeoutClient:
        def __init__(self, cred: object, target: object) -> None:
            pass

        def get_TGT(self) -> None:
            raise TimeoutError("timed out")

    monkeypatch.setattr(kerberos, "KerbrosClient", TimeoutClient)
    assert validate_password("a@b.local", "pw", "dc1", 2) == KerberosAuthResult(
        ok=False, reason="kdc_timeout"
    )

    class OSErrorClient:
        def __init__(self, cred: object, target: object) -> None:
            pass

        def get_TGT(self) -> None:
            raise OSError("network unreachable")

    monkeypatch.setattr(kerberos, "KerbrosClient", OSErrorClient)
    assert validate_password("a@b.local", "pw", "dc1", 2) == KerberosAuthResult(
        ok=False, reason="kdc_unreachable"
    )


def test_validate_password_never_logs_upn_or_password(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    class OkClient:
        def __init__(self, cred: object, target: object) -> None:
            pass

        def get_TGT(self) -> None:
            return None

    monkeypatch.setattr(kerberos, "KerbrosClient", OkClient)

    with caplog.at_level(logging.INFO, logger=kerberos.logger.name):
        validate_password("medico.secreto@hospital.local", "MinhaSenha123!", "dc1.local", 3)

    assert "medico.secreto" not in caplog.text
    assert "MinhaSenha123!" not in caplog.text
    assert "dc=dc1.local" in caplog.text


@pytest.mark.parametrize("reason", ["kdc_unreachable", "kdc_timeout"])
def test_validate_with_failover_advances_only_on_transport_errors(reason: str) -> None:
    calls: list[str] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        calls.append(dc)
        if dc == "dc1.local":
            return KerberosAuthResult(False, reason=reason)
        return KerberosAuthResult(True)

    with override_settings(
        AD_DCS=["dc1.local", "dc2.local"],
        AD_KDC_TIMEOUT=2,
        KERBEROS_CLIENT_FACTORY=fake_factory,
    ):
        result = validate_with_failover("maria.silva@hospital.local", "pw")

    assert result == KerberosAuthResult(ok=True)
    assert calls == ["dc1.local", "dc2.local"]


@pytest.mark.parametrize("code", sorted(DEFINITIVE_AUTH_CODES))
def test_validate_with_failover_stops_immediately_on_definitive_codes(code: int) -> None:
    calls: list[str] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        calls.append(dc)
        return KerberosAuthResult(False, code=code, reason="kdc_error")

    with override_settings(
        AD_DCS=["dc1.local", "dc2.local"],
        KERBEROS_CLIENT_FACTORY=fake_factory,
    ):
        result = validate_with_failover("maria.silva@hospital.local", "wrong")

    assert result == KerberosAuthResult(False, code=code, reason="kdc_error")
    assert calls == ["dc1.local"]


def test_validate_with_failover_returns_all_kdcs_unreachable_when_exhausted() -> None:
    calls: list[str] = []

    def fake_factory(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
        calls.append(dc)
        return KerberosAuthResult(False, reason="kdc_timeout")

    with override_settings(
        AD_DCS=["dc1.local", "dc2.local"],
        KERBEROS_CLIENT_FACTORY=fake_factory,
    ):
        result = validate_with_failover("maria.silva@hospital.local", "pw")

    assert result == KerberosAuthResult(False, reason="all_kdcs_unreachable")
    assert calls == ["dc1.local", "dc2.local"]
