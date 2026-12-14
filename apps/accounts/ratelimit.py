"""Proteção anti-lockout local via cache do Django por username e IP+username."""

from django.conf import settings
from django.core.cache import cache as default_cache
from django.http import HttpRequest


def _normalize_username(username: str) -> str:
    return username.strip().lower()


def _get_client_ip(request: HttpRequest) -> str:
    """Extrai IP do cliente via ``TRUSTED_PROXY_HEADER`` com fallback em ``REMOTE_ADDR``."""
    header = str(getattr(settings, "TRUSTED_PROXY_HEADER", "")).strip()
    if header:
        value = request.META.get(header, "")
        if not value and not header.startswith("HTTP_"):
            value = request.headers.get(header, "")
        if value:
            return str(value).split(",")[0].strip()
    return str(request.META.get("REMOTE_ADDR", ""))


def _scope_keys(username: str, ip: str) -> tuple[tuple[str, str], tuple[str, str]]:
    return (
        (f"login:failures:user:{username}", f"login:lockout:user:{username}"),
        (f"login:failures:ip:{ip}:user:{username}", f"login:lockout:ip:{ip}:user:{username}"),
    )


def _limits() -> tuple[int, int, int]:
    return (
        int(settings.LOGIN_ATTEMPTS_LIMIT),
        int(settings.LOGIN_ATTEMPTS_WINDOW_SECONDS),
        int(settings.LOGIN_LOCKOUT_SECONDS),
    )


def _increment(key: str, timeout: int) -> int:
    try:
        return int(default_cache.incr(key))
    except ValueError:
        if default_cache.add(key, 1, timeout):
            return 1
        return int(default_cache.incr(key))


def register_failed_login(request: HttpRequest, username: str) -> None:
    """Incrementa falhas de login nos escopos ``username`` e ``IP+username``."""
    normalized = _normalize_username(username)
    ip = _get_client_ip(request)
    limit, window, lockout = _limits()
    for counter_key, lockout_key in _scope_keys(normalized, ip):
        if _increment(counter_key, window) >= limit:
            default_cache.set(lockout_key, "1", lockout)


def is_login_locked(request: HttpRequest, username: str) -> bool:
    """Retorna True se ``username`` ou ``IP+username`` estiver bloqueado localmente."""
    normalized = _normalize_username(username)
    ip = _get_client_ip(request)
    limit = int(settings.LOGIN_ATTEMPTS_LIMIT)
    for counter_key, lockout_key in _scope_keys(normalized, ip):
        count = default_cache.get(counter_key)
        if count is not None and int(count) >= limit:
            return True
        if default_cache.get(lockout_key) is not None:
            return True
    return False


def clear_login_failures(request: HttpRequest, username: str) -> None:
    """Limpa contadores e lockouts de ``username`` e ``IP+username`` após login válido."""
    normalized = _normalize_username(username)
    ip = _get_client_ip(request)
    keys: list[str] = []
    for counter_key, lockout_key in _scope_keys(normalized, ip):
        keys.extend((counter_key, lockout_key))
    default_cache.delete_many(keys)
