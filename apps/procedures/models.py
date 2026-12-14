"""Catálogo de tipos de procedimentos médicos do AtoMed."""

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
