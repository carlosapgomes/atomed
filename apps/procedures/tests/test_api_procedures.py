from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.test import Client

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType

BAHIA_TZ = ZoneInfo("America/Bahia")


def _create_doctor(username: str, *, is_staff: bool = False) -> User:
    return User.objects.create_user(
        username=username,
        ad_upn=f"{username}@hospital.local",
        first_name=username.split(".")[0].title(),
        last_name="Costa",
        professional_registration_number=f"CRM-{username}",
        department="Cirurgia",
        is_staff=is_staff,
    )


@pytest.mark.django_db
def test_procedures_endpoints_require_authentication_and_csrf() -> None:
    anon = Client()
    assert anon.get("/api/procedures").status_code == 401
    assert (
        anon.put("/api/procedures/1", data={}, content_type="application/json").status_code == 401
    )
    assert anon.delete("/api/procedures/1").status_code == 401

    doctor = _create_doctor("dr.sec")
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.force_login(doctor)
    assert csrf_client.delete("/api/procedures/1").status_code == 403


@pytest.mark.django_db
def test_list_procedures_filters_by_visibility_and_bahia_local_date() -> None:
    creator = _create_doctor("dr.autor")
    surgeon = _create_doctor("dr.cirurgiao")
    outsider = _create_doctor("dr.estranho")
    staff = _create_doctor("dr.admin", is_staff=True)

    proc_type = ProcedureType.objects.create(
        name="Hernioplastia",
        short_name="Hernia",
        code="PROC-10",
    )
    patient = Patient.objects.create(name="Joao Lima", registration_number="PRONT-2230")

    # 22:30 America/Bahia (-03:00) == 01:30 UTC do dia 15/12
    night_bahia_start = datetime(2026, 12, 14, 22, 30, tzinfo=BAHIA_TZ)
    proc_night = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=creator,
        procedure_start_datetime=night_bahia_start,
        procedure_end_datetime=night_bahia_start + timedelta(hours=1),
    )

    other_start = datetime(2026, 12, 15, 10, 0, tzinfo=BAHIA_TZ)
    proc_other = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=outsider,
        created_by=outsider,
        procedure_start_datetime=other_start,
        procedure_end_datetime=other_start + timedelta(hours=1),
    )

    client = Client()

    client.force_login(creator)
    resp_dec14 = client.get("/api/procedures?start_date=2026-12-14&end_date=2026-12-14")
    assert resp_dec14.status_code == 200
    assert [item["id"] for item in resp_dec14.json()] == [proc_night.pk]

    resp_dec15 = client.get("/api/procedures?start_date=2026-12-15&end_date=2026-12-15")
    assert resp_dec15.status_code == 200
    assert resp_dec15.json() == []

    client.force_login(surgeon)
    resp_surgeon = client.get("/api/procedures")
    assert resp_surgeon.status_code == 200
    assert [item["id"] for item in resp_surgeon.json()] == [proc_night.pk]

    client.force_login(outsider)
    resp_outsider = client.get("/api/procedures")
    assert resp_outsider.status_code == 200
    assert [item["id"] for item in resp_outsider.json()] == [proc_other.pk]

    client.force_login(staff)
    resp_staff = client.get("/api/procedures")
    assert resp_staff.status_code == 200
    assert {item["id"] for item in resp_staff.json()} == {proc_night.pk, proc_other.pk}


@pytest.mark.django_db
def test_update_retroactive_and_delete_permissions_and_auxiliary_modes() -> None:
    creator = _create_doctor("dr.criador")
    surgeon = _create_doctor("dr.exec")
    aux_doc = _create_doctor("dr.aux")
    third_party = _create_doctor("dr.terceiro")
    staff = _create_doctor("dr.staff", is_staff=True)

    proc_type = ProcedureType.objects.create(
        name="Apendicectomia",
        short_name="Apendic",
        code="PROC-20",
    )
    patient = Patient.objects.create(name="Ana Clara", registration_number="PRONT-700")
    start = datetime(2026, 12, 10, 9, 0, tzinfo=BAHIA_TZ)
    proc = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=creator,
        procedure_start_datetime=start,
        procedure_end_datetime=start + timedelta(hours=1),
    )

    client = Client()

    # Terceiro sem vinculo recebe 403 em PUT e DELETE, e 404 para ID inexistente
    client.force_login(third_party)
    assert (
        client.put(
            f"/api/procedures/{proc.pk}",
            data={
                "procedure_type_id": proc_type.pk,
                "patient_name": "Ana Clara",
                "patient_registration_number": "PRONT-700",
                "procedure_start_datetime": start.isoformat(),
                "procedure_end_datetime": (start + timedelta(hours=1)).isoformat(),
            },
            content_type="application/json",
        ).status_code
        == 403
    )
    assert client.delete(f"/api/procedures/{proc.pk}").status_code == 403
    assert client.delete("/api/procedures/999999").status_code == 404

    # Edicao retroativa (mes anterior) pelo cirurgiao com auxiliar cadastrado e troca para livre
    retro_start = datetime(2026, 9, 15, 14, 0, tzinfo=BAHIA_TZ)
    client.force_login(surgeon)
    put_aux_user = client.put(
        f"/api/procedures/{proc.pk}",
        data={
            "procedure_type_id": proc_type.pk,
            "patient_name": "Ana Clara Editada",
            "patient_registration_number": "PRONT-700",
            "surgeon_id": surgeon.pk,
            "auxiliary_user_id": aux_doc.pk,
            "auxiliary_name": "Texto Ignorado",
            "procedure_start_datetime": retro_start.isoformat(),
            "procedure_end_datetime": (retro_start + timedelta(hours=2)).isoformat(),
            "notes": "Lancamento retroativo de setembro",
        },
        content_type="application/json",
    )
    assert put_aux_user.status_code == 200
    body = put_aux_user.json()
    assert body["patient"]["name"] == "Ana Clara Editada"
    assert body["auxiliary_user"]["id"] == aux_doc.pk
    assert body["auxiliary_name"] == ""
    assert body["resolved_auxiliary_name"] == aux_doc.display_name
    assert body["notes"] == "Lancamento retroativo de setembro"

    # Autor (created_by) edita para auxiliar texto livre e depois exclui
    client.force_login(creator)
    put_aux_free = client.put(
        f"/api/procedures/{proc.pk}",
        data={
            "procedure_type_id": proc_type.pk,
            "patient_name": "Ana Clara Editada",
            "patient_registration_number": "PRONT-700",
            "surgeon_id": surgeon.pk,
            "auxiliary_name": "Dr. Externo Livre",
            "procedure_start_datetime": retro_start.isoformat(),
            "procedure_end_datetime": (retro_start + timedelta(hours=2)).isoformat(),
            "notes": "Auxiliar livre",
        },
        content_type="application/json",
    )
    assert put_aux_free.status_code == 200
    assert put_aux_free.json()["auxiliary_user"] is None
    assert put_aux_free.json()["resolved_auxiliary_name"] == "Dr. Externo Livre"

    # Validacao end <= start retorna 400
    bad_put = client.put(
        f"/api/procedures/{proc.pk}",
        data={
            "procedure_type_id": proc_type.pk,
            "patient_name": "Ana Clara",
            "patient_registration_number": "PRONT-700",
            "procedure_start_datetime": retro_start.isoformat(),
            "procedure_end_datetime": retro_start.isoformat(),
        },
        content_type="application/json",
    )
    assert bad_put.status_code == 400

    del_resp = client.delete(f"/api/procedures/{proc.pk}")
    assert del_resp.status_code == 200
    assert del_resp.json() == {"ok": True}
    assert not Procedure.objects.filter(pk=proc.pk).exists()

    # Staff tambem pode excluir procedimento de terceiros
    proc_staff = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=third_party,
        created_by=third_party,
        procedure_start_datetime=start,
        procedure_end_datetime=start + timedelta(hours=1),
    )
    client.force_login(staff)
    assert client.delete(f"/api/procedures/{proc_staff.pk}").status_code == 200
    assert not Procedure.objects.filter(pk=proc_staff.pk).exists()
