from datetime import datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from django.test import Client

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType

BAHIA_TZ = ZoneInfo("America/Bahia")


def _create_doctor(username: str, *, is_active: bool = True) -> User:
    return User.objects.create_user(
        username=username,
        ad_upn=f"{username}@hospital.local",
        first_name=username.replace(".", " ").title(),
        last_name="Silva",
        professional_registration_number=f"CRM-{username}",
        department="Cirurgia Geral",
        is_active=is_active,
    )


@pytest.mark.django_db
def test_sync_procedures_requires_auth_and_csrf() -> None:
    anon = Client()
    anon_resp = anon.post("/api/sync/procedures", data=[], content_type="application/json")
    assert anon_resp.status_code == 401

    doctor = _create_doctor("dr.csrf")
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.force_login(doctor)

    no_csrf_resp = csrf_client.post(
        "/api/sync/procedures",
        data=[],
        content_type="application/json",
    )
    assert no_csrf_resp.status_code == 403

    csrf_client.get("/api/auth/csrf")
    csrf_token = csrf_client.cookies["csrftoken"].value
    ok_resp = csrf_client.post(
        "/api/sync/procedures",
        data=[],
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json() == []


@pytest.mark.django_db
def test_sync_procedures_idempotency_mixed_batch_and_auxiliary_modes() -> None:
    creator = _create_doctor("dr.lancador")
    surgeon = _create_doctor("dr.cirurgiao")
    aux_doc = _create_doctor("dr.auxiliar")
    inactive_doc = _create_doctor("dr.inativo", is_active=False)

    active_type = ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="PROC-01",
        is_active=True,
    )
    inactive_type = ProcedureType.objects.create(
        name="Antigo",
        short_name="Antigo",
        code="PROC-99",
        is_active=False,
    )

    existing_uid = uuid4()
    existing_patient = Patient.objects.create(
        name="Paciente Previo",
        registration_number="PRONT-01",
    )
    start = datetime(2026, 12, 12, 10, 0, tzinfo=BAHIA_TZ)
    existing_proc = Procedure.objects.create(
        client_uuid=existing_uid,
        procedure_type=active_type,
        patient=existing_patient,
        surgeon=creator,
        created_by=creator,
        procedure_start_datetime=start,
        procedure_end_datetime=start + timedelta(hours=1),
    )

    new_uid_1 = uuid4()
    new_uid_2 = uuid4()
    invalid_time_uid = uuid4()
    invalid_type_uid = uuid4()
    invalid_surgeon_uid = uuid4()

    client = Client()
    client.force_login(creator)

    payload = [
        {
            "client_uuid": str(existing_uid),
            "procedure_type_id": active_type.pk,
            "patient_name": "Paciente Previo",
            "patient_registration_number": "PRONT-01",
            "procedure_start_datetime": start.isoformat(),
            "procedure_end_datetime": (start + timedelta(hours=1)).isoformat(),
        },
        {
            "client_uuid": str(new_uid_1),
            "procedure_type_id": active_type.pk,
            "patient_name": "Novo Paciente 1",
            "patient_registration_number": "  PRONT-02 ",
            "surgeon_id": surgeon.pk,
            "auxiliary_user_id": aux_doc.pk,
            "procedure_start_datetime": (start + timedelta(hours=2)).isoformat(),
            "procedure_end_datetime": (start + timedelta(hours=3)).isoformat(),
            "notes": "Com cirurgiao e auxiliar cadastrados",
        },
        {
            "client_uuid": str(invalid_time_uid),
            "procedure_type_id": active_type.pk,
            "patient_name": "Paciente Erro Tempo",
            "patient_registration_number": "PRONT-03",
            "procedure_start_datetime": (start + timedelta(hours=4)).isoformat(),
            "procedure_end_datetime": (start + timedelta(hours=3)).isoformat(),
        },
        {
            "client_uuid": str(invalid_type_uid),
            "procedure_type_id": inactive_type.pk,
            "patient_name": "Paciente Tipo Inativo",
            "patient_registration_number": "PRONT-04",
            "procedure_start_datetime": (start + timedelta(hours=4)).isoformat(),
            "procedure_end_datetime": (start + timedelta(hours=5)).isoformat(),
        },
        {
            "client_uuid": str(invalid_surgeon_uid),
            "procedure_type_id": active_type.pk,
            "patient_name": "Paciente Cirurgiao Inativo",
            "patient_registration_number": "PRONT-05",
            "surgeon_id": inactive_doc.pk,
            "procedure_start_datetime": (start + timedelta(hours=4)).isoformat(),
            "procedure_end_datetime": (start + timedelta(hours=5)).isoformat(),
        },
        {
            "client_uuid": str(new_uid_2),
            "procedure_type_id": active_type.pk,
            "patient_name": "Novo Paciente 2",
            "patient_registration_number": "PRONT-06",
            "auxiliary_name": "Dr. Convidado Externo",
            "procedure_start_datetime": (start + timedelta(hours=5)).isoformat(),
            "procedure_end_datetime": (start + timedelta(hours=6)).isoformat(),
        },
    ]

    resp = client.post("/api/sync/procedures", data=payload, content_type="application/json")
    assert resp.status_code == 200
    body = resp.json()
    assert len(body) == 6

    assert body[0] == {
        "client_uuid": str(existing_uid),
        "status": "duplicate",
        "id": existing_proc.pk,
        "error": None,
    }
    assert body[1]["client_uuid"] == str(new_uid_1)
    assert body[1]["status"] == "synced"
    assert isinstance(body[1]["id"], int)
    assert body[1]["error"] is None

    for idx in (2, 3, 4):
        assert body[idx]["status"] == "error"
        assert body[idx]["id"] is None
        assert body[idx]["error"]

    assert body[5]["client_uuid"] == str(new_uid_2)
    assert body[5]["status"] == "synced"
    assert isinstance(body[5]["id"], int)

    assert Procedure.objects.count() == 3
    proc_1 = Procedure.objects.get(client_uuid=new_uid_1)
    assert proc_1.created_by_id == creator.pk
    assert proc_1.surgeon_id == surgeon.pk
    assert proc_1.auxiliary_user_id == aux_doc.pk
    assert proc_1.patient.registration_number == "PRONT-02"

    proc_2 = Procedure.objects.get(client_uuid=new_uid_2)
    assert proc_2.surgeon_id == creator.pk
    assert proc_2.auxiliary_user is None
    assert proc_2.resolved_auxiliary_name == "Dr. Convidado Externo"

    # Reenvio do item sincronizado deve retornar duplicate com mesmo ID e sem duplicar
    retry_resp = client.post(
        "/api/sync/procedures",
        data=[payload[1]],
        content_type="application/json",
    )
    assert retry_resp.status_code == 200
    assert retry_resp.json() == [
        {
            "client_uuid": str(new_uid_1),
            "status": "duplicate",
            "id": proc_1.pk,
            "error": None,
        }
    ]
    assert Procedure.objects.count() == 3
