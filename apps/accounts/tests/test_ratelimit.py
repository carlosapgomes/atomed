import pytest
from django.core.cache import cache
from django.test import RequestFactory, override_settings

from apps.accounts.ratelimit import (
    clear_login_failures,
    is_login_locked,
    register_failed_login,
)


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    cache.clear()


@override_settings(
    LOGIN_ATTEMPTS_LIMIT=3,
    LOGIN_ATTEMPTS_WINDOW_SECONDS=60,
    LOGIN_LOCKOUT_SECONDS=120,
)
def test_ratelimit_locks_by_normalized_username_and_clears_on_success(rf: RequestFactory) -> None:
    req_ip1 = rf.post("/login", REMOTE_ADDR="10.0.0.10")
    req_ip2 = rf.post("/login", REMOTE_ADDR="10.0.0.20")

    assert is_login_locked(req_ip1, "Maria.Silva") is False

    register_failed_login(req_ip1, "  Maria.Silva ")
    register_failed_login(req_ip1, "maria.silva")
    assert is_login_locked(req_ip2, "maria.silva") is False

    register_failed_login(req_ip1, "MARIA.SILVA")
    assert is_login_locked(req_ip1, "maria.silva") is True
    assert is_login_locked(req_ip2, "maria.silva") is True
    assert is_login_locked(req_ip1, "outro.usuario") is False

    clear_login_failures(req_ip1, "Maria.Silva")
    assert is_login_locked(req_ip1, "maria.silva") is False
    assert is_login_locked(req_ip2, "maria.silva") is False


@override_settings(
    LOGIN_ATTEMPTS_LIMIT=2,
    TRUSTED_PROXY_HEADER="HTTP_CF_CONNECTING_IP",
)
def test_ratelimit_extracts_ip_from_trusted_proxy_header(rf: RequestFactory) -> None:
    proxied_a = rf.post(
        "/login",
        REMOTE_ADDR="172.16.0.1",
        HTTP_CF_CONNECTING_IP="198.51.100.10, 172.16.0.1",
    )
    proxied_b = rf.post(
        "/login",
        REMOTE_ADDR="172.16.0.1",
        HTTP_CF_CONNECTING_IP="198.51.100.99",
    )

    register_failed_login(proxied_a, "12345678901")
    register_failed_login(proxied_a, "12345678901")

    assert cache.get("login:lockout:ip:198.51.100.10:user:12345678901") == "1"
    assert cache.get("login:lockout:ip:198.51.100.99:user:12345678901") is None
    assert is_login_locked(proxied_b, "12345678901") is True
    assert is_login_locked(proxied_b, "outro.medico") is False
