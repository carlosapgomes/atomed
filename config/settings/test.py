from .base import *

DEBUG = False

SECRET_KEY = "test-insecure-secret-key"

ALLOWED_HOSTS = ["testserver", "localhost", "127.0.0.1"]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

STATIC_ROOT = None
WHITENOISE_ROOT = None

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

AD_DCS = []
AD_KDC_TIMEOUT = 3
KERBEROS_CLIENT_FACTORY = "apps.accounts.kerberos.validate_password"
LOGIN_ATTEMPTS_LIMIT = 5
LOGIN_ATTEMPTS_WINDOW_SECONDS = 900
LOGIN_LOCKOUT_SECONDS = 900
TRUSTED_PROXY_HEADER = "HTTP_CF_CONNECTING_IP"
