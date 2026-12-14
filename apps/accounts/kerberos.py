"""Cliente Kerberos AD via minikerberos com failover restrito a transporte."""

import logging
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, cast

from asysocks.unicomm.common.target import UniProto  # type: ignore[import-untyped]
from django.conf import settings
from django.utils.module_loading import import_string
from minikerberos.client import KerbrosClient  # type: ignore[import-untyped]
from minikerberos.common.creds import KerberosCredential  # type: ignore[import-untyped]
from minikerberos.common.target import KerberosTarget  # type: ignore[import-untyped]
from minikerberos.protocol.errors import KerberosError  # type: ignore[import-untyped]

logger = logging.getLogger(__name__)

# Códigos KRB-ERROR definitivos (RFC 4120): não repetir em outro DC para evitar lockout no AD.
DEFINITIVE_AUTH_CODES: frozenset[int] = frozenset({6, 18, 23, 24, 37})
KRB_ERR_RESPONSE_TOO_BIG = 52
# Sentinela do minikerberos 0.4.9 quando o código bruto não converte ao enum KerberosErrorCode.
MINIKERBEROS_SENTINEL_CODE = 0xFFFFFF
TRANSPORT_REASONS: frozenset[str] = frozenset({"kdc_unreachable", "kdc_timeout"})

ClientFactory = Callable[[str, str, str, int], "KerberosAuthResult"]

# ``socket.setdefaulttimeout`` é global ao processo; serializamos a janela do AS-REQ.
_ATTEMPT_TIMEOUT_LOCK = threading.Lock()


@dataclass(frozen=True)
class KerberosAuthResult:
    """Resultado imutável de uma validação Kerberos contra um KDC."""

    ok: bool
    code: int | None = None
    reason: str | None = None


def _split_upn(upn: str) -> tuple[str, str]:
    """Divide UPN ``usuario@dominio`` em ``(principal, REALM)``."""
    principal, separator, suffix = upn.rpartition("@")
    if not separator or not principal or not suffix:
        raise ValueError(f"UPN inválido (esperado usuario@dominio): {upn!r}")
    return principal, suffix.upper()


def _extract_minikerberos_code(exc: BaseException) -> int | None:
    """Extrai código KRB-ERROR dos atributos da exceção do minikerberos 0.4.9."""
    for carrier_attr in ("krb_err_msg", "krb_error", "error", "err"):
        carrier = getattr(exc, carrier_attr, None)
        if carrier is None:
            continue
        native = getattr(carrier, "native", None)
        if native is None and isinstance(carrier, dict):
            native = carrier
        if isinstance(native, dict):
            raw = native.get("error-code")
            if isinstance(raw, int):
                return None if raw == MINIKERBEROS_SENTINEL_CODE else raw

    for attr in ("errorcode", "error_code", "code"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return None if value == MINIKERBEROS_SENTINEL_CODE else value
        if value is not None:
            enum_value = getattr(value, "value", None)
            if isinstance(enum_value, int):
                return None if enum_value == MINIKERBEROS_SENTINEL_CODE else enum_value

    return None


def _classify_kerberos_error(exc: KerberosError) -> KerberosAuthResult:
    code = _extract_minikerberos_code(exc)
    if code is None:
        return KerberosAuthResult(False, reason="kdc_unreachable")
    return KerberosAuthResult(False, code=code, reason="kdc_error")


def _authenticate_once(
    principal: str,
    realm: str,
    password: str,
    dc: str,
    timeout: int,
    protocol: Any,
) -> None:
    """Executa um AS-REQ e descarta o TGT imediatamente após validação."""
    cred = KerberosCredential()
    cred.username = principal
    cred.domain = realm
    cred.password = password

    target = KerberosTarget(dc, protocol=protocol, timeout=timeout)
    target.domain = realm

    client = KerbrosClient(cred, target)

    with _ATTEMPT_TIMEOUT_LOCK:
        previous_timeout = socket.getdefaulttimeout()
        socket.setdefaulttimeout(timeout)
        try:
            client.get_TGT()
        finally:
            socket.setdefaulttimeout(previous_timeout)


def _attempt_once(
    principal: str,
    realm: str,
    password: str,
    dc: str,
    timeout: int,
    protocol: Any,
) -> KerberosAuthResult:
    start = time.perf_counter()
    try:
        _authenticate_once(principal, realm, password, dc, timeout, protocol)
        result = KerberosAuthResult(ok=True)
    except KerberosError as exc:
        result = _classify_kerberos_error(exc)
    except TimeoutError:
        result = KerberosAuthResult(False, reason="kdc_timeout")
    except OSError:
        result = KerberosAuthResult(False, reason="kdc_unreachable")
    latency_ms = (time.perf_counter() - start) * 1000
    log = logger.warning if not result.ok else logger.info
    log(
        "kerberos_attempt dc=%s protocol=%s result=%s code=%s reason=%s latency_ms=%.0f",
        dc,
        "udp" if protocol is UniProto.CLIENT_UDP else "tcp",
        "ok" if result.ok else "falha",
        result.code if result.code is not None else "-",
        result.reason if result.reason is not None else "-",
        latency_ms,
    )
    return result


def validate_password(upn: str, password: str, dc: str, timeout: int) -> KerberosAuthResult:
    """Valida senha no AD via AS-REQ contra um DC (UDP com retry TCP em KRB-ERROR 52)."""
    principal, realm = _split_upn(upn)
    first = _attempt_once(principal, realm, password, dc, timeout, UniProto.CLIENT_UDP)
    if first.code != KRB_ERR_RESPONSE_TOO_BIG:
        return first
    return _attempt_once(principal, realm, password, dc, timeout, UniProto.CLIENT_TCP)


def _resolve_client_factory() -> ClientFactory:
    """Resolve ``settings.KERBEROS_CLIENT_FACTORY`` em tempo de chamada."""
    configured: Any = settings.KERBEROS_CLIENT_FACTORY
    if isinstance(configured, str):
        return cast(ClientFactory, import_string(configured))
    return cast(ClientFactory, configured)


def validate_with_failover(upn: str, password: str) -> KerberosAuthResult:
    """Valida senha percorrendo ``AD_DCS`` apenas diante de falhas de transporte."""
    factory = _resolve_client_factory()
    dcs: list[str] = list(settings.AD_DCS)
    timeout: int = int(settings.AD_KDC_TIMEOUT)

    for dc in dcs:
        result = factory(upn, password, dc, timeout)
        if result.ok:
            return result
        if result.code in DEFINITIVE_AUTH_CODES:
            return result
        if result.reason in TRANSPORT_REASONS:
            continue
        return result

    return KerberosAuthResult(False, reason="all_kdcs_unreachable")
