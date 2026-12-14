"""Administração do catálogo de tipos de procedimento."""

from django.contrib import admin

from .models import ProcedureType


@admin.register(ProcedureType)
class ProcedureTypeAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    """Painel administrativo para manutenção de ``ProcedureType``."""

    list_display = ("code", "short_name", "name", "is_active", "updated_at")
    list_filter = ("is_active",)
    search_fields = ("name", "short_name", "code")
    ordering = ("name",)
    readonly_fields = ("created_at", "updated_at")
