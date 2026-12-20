"""Administração do catálogo de procedimentos, pacientes e registros."""

from __future__ import annotations

from django.contrib import admin
from django.db.models import QuerySet
from django.http import HttpRequest, HttpResponse
from django.utils import timezone

from .models import Patient, Procedure, ProcedureType
from .reports import build_admin_workbook, build_xlsx_response


@admin.register(ProcedureType)
class ProcedureTypeAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    """Painel administrativo para manutenção de ``ProcedureType``."""

    list_display = ("code", "short_name", "name", "is_active", "updated_at")
    list_filter = ("is_active",)
    search_fields = ("name", "short_name", "code")
    ordering = ("name",)
    readonly_fields = ("created_at", "updated_at")


@admin.register(Patient)
class PatientAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    """Painel administrativo para consulta e manutenção de ``Patient``."""

    list_display = ("registration_number", "name", "created_at", "updated_at")
    list_filter = ("created_at",)
    search_fields = ("name", "registration_number")
    ordering = ("name",)
    readonly_fields = ("created_at", "updated_at")


@admin.register(Procedure)
class ProcedureAdmin(admin.ModelAdmin):  # type: ignore[type-arg]
    """Painel administrativo para consulta e manutenção de ``Procedure``."""

    list_display = (
        "procedure_type",
        "patient",
        "surgeon",
        "auxiliary_display",
        "procedure_start_datetime",
        "procedure_end_datetime",
        "created_by",
    )
    list_filter = ("procedure_type", "surgeon", "procedure_start_datetime")
    search_fields = (
        "patient__name",
        "patient__registration_number",
        "surgeon__username",
        "surgeon__first_name",
        "surgeon__last_name",
        "procedure_type__name",
        "procedure_type__code",
        "auxiliary_name",
        "client_uuid",
    )
    ordering = ("-procedure_start_datetime",)
    readonly_fields = ("client_uuid", "created_at", "updated_at")
    actions = ("export_admin_xlsx",)

    @admin.action(description="Exportar relatório gerencial (.xlsx)")
    def export_admin_xlsx(
        self,
        request: HttpRequest,
        queryset: QuerySet[Procedure],
    ) -> HttpResponse:
        """Exporta os procedimentos selecionados em planilha gerencial .xlsx."""
        procedures = queryset.select_related(
            "procedure_type",
            "patient",
            "surgeon",
            "auxiliary_user",
            "created_by",
        ).order_by("procedure_start_datetime", "id")
        workbook = build_admin_workbook(procedures)
        timestamp = timezone.localdate().strftime("%Y-%m-%d")
        return build_xlsx_response(workbook, f"atomed-gerencial-{timestamp}.xlsx")

    @admin.display(description="Auxiliar")
    def auxiliary_display(self, obj: Procedure) -> str:
        """Exibe o nome resolvido do auxiliar (usuário cadastrado ou texto livre)."""
        return obj.resolved_auxiliary_name
