from datetime import timedelta

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType


@pytest.mark.django_db
def test_bootstrap_requires_authentication() -> None:
    client = Client()
    resp = client.get("/api/bootstrap")
    assert resp.status_code == 401


@pytest.mark.django_db
def test_bootstrap_filters_active_types_doctors_and_lgpd_recent_patients() -> None:
    doctor_a = User.objects.create_user(
        username="dr.alpha",
        ad_upn="dr.alpha@hospital.local",
        first_name="Alice",
        last_name="Melo",
        professional_registration_number="CRM-BA 1001",
        department="Cirurgia Geral",
    )
    doctor_b = User.objects.create_user(
        username="dr.beta",
        ad_upn="dr.beta@hospital.local",
        first_name="Bruno",
        last_name="Dias",
        professional_registration_number="CRM-BA 1002",
        department="Ortopedia",
    )
    superuser_doc = User.objects.create_superuser(
        username="dr.diretor",
        ad_upn="dr.diretor@hospital.local",
        first_name="Carlos",
        last_name="Reis",
        professional_registration_number="CRM-BA 9000",
        department="Diretoria",
    )
    User.objects.create_superuser(
        username="admin.local",
        password="local-password",
    )
    User.objects.create_user(
        username="dr.bloqueado",
        ad_upn="dr.bloqueado@hospital.local",
        account_status=User.AccountStatus.BLOCKED,
    )
    User.objects.create_user(
        username="dr.inativo",
        ad_upn="dr.inativo@hospital.local",
        is_active=False,
    )

    active_type = ProcedureType.objects.create(
        name="Apendicectomia",
        short_name="Apendic",
        code="PROC-01",
        description="Remoção de apêndice",
        is_active=True,
    )
    ProcedureType.objects.create(
        name="Procedimento Inativo",
        short_name="Inativo",
        code="PROC-99",
        is_active=False,
    )

    p_surgeon = Patient.objects.create(name="Paciente Cirurgia", registration_number="PRONT-001")
    p_created = Patient.objects.create(name="Paciente Terceiro", registration_number="PRONT-002")
    p_other = Patient.objects.create(name="Paciente Outro Medico", registration_number="PRONT-003")
    Patient.objects.create(name="Paciente Sem Procedimento", registration_number="PRONT-004")

    base_dt = timezone.now() - timedelta(days=5)
    Procedure.objects.create(
        procedure_type=active_type,
        patient=p_surgeon,
        surgeon=doctor_a,
        created_by=doctor_b,
        procedure_start_datetime=base_dt,
        procedure_end_datetime=base_dt + timedelta(hours=1),
    )
    Procedure.objects.create(
        procedure_type=active_type,
        patient=p_surgeon,
        surgeon=doctor_a,
        created_by=doctor_a,
        procedure_start_datetime=base_dt + timedelta(hours=2),
        procedure_end_datetime=base_dt + timedelta(hours=3),
    )
    Procedure.objects.create(
        procedure_type=active_type,
        patient=p_created,
        surgeon=doctor_b,
        created_by=doctor_a,
        procedure_start_datetime=base_dt + timedelta(days=1),
        procedure_end_datetime=base_dt + timedelta(days=1, hours=1),
    )
    Procedure.objects.create(
        procedure_type=active_type,
        patient=p_other,
        surgeon=doctor_b,
        created_by=doctor_b,
        procedure_start_datetime=base_dt + timedelta(days=2),
        procedure_end_datetime=base_dt + timedelta(days=2, hours=1),
    )

    client = Client()
    client.force_login(doctor_a)
    resp = client.get("/api/bootstrap")
    assert resp.status_code == 200

    payload = resp.json()
    assert payload["user"]["id"] == doctor_a.pk
    assert payload["user"]["username"] == "dr.alpha"

    assert payload["procedure_types"] == [
        {
            "id": active_type.pk,
            "name": "Apendicectomia",
            "short_name": "Apendic",
            "code": "PROC-01",
            "description": "Remoção de apêndice",
        }
    ]

    doctor_ids = {item["id"] for item in payload["doctors"]}
    assert doctor_ids == {doctor_a.pk, doctor_b.pk, superuser_doc.pk}

    assert payload["recent_patients"] == [
        {
            "id": p_created.pk,
            "name": "Paciente Terceiro",
            "registration_number": "PRONT-002",
        },
        {
            "id": p_surgeon.pk,
            "name": "Paciente Cirurgia",
            "registration_number": "PRONT-001",
        },
    ]


@pytest.mark.django_db
def test_bootstrap_caps_recent_patients_at_100() -> None:
    doctor = User.objects.create_user(username="dr.volume", ad_upn="dr.volume@hospital.local")
    proc_type = ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="PROC-10",
    )
    base_dt = timezone.now() - timedelta(days=10)

    patients: list[Patient] = []
    for idx in range(105):
        patient = Patient.objects.create(
            name=f"Paciente {idx:03d}",
            registration_number=f"PRONT-{idx:03d}",
        )
        patients.append(patient)
        start = base_dt + timedelta(minutes=idx * 10)
        Procedure.objects.create(
            procedure_type=proc_type,
            patient=patient,
            surgeon=doctor,
            created_by=doctor,
            procedure_start_datetime=start,
            procedure_end_datetime=start + timedelta(minutes=5),
        )

    client = Client()
    client.force_login(doctor)
    resp = client.get("/api/bootstrap")
    assert resp.status_code == 200

    recent = resp.json()["recent_patients"]
    assert len(recent) == 100
    assert recent[0]["id"] == patients[104].pk
    assert recent[-1]["id"] == patients[5].pk
    returned_ids = {item["id"] for item in recent}
    for old_patient in patients[:5]:
        assert old_patient.pk not in returned_ids


@pytest.mark.django_db
def test_patients_search_auth_empty_query_and_limit_10() -> None:
    doctor = User.objects.create_user(username="dr.busca", ad_upn="dr.busca@hospital.local")
    for idx in range(12):
        Patient.objects.create(
            name=f"Maria Teste {idx:02d}",
            registration_number=f"PRONT-{idx:03d}",
        )
    Patient.objects.create(name="Outro Nome", registration_number="OUTRO-999")

    anon_client = Client()
    assert anon_client.get("/api/patients/search?q=Maria").status_code == 401

    client = Client()
    client.force_login(doctor)

    assert client.get("/api/patients/search").json() == []
    assert client.get("/api/patients/search?q=").json() == []
    assert client.get("/api/patients/search?q=   ").json() == []

    by_name = client.get("/api/patients/search?q=maria")
    assert by_name.status_code == 200
    assert len(by_name.json()) == 10

    by_reg = client.get("/api/patients/search?q=PRONT-011")
    assert by_reg.status_code == 200
    assert by_reg.json() == [
        {
            "id": Patient.objects.get(registration_number="PRONT-011").pk,
            "name": "Maria Teste 11",
            "registration_number": "PRONT-011",
        }
    ]
