import importlib
import sys
from pathlib import Path
from types import ModuleType

import pytest
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.test import RequestFactory, override_settings


def _load_prod_module() -> ModuleType:
    sys.modules.pop("config.settings.prod", None)
    return importlib.import_module("config.settings.prod")


def test_base_timezone_and_language() -> None:
    assert settings.TIME_ZONE == "America/Bahia"
    assert settings.USE_TZ is True
    assert settings.LANGUAGE_CODE == "pt-br"


def test_prod_fails_closed_without_secret_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DJANGO_SECRET_KEY", raising=False)
    monkeypatch.delenv("DJANGO_SECRET_KEY_FILE", raising=False)
    monkeypatch.setenv("DATABASE_URL", "sqlite:///:memory:")

    with pytest.raises(ImproperlyConfigured):
        _load_prod_module()


def test_prod_fails_closed_with_blank_secret_key_file(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    empty_file = tmp_path / "empty_secret"
    empty_file.write_text("   \n", encoding="utf-8")

    monkeypatch.delenv("DJANGO_SECRET_KEY", raising=False)
    monkeypatch.setenv("DJANGO_SECRET_KEY_FILE", str(empty_file))
    monkeypatch.setenv("DATABASE_URL", "sqlite:///:memory:")

    with pytest.raises(ImproperlyConfigured):
        _load_prod_module()


def test_prod_fails_closed_without_database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DJANGO_SECRET_KEY", "prod-secret-value")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("DATABASE_URL_FILE", raising=False)

    with pytest.raises(ImproperlyConfigured):
        _load_prod_module()


def test_prod_reads_env_and_file_secrets_and_configures_proxy_tls(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    secret_file = tmp_path / "secret_key"
    secret_file.write_text("file-based-secret\n", encoding="utf-8")

    monkeypatch.delenv("DJANGO_SECRET_KEY", raising=False)
    monkeypatch.setenv("DJANGO_SECRET_KEY_FILE", str(secret_file))
    monkeypatch.setenv("DATABASE_URL", "sqlite:///:memory:")
    monkeypatch.setenv("ALLOWED_HOSTS", "atomed.hospital.local, localhost")
    monkeypatch.setenv("CSRF_TRUSTED_ORIGINS", "https://atomed.hospital.local")

    prod = _load_prod_module()

    assert prod.DEBUG is False
    assert prod.SECRET_KEY == "file-based-secret"
    assert prod.TIME_ZONE == "America/Bahia"
    assert prod.USE_TZ is True
    assert prod.LANGUAGE_CODE == "pt-br"
    assert prod.SECURE_PROXY_SSL_HEADER == ("HTTP_X_FORWARDED_PROTO", "https")
    assert prod.SESSION_COOKIE_SECURE is True
    assert prod.CSRF_COOKIE_SECURE is True
    assert prod.ALLOWED_HOSTS == ["atomed.hospital.local", "localhost"]
    assert prod.CSRF_TRUSTED_ORIGINS == ["https://atomed.hospital.local"]


@override_settings(SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"))
def test_x_forwarded_proto_https_is_recognized_as_secure(rf: RequestFactory) -> None:
    https_request = rf.get("/healthz", HTTP_X_FORWARDED_PROTO="https")
    http_request = rf.get("/healthz")

    assert https_request.is_secure() is True
    assert https_request.scheme == "https"
    assert http_request.is_secure() is False
