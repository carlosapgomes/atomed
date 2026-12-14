"""Catálogo de tipos de procedimentos, pacientes e registros médicos do AtoMed."""

import uuid
from collections.abc import Collection
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class ProcedureType(models.Model):
    """Tipo de procedimento realizado pela equipe médica, sem valor monetário."""

    name = models.CharField("Nome", max_length=150, unique=True)
    short_name = models.CharField("Nome curto", max_length=50, unique=True)
    code = models.CharField("Código", max_length=30, unique=True)
    description = models.TextField("Descrição", blank=True)
    is_active = models.BooleanField("Ativo", default=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        verbose_name = "Tipo de procedimento"
        verbose_name_plural = "Tipos de procedimento"
        ordering = ("name",)

    def __str__(self) -> str:
        return f"{self.code} — {self.short_name}"


class Patient(models.Model):
    """Paciente identificado por número de prontuário único normalizado."""

    name = models.CharField("Nome", max_length=150)
    registration_number = models.CharField("Prontuário", max_length=50, unique=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        verbose_name = "Paciente"
        verbose_name_plural = "Pacientes"
        ordering = ("name",)

    def _normalize_fields(self) -> None:
        if self.registration_number:
            self.registration_number = self.registration_number.strip()

    def clean_fields(self, exclude: Collection[str] | None = None) -> None:
        self._normalize_fields()
        super().clean_fields(exclude=exclude)

    def clean(self) -> None:
        super().clean()
        self._normalize_fields()

    def save(self, *args: Any, **kwargs: Any) -> None:
        self._normalize_fields()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.name} ({self.registration_number})"


class Procedure(models.Model):
    """Registro de procedimento médico realizado, com suporte a sync idempotente."""

    client_uuid = models.UUIDField(
        "UUID do cliente",
        unique=True,
        default=uuid.uuid4,
        editable=False,
    )
    procedure_type = models.ForeignKey(
        ProcedureType,
        on_delete=models.PROTECT,
        verbose_name="Tipo de procedimento",
        related_name="procedures",
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.PROTECT,
        verbose_name="Paciente",
        related_name="procedures",
    )
    surgeon = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        verbose_name="Cirurgião",
        related_name="performed_procedures",
    )
    auxiliary_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        verbose_name="Auxiliar (cadastrado)",
        related_name="assisted_procedures",
    )
    auxiliary_name = models.CharField("Auxiliar (texto livre)", max_length=150, blank=True)
    procedure_start_datetime = models.DateTimeField("Início do procedimento")
    procedure_end_datetime = models.DateTimeField("Término do procedimento")
    notes = models.TextField("Observações", blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        verbose_name="Registrado por",
        related_name="created_procedures",
    )
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        verbose_name = "Procedimento"
        verbose_name_plural = "Procedimentos"
        ordering = ("-procedure_start_datetime",)
        constraints = [
            models.CheckConstraint(
                condition=models.Q(procedure_end_datetime__gt=models.F("procedure_start_datetime")),
                name="procedure_end_after_start",
            )
        ]
        indexes = [
            models.Index(
                fields=["surgeon", "procedure_start_datetime"],
                name="proc_surgeon_start_idx",
            ),
            models.Index(
                fields=["created_by", "procedure_start_datetime"],
                name="proc_created_by_start_idx",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        if (
            self.procedure_start_datetime is not None
            and self.procedure_end_datetime is not None
            and self.procedure_end_datetime <= self.procedure_start_datetime
        ):
            raise ValidationError(
                {
                    "procedure_end_datetime": (
                        "O término do procedimento deve ser posterior ao início."
                    )
                }
            )

    @property
    def resolved_auxiliary_name(self) -> str:
        """Retorna o nome do auxiliar cadastrado ou o texto livre informado."""
        if self.auxiliary_user is not None:
            return self.auxiliary_user.display_name
        return self.auxiliary_name

    def __str__(self) -> str:
        return f"{self.procedure_type} — {self.patient}"
