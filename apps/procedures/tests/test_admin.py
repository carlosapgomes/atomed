from datetime import timedelta
from io import BytesIO

import openpyxl
import pytest
from django.contrib import admin
from django.test import Client
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import User
from apps.procedures.admin import PatientAdmin, ProcedureAdmin, ProcedureTypeAdmin
from apps.procedures.models import Patient, Procedure, ProcedureType
from config.admin import AtoMedAdminSite


def test_procedure_type_admin_configuration() -> None:
    assert ProcedureType in admin.site._registry
    model_admin = admin.site._registry[ProcedureType]
    assert isinstance(model_admin, ProcedureTypeAdmin)
    assert model_admin.search_fields == ("name", "short_name", "code")
    assert model_admin.list_filter == ("is_active",)


@pytest.mark.django_db
def test_procedure_type_admin_crud_search_and_filter(client: Client) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    client.force_login(superuser)

    add_url = reverse("admin:procedures_proceduretype_add")
    add_resp = client.post(
        add_url,
        {
            "name": "Hernioplastia Inguinal",
            "short_name": "Hernia Ing",
            "code": "HERN-01",
            "description": "Correção cirúrgica de hérnia inguinal",
            "is_active": "on",
        },
    )
    assert add_resp.status_code == 302

    proc = ProcedureType.objects.get(code="HERN-01")
    assert proc.is_active is True

    # Inativação pelo Admin
    change_url = reverse("admin:procedures_proceduretype_change", args=[proc.pk])
    change_resp = client.post(
        change_url,
        {
            "name": "Hernioplastia Inguinal",
            "short_name": "Hernia Ing",
            "code": "HERN-01",
            "description": "Correção cirúrgica de hérnia inguinal",
        },
    )
    assert change_resp.status_code == 302
    proc.refresh_from_db()
    assert proc.is_active is False

    ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="COLEC-01",
        is_active=True,
    )

    changelist_url = reverse("admin:procedures_proceduretype_changelist")
    filtered_inactive = client.get(changelist_url, {"is_active__exact": "0"})
    assert filtered_inactive.status_code == 200
    assert "HERN-01" in filtered_inactive.content.decode("utf-8")
    assert "COLEC-01" not in filtered_inactive.content.decode("utf-8")

    searched = client.get(changelist_url, {"q": "COLEC-01"})
    assert searched.status_code == 200
    assert "COLEC-01" in searched.content.decode("utf-8")
    assert "HERN-01" not in searched.content.decode("utf-8")


def test_patient_and_procedure_admin_configuration() -> None:
    assert isinstance(admin.site, AtoMedAdminSite)

    assert Patient in admin.site._registry
    patient_admin = admin.site._registry[Patient]
    assert isinstance(patient_admin, PatientAdmin)
    assert "name" in patient_admin.list_display
    assert "registration_number" in patient_admin.list_display
    assert "name" in patient_admin.search_fields
    assert "registration_number" in patient_admin.search_fields
    assert len(patient_admin.list_filter) > 0

    assert Procedure in admin.site._registry
    procedure_admin = admin.site._registry[Procedure]
    assert isinstance(procedure_admin, ProcedureAdmin)
    assert "procedure_type" in procedure_admin.list_display
    assert "patient" in procedure_admin.list_display
    assert "surgeon" in procedure_admin.list_display
    assert len(procedure_admin.search_fields) > 0
    assert len(procedure_admin.list_filter) > 0


@pytest.mark.django_db
def test_patient_and_procedure_admin_changelist_and_search(client: Client) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    client.force_login(superuser)

    patient_a = Patient.objects.create(name="Paciente Alfa", registration_number="REG-001")
    Patient.objects.create(name="Paciente Beta", registration_number="REG-002")

    proc_type = ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="COL-01",
    )
    surgeon = User.objects.create_user(
        username="dr.silva",
        first_name="João",
        last_name="Silva",
    )
    start = timezone.now() - timedelta(hours=2)
    Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient_a,
        surgeon=surgeon,
        auxiliary_name="Auxiliar Externo",
        created_by=surgeon,
        procedure_start_datetime=start,
        procedure_end_datetime=start + timedelta(hours=1),
    )

    patient_changelist = client.get(
        reverse("admin:procedures_patient_changelist"),
        {"q": "REG-001"},
    )
    assert patient_changelist.status_code == 200
    patient_html = patient_changelist.content.decode("utf-8")
    assert "Paciente Alfa" in patient_html
    assert "Paciente Beta" not in patient_html

    procedure_changelist = client.get(
        reverse("admin:procedures_procedure_changelist"),
        {"q": "REG-001"},
    )
    assert procedure_changelist.status_code == 200
    procedure_html = procedure_changelist.content.decode("utf-8")
    assert "Paciente Alfa" in procedure_html
    assert "Auxiliar Externo" in procedure_html
    assert "reimbursement_value" not in procedure_html


@pytest.mark.django_db
def test_procedure_admin_export_xlsx_action(client: Client) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    client.force_login(superuser)

    patient = Patient.objects.create(name="Paciente Export", registration_number="REG-EXP-1")
    proc_type = ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="COL-EXP",
    )
    surgeon = User.objects.create_user(
        username="dr.export",
        first_name="Pedro",
        last_name="Mendes",
        professional_registration_number="CRM-EXP",
        department="Cirurgia",
    )
    start = timezone.now() - timedelta(hours=3)
    proc = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=surgeon,
        procedure_start_datetime=start,
        procedure_end_datetime=start + timedelta(hours=1),
        notes="Exportacao via Admin",
    )

    changelist_url = reverse("admin:procedures_procedure_changelist")
    resp = client.post(
        changelist_url,
        {
            "action": "export_admin_xlsx",
            "_selected_action": [str(proc.pk)],
        },
    )
    assert resp.status_code == 200
    assert (
        resp["Content-Type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert "attachment;" in resp["Content-Disposition"]

    wb = openpyxl.load_workbook(BytesIO(resp.content))
    assert wb.sheetnames[:2] == ["Resumo", "Detalhes"]
    assert "Pedro Mendes" in wb.sheetnames
    resumo_rows = [[c.value for c in row] for row in wb["Resumo"].iter_rows()]
    assert resumo_rows[-1] == ["TOTAL", 1]
