from datetime import datetime, timedelta
from io import BytesIO
from zoneinfo import ZoneInfo

import openpyxl
import pytest
from django.utils import timezone

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType
from apps.procedures.reports import (
    build_admin_workbook,
    build_individual_workbook,
    get_shift,
    workbook_to_bytes,
)

BAHIA_TZ = ZoneInfo("America/Bahia")

EXPECTED_INDIVIDUAL_COLUMNS = [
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
]


def _make_doctor(
    username: str,
    *,
    first_name: str,
    last_name: str,
    crm: str = "CRM-BA 1234",
    department: str = "Cirurgia Geral",
) -> User:
    return User.objects.create_user(
        username=username,
        first_name=first_name,
        last_name=last_name,
        professional_registration_number=crm,
        department=department,
    )


def _assert_no_monetary_columns(wb: openpyxl.Workbook) -> None:
    forbidden_tokens = ("r$", "valor", "reimbursement_value")
    for sheet in wb.worksheets:
        for row in sheet.iter_rows(values_only=True):
            for value in row:
                if value is None:
                    continue
                lowered = str(value).lower()
                for token in forbidden_tokens:
                    assert token not in lowered, (
                        f"Token monetário '{token}' encontrado em {sheet.title}"
                    )


def test_get_shift_respects_america_bahia_boundaries() -> None:
    # 06:59 Bahia -> SN; 07:00 -> SD; 18:59 -> SD; 19:00 -> SN
    assert get_shift(datetime(2026, 12, 14, 6, 59, tzinfo=BAHIA_TZ)) == "SN"
    assert get_shift(datetime(2026, 12, 14, 7, 0, tzinfo=BAHIA_TZ)) == "SD"
    assert get_shift(datetime(2026, 12, 14, 10, 0, tzinfo=BAHIA_TZ)) == "SD"
    assert get_shift(datetime(2026, 12, 14, 18, 59, tzinfo=BAHIA_TZ)) == "SD"
    assert get_shift(datetime(2026, 12, 14, 19, 0, tzinfo=BAHIA_TZ)) == "SN"
    assert get_shift(datetime(2026, 12, 14, 22, 30, tzinfo=BAHIA_TZ)) == "SN"

    # UTC equivalent to 10:00 America/Bahia (13:00 UTC) and 22:30 Bahia (01:30 UTC next day)
    utc_tz = ZoneInfo("UTC")
    assert get_shift(datetime(2026, 12, 14, 13, 0, tzinfo=utc_tz)) == "SD"
    assert get_shift(datetime(2026, 12, 15, 1, 30, tzinfo=utc_tz)) == "SN"


@pytest.mark.django_db
def test_build_individual_workbook_layout_shifts_and_no_money() -> None:
    surgeon = _make_doctor("dr.joao", first_name="João", last_name="Silva", crm="CRM-1001")
    aux = _make_doctor("dr.aux", first_name="Maria", last_name="Souza", crm="CRM-2002")
    patient = Patient.objects.create(name="Carlos Pereira", registration_number="PRONT-01")
    proc_type = ProcedureType.objects.create(
        name="Colecistectomia Videolaparoscópica",
        short_name="Colecistectomia",
        code="COL-01",
    )

    start_day = datetime(2026, 12, 14, 10, 0, tzinfo=BAHIA_TZ)
    start_night = datetime(2026, 12, 14, 22, 30, tzinfo=BAHIA_TZ)

    p1 = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        auxiliary_user=aux,
        procedure_start_datetime=start_day,
        procedure_end_datetime=start_day + timedelta(hours=1, minutes=30),
        notes="Sem intercorrências",
        created_by=surgeon,
    )
    p2 = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        auxiliary_name="Auxiliar Externo",
        procedure_start_datetime=start_night,
        procedure_end_datetime=start_night + timedelta(minutes=45),
        notes="Plantão noturno",
        created_by=surgeon,
    )

    raw = workbook_to_bytes(build_individual_workbook([p1, p2]))
    wb = openpyxl.load_workbook(BytesIO(raw))

    assert wb.sheetnames == ["Procedimentos"]
    ws = wb["Procedimentos"]
    headers = [cell.value for cell in ws[1]]
    assert headers == EXPECTED_INDIVIDUAL_COLUMNS

    row1 = [cell.value for cell in ws[2]]
    assert row1[0] == "14/12/2026"
    assert row1[1] == "João Silva"
    assert row1[2] == "CRM-1001"
    assert row1[3] == "Maria Souza"
    assert row1[4] == "Cirurgia Geral"
    assert row1[5] == "SD"
    assert row1[6] == "PRONT-01"
    assert row1[7] == "Carlos Pereira"
    assert row1[8] == "Colecistectomia Videolaparoscópica"
    assert row1[9] == "COL-01"
    assert row1[10] == "14/12/2026 10:00" or row1[10] == "10:00"
    assert row1[11] == "14/12/2026 11:30" or row1[11] == "11:30"
    assert row1[12] == "Sem intercorrências"

    row2 = [cell.value for cell in ws[3]]
    assert row2[3] == "Auxiliar Externo"
    assert row2[5] == "SN"
    _assert_no_monetary_columns(wb)


@pytest.mark.django_db
def test_build_admin_workbook_summary_details_and_sheet_name_deduplication() -> None:
    # Two surgeons whose sanitized names collide at 31 characters + forbidden Excel chars
    surgeon_a = _make_doctor(
        "dr.long1",
        first_name="Dr. Carlos Eduardo [Chefe]",
        last_name="Vasconcelos Albuquerque",
    )
    surgeon_b = _make_doctor(
        "dr.long2",
        first_name="Dr. Carlos Eduardo [Chefe]",
        last_name="Vasconcelos Alcantara",
    )
    registrar = _make_doctor("dr.reg", first_name="Ana", last_name="Registradora")
    patient = Patient.objects.create(name="Paciente Teste", registration_number="REG-99")
    proc_type = ProcedureType.objects.create(
        name="Hernioplastia",
        short_name="Hernia",
        code="HERN-1",
    )

    now = timezone.now()
    p1 = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon_a,
        created_by=registrar,
        procedure_start_datetime=now,
        procedure_end_datetime=now + timedelta(hours=1),
        notes="Nota A1",
    )
    p2 = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon_a,
        created_by=registrar,
        procedure_start_datetime=now + timedelta(hours=2),
        procedure_end_datetime=now + timedelta(hours=3),
        notes="Nota A2",
    )
    p3 = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon_b,
        created_by=surgeon_b,
        procedure_start_datetime=now + timedelta(hours=4),
        procedure_end_datetime=now + timedelta(hours=5),
        notes="Nota B1",
    )

    raw = workbook_to_bytes(build_admin_workbook([p1, p2, p3]))
    wb = openpyxl.load_workbook(BytesIO(raw))

    assert wb.sheetnames[0] == "Resumo"
    assert wb.sheetnames[1] == "Detalhes"
    assert len(wb.sheetnames) == 4  # Resumo, Detalhes + 2 surgeon tabs

    for title in wb.sheetnames:
        assert len(title) <= 31
        for bad_char in "[]:*?/\\":
            assert bad_char not in title
    assert len({t.lower() for t in wb.sheetnames}) == 4

    ws_resumo = wb["Resumo"]
    resumo_rows = [[c.value for c in row] for row in ws_resumo.iter_rows()]
    assert resumo_rows[0] == ["Cirurgião", "Procedimentos"]
    assert resumo_rows[-1] == ["TOTAL", 3]
    counts_by_name = {row[0]: row[1] for row in resumo_rows[1:-1]}
    assert counts_by_name[surgeon_a.display_name] == 2
    assert counts_by_name[surgeon_b.display_name] == 1

    ws_detalhes = wb["Detalhes"]
    detalhes_rows = [[c.value for c in row] for row in ws_detalhes.iter_rows()]
    assert detalhes_rows[0] == [
        "Cirurgião",
        "Procedimento",
        "Paciente",
        "Registro",
        "Data",
        "Registrado por",
        "Notas",
    ]
    assert len(detalhes_rows) == 4  # header + 3 procedures

    # Verify surgeon tabs have 13 columns and TOTAL row with count under Procedimento (index 8)
    for surgeon_sheet_name in wb.sheetnames[2:]:
        ws_surgeon = wb[surgeon_sheet_name]
        rows = [[c.value for c in row] for row in ws_surgeon.iter_rows()]
        assert rows[0] == EXPECTED_INDIVIDUAL_COLUMNS
        assert rows[-1][0] == "TOTAL"
        assert rows[-1][8] in (1, 2)

    _assert_no_monetary_columns(wb)
