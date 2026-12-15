"""Modelos de conta e acesso do AtoMed."""

from collections.abc import Collection
from typing import Any

from django.contrib.auth.models import AbstractUser
from django.core.validators import RegexValidator
from django.db import models

upn_validator = RegexValidator(
    regex=r"^[^@\s]+@[^@\s]+$",
    message=(
        "Informe o UPN completo no formato usuario@dominio "
        "(ex.: cpf@dominio ou nome.sobrenome@dominio)."
    ),
)


class User(AbstractUser):
    """Usuário institucional com username livre normalizado e suporte a AD/local."""

    class AccountStatus(models.TextChoices):
        ACTIVE = "active", "Ativo"
        BLOCKED = "blocked", "Bloqueado"

    ad_upn = models.CharField(
        "UPN do Active Directory",
        max_length=150,
        unique=True,
        null=True,
        blank=True,
        validators=[upn_validator],
        help_text="UPN completo no formato usuario@dominio (suporta floresta multi-domínio).",
    )
    professional_registration_number = models.CharField(
        "CRM / Registro profissional",
        max_length=30,
        blank=True,
    )
    department = models.CharField(
        "Especialidade / Departamento",
        max_length=100,
        blank=True,
    )
    account_status = models.CharField(
        "Status da conta",
        max_length=10,
        choices=AccountStatus.choices,
        default=AccountStatus.ACTIVE,
    )
    is_team_lead = models.BooleanField("Chefe da equipe", default=False)

    @classmethod
    def normalize_username(cls, username: str) -> str:
        return str(super().normalize_username(username)).strip().lower()

    def _normalize_fields(self) -> None:
        if self.username:
            self.username = self.username.strip().lower()
        if isinstance(self.ad_upn, str):
            self.ad_upn = self.ad_upn.strip() or None

    def clean_fields(self, exclude: Collection[str] | None = None) -> None:
        self._normalize_fields()
        super().clean_fields(exclude=exclude)

    def clean(self) -> None:
        super().clean()
        self._normalize_fields()

    def save(self, *args: Any, **kwargs: Any) -> None:
        self._normalize_fields()
        super().save(*args, **kwargs)

    @property
    def display_name(self) -> str:
        """Nome completo do usuário ou fallback para username."""
        return self.get_full_name() or self.username

    @property
    def has_team_management_access(self) -> bool:
        """Indica se o usuário pode listar, editar e exportar procedimentos da equipe."""
        return bool(self.is_staff or self.is_team_lead)
