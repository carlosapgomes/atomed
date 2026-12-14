import os
from pathlib import Path
from typing import Any

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

from .base import *
from .base import _split_csv_env


def _require_env_or_file(var_name: str) -> str:
    file_var = f"{var_name}_FILE"
    file_path = os.environ.get(file_var, "").strip()
    if file_path:
        try:
            value = Path(file_path).read_text(encoding="utf-8").strip()
        except OSError as exc:
            raise ImproperlyConfigured(f"Unable to read {file_var} at {file_path!r}.") from exc
        if not value:
            raise ImproperlyConfigured(f"{file_var} at {file_path!r} is empty.")
        return value

    value = os.environ.get(var_name, "").strip()
    if not value:
        raise ImproperlyConfigured(f"{var_name} (or {file_var}) must be configured in production.")
    return value


DEBUG = False

SECRET_KEY = _require_env_or_file("DJANGO_SECRET_KEY")

DATABASES: dict[str, Any] = {
    "default": dj_database_url.parse(
        _require_env_or_file("DATABASE_URL"),
        conn_max_age=600,
        conn_health_checks=True,
    )
}

ALLOWED_HOSTS = _split_csv_env("ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = _split_csv_env("CSRF_TRUSTED_ORIGINS")

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True

_redis_url = os.environ.get("REDIS_URL", "").strip()
if _redis_url:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": _redis_url,
        },
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.db.DatabaseCache",
            "LOCATION": "atomed_cache",
        },
    }

if CACHES["default"]["BACKEND"] == "django.core.cache.backends.locmem.LocMemCache":
    raise ImproperlyConfigured(
        "CACHES cannot use LocMemCache in production because anti-lockout requires shared cache."
    )
