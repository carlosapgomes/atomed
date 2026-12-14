"""Backends de autenticação Kerberos AD e admin local permanente."""

import logging
from typing import Any

from django.contrib.auth.backends import BaseBackend, ModelBackend
from django.contrib.auth.base_user import AbstractBaseUser
from django.contrib.auth.models import AnonymousUser
from django.http import HttpRequest

from apps.accounts.models import User

from .kerberos import validate_with_failover

logger = logging.getLogger(__name__)

UNAVAILABLE_REASONS = frozenset({"all_kdcs_unreachable", "kdc_timeout"})


def _normalize_username(username: str) -> str:
    return username.strip().lower()


def _load_user(username: str) -> User | None:
    try:
        return User.objects.get(username=username)
    except User.DoesNotExist:
        return None


def _is_active_account(user: User) -> bool:
    return bool(user.is_active) and user.account_status == User.AccountStatus.ACTIVE


class KerberosBackend(BaseBackend):
    """Autentica usuários ativos com ``ad_upn`` via Kerberos AS-REQ."""

    def authenticate(
        self,
        request: HttpRequest | None = None,
        username: str | None = None,
        password: str | None = None,
        **kwargs: Any,
    ) -> User | None:
        if username is None or password is None:
            return None
        user = _load_user(_normalize_username(username))
        if user is None or not user.ad_upn:
            return None
        if not _is_active_account(user):
            return None

        result = validate_with_failover(user.ad_upn, password)
        if result.ok:
            return user

        logger.warning(
            "kerberos_login_failed code=%s reason=%s",
            result.code,
            result.reason,
        )
        if result.reason in UNAVAILABLE_REASONS:
            self._mark_kerberos_unavailable(request)
        return None

    @staticmethod
    def _mark_kerberos_unavailable(request: HttpRequest | None) -> None:
        if request is not None:
            request.kerberos_unavailable = True  # type: ignore[attr-defined]

    def get_user(self, user_id: Any) -> User | None:
        try:
            user = User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return None
        return user if _is_active_account(user) else None


class LocalAccountBackend(ModelBackend):
    """Autentica exclusivamente superusuários ativos sem ``ad_upn``."""

    def authenticate(
        self,
        request: HttpRequest | None = None,
        username: str | None = None,
        password: str | None = None,
        **kwargs: Any,
    ) -> User | None:
        if username is None or password is None:
            return None
        user = _load_user(_normalize_username(username))
        if user is None:
            # Igualar o custo de hash mitiga enumeração de usuários por tempo.
            User().set_password(password)
            return None
        if user.ad_upn or not user.is_superuser:
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None

    def user_can_authenticate(self, user: AbstractBaseUser | AnonymousUser | None) -> bool:
        if not isinstance(user, User):
            return False
        if not user.is_active:
            return False
        if not super().user_can_authenticate(user):
            return False
        return user.account_status == User.AccountStatus.ACTIVE
