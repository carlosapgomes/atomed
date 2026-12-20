"""Endpoints de bootstrap offline (LGPD), busca de pacientes, procedimentos e sync."""

from __future__ import annotations

import calendar
import re
from datetime import date
from typing import Literal

from django.db.models import Max, Q, QuerySet
from django.http import HttpRequest, HttpResponse
from django.utils import timezone
from ninja import Router
from ninja.errors import HttpError
from ninja.security import SessionAuth

from apps.accounts.models import User
from apps.accounts.schemas import OkOut, UserMeOut
from apps.procedures.models import Patient, ProcedureType
from apps.procedures.reports import (
    build_admin_workbook,
    build_individual_workbook,
    build_xlsx_response,
)
from apps.procedures.schemas import (
    BootstrapOut,
    DoctorOut,
    PatientOut,
    ProcedureOut,
    ProcedureTypeOut,
    ProcedureUpdateIn,
    SyncProcedureItemIn,
    SyncProcedureResultOut,
)
from apps.procedures.services import (
    ProcedureNotFoundError,
    ProcedurePermissionError,
    ProcedureValidationError,
    delete_procedure,
    list_procedures_for_user,
    sync_procedures_batch,
    update_procedure,
)

router = Router(tags=["procedures"])
session_auth = SessionAuth()

RECENT_PATIENTS_LIMIT = 100
PATIENT_SEARCH_LIMIT = 10


def _require_authenticated_user(request: HttpRequest) -> User:
    if not isinstance(request.user, User):
        raise HttpError(401, "Unauthorized")
    return request.user


def _active_doctors_queryset() -> QuerySet[User]:
    return (
        User.objects.filter(
            is_active=True,
            account_status=User.AccountStatus.ACTIVE,
        )
        .exclude(
            Q(is_superuser=True)
            & (Q(ad_upn__isnull=True) | Q(ad_upn=""))
            & Q(professional_registration_number="")
        )
        .order_by("first_name", "last_name", "username")
    )


def _recent_patients_for_user(user: User) -> QuerySet[Patient]:
    return (
        Patient.objects.filter(Q(procedures__surgeon=user) | Q(procedures__created_by=user))
        .annotate(
            last_used=Max("procedures__procedure_start_datetime"),
            last_procedure_id=Max("procedures__id"),
        )
        .order_by("-last_used", "-last_procedure_id")[:RECENT_PATIENTS_LIMIT]
    )


@router.get("/bootstrap", auth=session_auth, response=BootstrapOut)
def bootstrap_view(request: HttpRequest) -> BootstrapOut:
    """Retorna usuário, catálogo ativo, médicos ativos e pacientes recentes do médico."""
    user = _require_authenticated_user(request)

    procedure_types = [
        ProcedureTypeOut.model_validate(item)
        for item in ProcedureType.objects.filter(is_active=True).order_by("name")
    ]
    doctors = [DoctorOut.model_validate(doc) for doc in _active_doctors_queryset()]
    recent_patients = [
        PatientOut.model_validate(patient) for patient in _recent_patients_for_user(user)
    ]
    return BootstrapOut(
        user=UserMeOut.model_validate(user),
        procedure_types=procedure_types,
        doctors=doctors,
        recent_patients=recent_patients,
    )


@router.get("/patients/search", auth=session_auth, response=list[PatientOut])
def search_patients_view(request: HttpRequest, q: str = "") -> list[PatientOut]:
    """Busca até 10 pacientes por nome ou prontuário."""
    _require_authenticated_user(request)
    term = q.strip()
    if not term:
        return []

    patients = Patient.objects.filter(
        Q(name__icontains=term) | Q(registration_number__icontains=term)
    ).order_by("name")[:PATIENT_SEARCH_LIMIT]
    return [PatientOut.model_validate(patient) for patient in patients]


@router.post("/sync/procedures", auth=session_auth, response=list[SyncProcedureResultOut])
def sync_procedures_view(
    request: HttpRequest,
    payload: list[SyncProcedureItemIn],
) -> list[SyncProcedureResultOut]:
    """Sincroniza lote de procedimentos offline de forma idempotente por client_uuid."""
    user = _require_authenticated_user(request)
    return sync_procedures_batch(user, payload)


@router.get("/procedures", auth=session_auth, response=list[ProcedureOut])
def list_procedures_view(
    request: HttpRequest,
    start_date: date | None = None,
    end_date: date | None = None,
    surgeon_id: int | None = None,
) -> list[ProcedureOut]:
    """Lista procedimentos visíveis ao usuário com filtros de período em America/Bahia."""
    user = _require_authenticated_user(request)
    procedures = list_procedures_for_user(
        user,
        start_date=start_date,
        end_date=end_date,
        surgeon_id=surgeon_id,
    )
    return [ProcedureOut.model_validate(proc) for proc in procedures]


@router.put("/procedures/{procedure_id}", auth=session_auth, response=ProcedureOut)
def update_procedure_view(
    request: HttpRequest,
    procedure_id: int,
    payload: ProcedureUpdateIn,
) -> ProcedureOut:
    """Atualiza procedimento (inclusive retroativamente) com checagem de permissão."""
    user = _require_authenticated_user(request)
    try:
        procedure = update_procedure(user, procedure_id, payload)
    except ProcedureNotFoundError as exc:
        raise HttpError(404, str(exc)) from exc
    except ProcedurePermissionError as exc:
        raise HttpError(403, str(exc)) from exc
    except ProcedureValidationError as exc:
        raise HttpError(400, str(exc)) from exc
    return ProcedureOut.model_validate(procedure)


@router.delete("/procedures/{procedure_id}", auth=session_auth, response=OkOut)
def delete_procedure_view(request: HttpRequest, procedure_id: int) -> OkOut:
    """Exclui procedimento quando solicitado por autor, cirurgião ou administrador."""
    user = _require_authenticated_user(request)
    try:
        delete_procedure(user, procedure_id)
    except ProcedureNotFoundError as exc:
        raise HttpError(404, str(exc)) from exc
    except ProcedurePermissionError as exc:
        raise HttpError(403, str(exc)) from exc
    return OkOut(ok=True)


_MONTH_PARAM_RE = re.compile(r"^(\d{4})-(\d{2})$")


def _resolve_report_date_range(
    month: str | None,
    start_date: date | None,
    end_date: date | None,
) -> tuple[date | None, date | None, str]:
    if month is not None:
        if start_date is not None or end_date is not None:
            raise HttpError(400, "Informe 'month' ou 'start_date'/'end_date', não ambos.")
        match = _MONTH_PARAM_RE.fullmatch(month.strip())
        if match is None:
            raise HttpError(400, "Parâmetro 'month' inválido. Use o formato YYYY-MM.")
        year = int(match.group(1))
        month_num = int(match.group(2))
        if not 1 <= month_num <= 12:
            raise HttpError(400, "Parâmetro 'month' inválido. Use o formato YYYY-MM.")
        last_day = calendar.monthrange(year, month_num)[1]
        return (
            date(year, month_num, 1),
            date(year, month_num, last_day),
            f"{year:04d}-{month_num:02d}",
        )

    if start_date is not None and end_date is not None and end_date < start_date:
        raise HttpError(400, "A data final não pode ser anterior à data inicial.")

    if start_date is not None and end_date is not None:
        label = f"{start_date.isoformat()}_a_{end_date.isoformat()}"
    elif start_date is not None:
        label = f"desde_{start_date.isoformat()}"
    elif end_date is not None:
        label = f"ate_{end_date.isoformat()}"
    else:
        label = timezone.localdate().strftime("%Y-%m")
    return start_date, end_date, label


@router.get("/reports/procedures.xlsx", auth=session_auth)
def export_procedures_xlsx_view(
    request: HttpRequest,
    month: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    scope: Literal["mine", "all"] = "mine",
) -> HttpResponse:
    """Exporta procedimentos em .xlsx individual (mine) ou gerencial (all para gestão)."""
    user = _require_authenticated_user(request)
    if scope == "all" and not user.has_team_management_access:
        raise HttpError(
            403,
            "Apenas administradores ou chefes da equipe podem exportar o relatório gerencial.",
        )

    resolved_start, resolved_end, period_label = _resolve_report_date_range(
        month, start_date, end_date
    )
    qs = list_procedures_for_user(user, start_date=resolved_start, end_date=resolved_end)
    if scope == "mine" and user.has_team_management_access:
        qs = qs.filter(Q(surgeon=user) | Q(created_by=user))
    procedures = qs.order_by("procedure_start_datetime", "id")

    if scope == "all":
        workbook = build_admin_workbook(procedures)
        filename = f"atomed-gerencial-{period_label}.xlsx"
    else:
        workbook = build_individual_workbook(procedures)
        filename = f"atomed-procedimentos-{period_label}.xlsx"

    return build_xlsx_response(workbook, filename)
