"""Geração de relatórios Excel (.xlsx) individuais e gerenciais sem valores monetários."""

import re
from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import datetime
from io import BytesIO
from typing import Literal, cast
from zoneinfo import ZoneInfo

from django.http import HttpResponse
from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

from apps.accounts.models import User
from apps.procedures.models import Procedure

LOCAL_TZ = ZoneInfo("America/Bahia")
XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

INDIVIDUAL_HEADERS: tuple[str, ...] = (
    "Data",
    "Cirurgião",
    "CRM",
    "Auxiliar",
    "Especialidade",
    "Turno",
    "Registro",
    "Paciente",
    "Procedimento",
    "Código",
    "Início",
    "Término",
    "Notas",
)
SUMMARY_HEADERS: tuple[str, ...] = ("Cirurgião", "Procedimentos")
DETAILS_HEADERS: tuple[str, ...] = (
    "Cirurgião",
    "Procedimento",
    "Paciente",
    "Registro",
    "Data",
    "Registrado por",
    "Notas",
)

_INVALID_SHEET_CHARS_RE = re.compile(r"[\[\]:*?/\\]")
_MAX_SHEET_TITLE_LEN = 31
_HEADER_FONT = Font(bold=True, color="FFFFFF")
_HEADER_FILL = PatternFill(fill_type="solid", start_color="0F766E", end_color="0F766E")
_BOLD_FONT = Font(bold=True)


def get_shift(dt: datetime) -> Literal["SD", "SN"]:
    """Retorna turno 'SD' (07:00-18:59) ou 'SN' no fuso America/Bahia."""
    aware_dt = timezone.make_aware(dt, LOCAL_TZ) if timezone.is_naive(dt) else dt
    dt_local = aware_dt.astimezone(LOCAL_TZ)
    return "SD" if 7 <= dt_local.hour < 19 else "SN"


def _to_local(dt: datetime) -> datetime:
    aware_dt = timezone.make_aware(dt, LOCAL_TZ) if timezone.is_naive(dt) else dt
    return aware_dt.astimezone(LOCAL_TZ)


def _get_or_create_active_sheet(wb: Workbook, title: str) -> Worksheet:
    ws = wb.active
    if not isinstance(ws, Worksheet):
        return cast(Worksheet, wb.create_sheet(title=title))
    ws.title = title
    return ws


def _append_header_row(ws: Worksheet, headers: Sequence[str]) -> None:
    ws.append(list(headers))
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = _HEADER_FONT
        cell.fill = _HEADER_FILL


def _append_bold_row(ws: Worksheet, values: Sequence[str | int]) -> None:
    ws.append(list(values))
    row_idx = ws.max_row
    for col_idx in range(1, len(values) + 1):
        ws.cell(row=row_idx, column=col_idx).font = _BOLD_FONT


def _auto_fit_columns(ws: Worksheet) -> None:
    for col_idx in range(1, ws.max_column + 1):
        max_len = 0
        for row in ws.iter_rows(min_col=col_idx, max_col=col_idx, values_only=True):
            value = row[0]
            if value is not None:
                max_len = max(max_len, len(str(value)))
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 3, 10), 45)


def _procedure_individual_row(proc: Procedure) -> list[str]:
    start_local = _to_local(proc.procedure_start_datetime)
    end_local = _to_local(proc.procedure_end_datetime)
    return [
        start_local.strftime("%d/%m/%Y"),
        proc.surgeon.display_name,
        proc.surgeon.professional_registration_number,
        proc.resolved_auxiliary_name,
        proc.surgeon.department,
        get_shift(start_local),
        proc.patient.registration_number,
        proc.patient.name,
        proc.procedure_type.name,
        proc.procedure_type.code,
        start_local.strftime("%H:%M"),
        end_local.strftime("%H:%M"),
        proc.notes,
    ]


def _sanitize_sheet_title(raw_title: str, used_lower: set[str]) -> str:
    """Remove caracteres proibidos pelo Excel e garante unicidade dentro de 31 caracteres."""
    cleaned = _INVALID_SHEET_CHARS_RE.sub(" ", raw_title).strip().strip("'")
    cleaned = re.sub(r"\s+", " ", cleaned) or "Cirurgião"
    candidate = cleaned[:_MAX_SHEET_TITLE_LEN].rstrip().strip("'") or "Cirurgião"
    counter = 2
    while candidate.lower() in used_lower:
        suffix = f" ({counter})"
        max_base = _MAX_SHEET_TITLE_LEN - len(suffix)
        base = cleaned[:max_base].rstrip().strip("'") or "Cirurgião"[:max_base]
        candidate = f"{base}{suffix}"
        counter += 1
    used_lower.add(candidate.lower())
    return candidate


def build_individual_workbook(procedures: Iterable[Procedure]) -> Workbook:
    """Gera planilha individual (.xlsx) com aba única 'Procedimentos' sem valores monetários."""
    wb = Workbook()
    ws = _get_or_create_active_sheet(wb, "Procedimentos")
    _append_header_row(ws, INDIVIDUAL_HEADERS)
    for proc in procedures:
        ws.append(_procedure_individual_row(proc))
    _auto_fit_columns(ws)
    return wb


def build_admin_workbook(procedures: Iterable[Procedure]) -> Workbook:
    """Gera planilha gerencial (.xlsx) com abas Resumo, Detalhes e uma aba por cirurgião."""
    items = list(procedures)
    wb = Workbook()
    ws_summary = _get_or_create_active_sheet(wb, "Resumo")
    ws_details = wb.create_sheet(title="Detalhes")

    by_surgeon: dict[int, tuple[User, list[Procedure]]] = {}
    grouped_lists: dict[int, list[Procedure]] = defaultdict(list)
    surgeons_by_id: dict[int, User] = {}
    for proc in items:
        surgeons_by_id[proc.surgeon_id] = proc.surgeon
        grouped_lists[proc.surgeon_id].append(proc)
    for surgeon_id, surgeon_procs in grouped_lists.items():
        by_surgeon[surgeon_id] = (surgeons_by_id[surgeon_id], surgeon_procs)

    sorted_groups = sorted(
        by_surgeon.values(),
        key=lambda pair: (pair[0].display_name.lower(), pair[0].pk or 0),
    )

    _append_header_row(ws_summary, SUMMARY_HEADERS)
    for surgeon, surgeon_procs in sorted_groups:
        ws_summary.append([surgeon.display_name, len(surgeon_procs)])
    _append_bold_row(ws_summary, ["TOTAL", len(items)])
    _auto_fit_columns(ws_summary)

    _append_header_row(ws_details, DETAILS_HEADERS)
    for proc in items:
        start_local = _to_local(proc.procedure_start_datetime)
        ws_details.append(
            [
                proc.surgeon.display_name,
                proc.procedure_type.name,
                proc.patient.name,
                proc.patient.registration_number,
                start_local.strftime("%d/%m/%Y %H:%M"),
                proc.created_by.display_name,
                proc.notes,
            ]
        )
    _auto_fit_columns(ws_details)

    used_titles_lower = {"resumo", "detalhes"}
    for surgeon, surgeon_procs in sorted_groups:
        sheet_title = _sanitize_sheet_title(surgeon.display_name, used_titles_lower)
        ws_surgeon = wb.create_sheet(title=sheet_title)
        _append_header_row(ws_surgeon, INDIVIDUAL_HEADERS)
        for proc in surgeon_procs:
            ws_surgeon.append(_procedure_individual_row(proc))

        total_row: list[str | int] = [""] * len(INDIVIDUAL_HEADERS)
        total_row[0] = "TOTAL"
        total_row[8] = len(surgeon_procs)
        _append_bold_row(ws_surgeon, total_row)
        _auto_fit_columns(ws_surgeon)

    return wb


def workbook_to_bytes(workbook: Workbook) -> bytes:
    """Serializa um Workbook openpyxl para bytes em memória."""
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def build_xlsx_response(workbook: Workbook, filename: str) -> HttpResponse:
    """Cria HttpResponse de download para um Workbook .xlsx."""
    response = HttpResponse(
        content=workbook_to_bytes(workbook),
        content_type=XLSX_CONTENT_TYPE,
    )
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response
