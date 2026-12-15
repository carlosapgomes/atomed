from datetime import datetime, timedelta
from io import BytesIO
from zoneinfo import ZoneInfo

import openpyxl
import pytest
from django.test import Client

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType

BAHIA_TZ = ZoneInfo("America/Bahia")


def _create_doctor(
    username: str,
    *,
    is_staff: bool = False,
    is_team_lead: bool = False,
) -> User:
    return User.objects.create_user(
        username=username,
        ad_upn=f"{username}@hospital.local",
        first_name=username.split(".")[0].title(),
        last_name=username.split(".")[-1].title(),
        professional_registration_number=f"CRM-{username}",
        department="Cirurgia",
        is_staff=is_staff,
        is_team_lead=is_team_lead,
    )


@pytest.mark.django_db
def test_reports_endpoint_requires_auth_and_forbids_scope_all_for_non_staff() -> None:
    anon = Client()
    assert anon.get("/api/reports/procedures.xlsx").status_code == 401

    doctor = _create_doctor("dr.comum", is_staff=False)
    client = Client()
    client.force_login(doctor)

    resp_forbidden = client.get("/api/reports/procedures.xlsx?scope=all&month=2026-12")
    assert resp_forbidden.status_code == 403


@pytest.mark.django_db
def test_reports_endpoint_mine_and_all_scopes_with_month_and_date_filters() -> None:
    doc_a = _create_doctor("dr.alfa", is_staff=False)
    doc_b = _create_doctor("dr.beta", is_staff=False)
    staff = _create_doctor("dr.gestor", is_staff=True)

    proc_type = ProcedureType.objects.create(
        name="Apendicectomia",
        short_name="Apendic",
        code="AP-01",
    )
    patient = Patient.objects.create(name="Maria Silva", registration_number="PRONT-100")

    # 2026-11-30 22:30 Bahia (-03:00) == 2026-12-01 01:30 UTC (belongs to Nov in Bahia!)
    nov_late_bahia = datetime(2026, 11, 30, 22, 30, tzinfo=BAHIA_TZ)
    Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=doc_a,
        created_by=doc_a,
        procedure_start_datetime=nov_late_bahia,
        procedure_end_datetime=nov_late_bahia + timedelta(hours=1),
        notes="Novembro Bahia",
    )

    dec_day = datetime(2026, 12, 10, 10, 0, tzinfo=BAHIA_TZ)
    Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=doc_a,
        created_by=doc_a,
        procedure_start_datetime=dec_day,
        procedure_end_datetime=dec_day + timedelta(hours=1),
        notes="Dezembro Doc A",
    )

    dec_other = datetime(2026, 12, 12, 21, 0, tzinfo=BAHIA_TZ)
    Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=doc_b,
        created_by=doc_b,
        procedure_start_datetime=dec_other,
        procedure_end_datetime=dec_other + timedelta(hours=1),
        notes="Dezembro Doc B",
    )

    client = Client()
    client.force_login(doc_a)

    # scope=mine para month=2026-12 deve retornar apenas o procedimento de dez de doc_a
    resp_mine = client.get("/api/reports/procedures.xlsx?month=2026-12&scope=mine")
    assert resp_mine.status_code == 200
    assert (
        resp_mine["Content-Type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert "attachment;" in resp_mine["Content-Disposition"]
    assert ".xlsx" in resp_mine["Content-Disposition"]

    wb_mine = openpyxl.load_workbook(BytesIO(resp_mine.content))
    assert wb_mine.sheetnames == ["Procedimentos"]
    rows_mine = [[c.value for c in row] for row in wb_mine["Procedimentos"].iter_rows()]
    assert len(rows_mine) == 2
    assert rows_mine[1][12] == "Dezembro Doc A"

    # scope=all for staff in month=2026-12 returns admin workbook with doc_a and doc_b
    client.force_login(staff)
    resp_all = client.get("/api/reports/procedures.xlsx?month=2026-12&scope=all")
    assert resp_all.status_code == 200
    assert "attachment;" in resp_all["Content-Disposition"]
    wb_all = openpyxl.load_workbook(BytesIO(resp_all.content))
    assert wb_all.sheetnames[:2] == ["Resumo", "Detalhes"]
    resumo_rows = [[c.value for c in row] for row in wb_all["Resumo"].iter_rows()]
    assert resumo_rows[-1] == ["TOTAL", 2]

    # Staff requesting scope=mine gets only staff's own procedures (empty for Dec)
    resp_staff_mine = client.get("/api/reports/procedures.xlsx?month=2026-12&scope=mine")
    assert resp_staff_mine.status_code == 200
    wb_staff_mine = openpyxl.load_workbook(BytesIO(resp_staff_mine.content))
    assert wb_staff_mine.sheetnames == ["Procedimentos"]
    assert wb_staff_mine["Procedimentos"].max_row == 1

    # start_date / end_date filter including Nov 30 Bahia
    resp_range = client.get(
        "/api/reports/procedures.xlsx?start_date=2026-11-30&end_date=2026-11-30&scope=all"
    )
    assert resp_range.status_code == 200
    wb_range = openpyxl.load_workbook(BytesIO(resp_range.content))
    resumo_range = [[c.value for c in row] for row in wb_range["Resumo"].iter_rows()]
    assert resumo_range[-1] == ["TOTAL", 1]


@pytest.mark.django_db
def test_reports_endpoint_rejects_invalid_month_param() -> None:
    doctor = _create_doctor("dr.invalido", is_staff=False)
    client = Client()
    client.force_login(doctor)

    assert client.get("/api/reports/procedures.xlsx?month=2026-13").status_code == 400
    assert client.get("/api/reports/procedures.xlsx?month=invalid").status_code == 400


@pytest.mark.django_db
def test_reports_endpoint_allows_team_lead_scope_all_and_isolates_scope_mine() -> None:
    doc_a = _create_doctor("dr.alfa")
    doc_b = _create_doctor("dr.beta")
    team_lead = _create_doctor("dr.chefe", is_team_lead=True, is_staff=False)

    proc_type = ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="CO-01",
    )
    patient = Patient.objects.create(name="Carlos Dias", registration_number="PRONT-200")
    dec_day = datetime(2026, 12, 10, 10, 0, tzinfo=BAHIA_TZ)

    Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=doc_a,
        created_by=doc_a,
        procedure_start_datetime=dec_day,
        procedure_end_datetime=dec_day + timedelta(hours=1),
    )
    Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=doc_b,
        created_by=doc_b,
        procedure_start_datetime=dec_day + timedelta(days=1),
        procedure_end_datetime=dec_day + timedelta(days=1, hours=1),
    )

    client = Client()
    client.force_login(team_lead)

    resp_all = client.get("/api/reports/procedures.xlsx?month=2026-12&scope=all")
    assert resp_all.status_code == 200
    wb_all = openpyxl.load_workbook(BytesIO(resp_all.content))
    assert wb_all.sheetnames[:2] == ["Resumo", "Detalhes"]
    resumo_rows = [[c.value for c in row] for row in wb_all["Resumo"].iter_rows()]
    assert resumo_rows[-1] == ["TOTAL", 2]

    resp_mine = client.get("/api/reports/procedures.xlsx?month=2026-12&scope=mine")
    assert resp_mine.status_code == 200
    wb_mine = openpyxl.load_workbook(BytesIO(resp_mine.content))
    assert wb_mine.sheetnames == ["Procedimentos"]
    assert wb_mine["Procedimentos"].max_row == 1
