from datetime import date, datetime, timedelta
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from django.db import IntegrityError
from django.utils import timezone

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType
from apps.procedures.schemas import ProcedureUpdateIn, SyncProcedureItemIn
from apps.procedures.services import (
    ProcedureNotFoundError,
    ProcedurePermissionError,
    ProcedureValidationError,
    delete_procedure,
    list_procedures_for_user,
    sync_procedures_batch,
    update_procedure,
)

BAHIA_TZ = ZoneInfo("America/Bahia")


def _make_doctor(
    username: str,
    *,
    is_staff: bool = False,
    is_team_lead: bool = False,
    active: bool = True,
) -> User:
    return User.objects.create_user(
        username=username,
        ad_upn=f"{username}@hospital.local",
        first_name=username.split(".")[0].title(),
        last_name="Medico",
        professional_registration_number=f"CRM-{username}",
        department="Cirurgia",
        is_staff=is_staff,
        is_team_lead=is_team_lead,
        is_active=active,
    )


def _make_type(code: str = "PROC-01", *, is_active: bool = True) -> ProcedureType:
    return ProcedureType.objects.create(
        name=f"Procedimento {code}",
        short_name=f"Short {code}",
        code=code,
        is_active=is_active,
    )


@pytest.mark.django_db
def test_sync_procedures_batch_creates_patient_normalizes_and_is_idempotent() -> None:
    creator = _make_doctor("dr.criador")
    surgeon = _make_doctor("dr.cirurgiao")
    aux = _make_doctor("dr.auxiliar")
    proc_type = _make_type()
    start = datetime(2026, 12, 10, 14, 0, tzinfo=BAHIA_TZ)
    end = datetime(2026, 12, 10, 15, 30, tzinfo=BAHIA_TZ)
    uid_one = uuid4()
    uid_two = uuid4()

    results = sync_procedures_batch(
        creator,
        [
            SyncProcedureItemIn(
                client_uuid=uid_one,
                procedure_type_id=proc_type.pk,
                patient_name="  Maria Souza ",
                patient_registration_number="  PRONT-500  ",
                surgeon_id=surgeon.pk,
                auxiliary_user_id=aux.pk,
                auxiliary_name="Ignorado quando aux user informado",
                procedure_start_datetime=start,
                procedure_end_datetime=end,
                notes="Sem intercorrencias",
            ),
            SyncProcedureItemIn(
                client_uuid=uid_two,
                procedure_type_id=proc_type.pk,
                patient_name="Maria Souza",
                patient_registration_number="PRONT-500",
                auxiliary_name="Dra. Externa",
                procedure_start_datetime=start + timedelta(hours=3),
                procedure_end_datetime=end + timedelta(hours=3),
            ),
            SyncProcedureItemIn(
                client_uuid=uid_one,
                procedure_type_id=proc_type.pk,
                patient_name="Maria Souza",
                patient_registration_number="PRONT-500",
                procedure_start_datetime=start,
                procedure_end_datetime=end,
            ),
        ],
    )

    assert len(results) == 3
    assert results[0].status == "synced"
    assert results[0].client_uuid == uid_one
    assert results[0].id is not None

    assert results[1].status == "synced"
    assert results[1].client_uuid == uid_two
    assert results[1].id is not None

    assert results[2].status == "duplicate"
    assert results[2].client_uuid == uid_one
    assert results[2].id == results[0].id

    assert Patient.objects.count() == 1
    patient = Patient.objects.get()
    assert patient.registration_number == "PRONT-500"
    assert patient.name == "Maria Souza"

    assert Procedure.objects.count() == 2
    proc_one = Procedure.objects.get(pk=results[0].id)
    assert proc_one.created_by_id == creator.pk
    assert proc_one.surgeon_id == surgeon.pk
    assert proc_one.auxiliary_user_id == aux.pk
    assert proc_one.auxiliary_name == ""

    proc_two = Procedure.objects.get(pk=results[1].id)
    assert proc_two.surgeon_id == creator.pk
    assert proc_two.auxiliary_user is None
    assert proc_two.auxiliary_name == "Dra. Externa"


@pytest.mark.django_db
def test_sync_procedures_batch_isolates_errors_and_handles_concurrent_integrity_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    doctor = _make_doctor("dr.lote")
    inactive_doc = _make_doctor("dr.inativo", active=False)
    blocked_doc = User.objects.create_user(
        username="dr.bloqueado",
        ad_upn="dr.bloqueado@hospital.local",
        account_status=User.AccountStatus.BLOCKED,
    )
    active_type = _make_type("PROC-ACT", is_active=True)
    inactive_type = _make_type("PROC-INA", is_active=False)
    start = datetime(2026, 12, 11, 9, 0, tzinfo=BAHIA_TZ)
    valid_uid = uuid4()

    results = sync_procedures_batch(
        doctor,
        [
            SyncProcedureItemIn(
                client_uuid=uuid4(),
                procedure_type_id=active_type.pk,
                patient_name="Paciente Invalido Hora",
                patient_registration_number="PRONT-ERR-1",
                procedure_start_datetime=start,
                procedure_end_datetime=start,
            ),
            SyncProcedureItemIn(
                client_uuid=uuid4(),
                procedure_type_id=inactive_type.pk,
                patient_name="Paciente Tipo Inativo",
                patient_registration_number="PRONT-ERR-2",
                procedure_start_datetime=start,
                procedure_end_datetime=start + timedelta(hours=1),
            ),
            SyncProcedureItemIn(
                client_uuid=uuid4(),
                procedure_type_id=active_type.pk,
                patient_name="Paciente Cirurgiao Inativo",
                patient_registration_number="PRONT-ERR-3",
                surgeon_id=inactive_doc.pk,
                procedure_start_datetime=start,
                procedure_end_datetime=start + timedelta(hours=1),
            ),
            SyncProcedureItemIn(
                client_uuid=uuid4(),
                procedure_type_id=active_type.pk,
                patient_name="Paciente Cirurgiao Bloqueado",
                patient_registration_number="PRONT-ERR-4",
                surgeon_id=blocked_doc.pk,
                procedure_start_datetime=start,
                procedure_end_datetime=start + timedelta(hours=1),
            ),
            SyncProcedureItemIn(
                client_uuid=valid_uid,
                procedure_type_id=active_type.pk,
                patient_name="Paciente Valido",
                patient_registration_number="PRONT-OK-1",
                procedure_start_datetime=start,
                procedure_end_datetime=start + timedelta(hours=1),
            ),
        ],
    )

    assert [r.status for r in results] == ["error", "error", "error", "error", "synced"]
    assert all(r.error for r in results[:4])
    assert Procedure.objects.filter(client_uuid=valid_uid).exists()

    # Simula corrida paralela: registro inserido entre a verificacao inicial e o save()
    race_uid = uuid4()
    patient = Patient.objects.create(name="Paciente Race", registration_number="PRONT-RACE")
    existing = Procedure.objects.create(
        client_uuid=race_uid,
        procedure_type=active_type,
        patient=patient,
        surgeon=doctor,
        created_by=doctor,
        procedure_start_datetime=start + timedelta(hours=2),
        procedure_end_datetime=start + timedelta(hours=3),
    )

    original_filter = Procedure.objects.filter
    first_check_done = False

    def fake_filter(*args: Any, **kwargs: Any) -> Any:
        nonlocal first_check_done
        if not first_check_done and kwargs.get("client_uuid") == race_uid:
            first_check_done = True
            return Procedure.objects.none()
        return original_filter(*args, **kwargs)

    monkeypatch.setattr(Procedure.objects, "filter", fake_filter)
    race_result = sync_procedures_batch(
        doctor,
        [
            SyncProcedureItemIn(
                client_uuid=race_uid,
                procedure_type_id=active_type.pk,
                patient_name="Paciente Race",
                patient_registration_number="PRONT-RACE",
                procedure_start_datetime=start + timedelta(hours=2),
                procedure_end_datetime=start + timedelta(hours=3),
            )
        ],
    )
    assert len(race_result) == 1
    assert race_result[0].status == "duplicate"
    assert race_result[0].id == existing.pk

    # Simula IntegrityError generico quando nao ha duplicidade de client_uuid
    def raise_integrity(*args: Any, **kwargs: Any) -> None:
        raise IntegrityError("forced constraint failure")

    monkeypatch.setattr(Procedure, "save", raise_integrity)
    err_result = sync_procedures_batch(
        doctor,
        [
            SyncProcedureItemIn(
                client_uuid=uuid4(),
                procedure_type_id=active_type.pk,
                patient_name="Paciente Integrity",
                patient_registration_number="PRONT-INT",
                procedure_start_datetime=start + timedelta(hours=4),
                procedure_end_datetime=start + timedelta(hours=5),
            )
        ],
    )
    assert err_result[0].status == "error"
    assert err_result[0].error


@pytest.mark.django_db
def test_list_update_and_delete_services_permissions_and_bahia_bounds() -> None:
    creator = _make_doctor("dr.autor")
    surgeon = _make_doctor("dr.exec")
    other = _make_doctor("dr.terceiro")
    staff = _make_doctor("dr.staff", is_staff=True)
    proc_type = _make_type("PROC-LIST")
    patient = Patient.objects.create(name="Paciente Teste", registration_number="PRONT-900")

    late_local_start = datetime(2026, 12, 14, 22, 30, tzinfo=BAHIA_TZ)
    proc = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=creator,
        procedure_start_datetime=late_local_start,
        procedure_end_datetime=late_local_start + timedelta(minutes=45),
    )

    assert list(list_procedures_for_user(creator, date(2026, 12, 14), date(2026, 12, 14))) == [proc]
    assert list(list_procedures_for_user(surgeon, date(2026, 12, 15), date(2026, 12, 15))) == []
    assert list(list_procedures_for_user(other)) == []
    assert list(list_procedures_for_user(staff)) == [proc]

    with pytest.raises(ProcedurePermissionError):
        update_procedure(
            other,
            proc.pk,
            ProcedureUpdateIn(
                procedure_type_id=proc_type.pk,
                patient_name="Alterado",
                patient_registration_number="PRONT-900",
                procedure_start_datetime=timezone.now() - timedelta(days=90),
                procedure_end_datetime=timezone.now() - timedelta(days=90) + timedelta(hours=1),
            ),
        )

    with pytest.raises(ProcedureNotFoundError):
        delete_procedure(staff, 999999)

    with pytest.raises(ProcedureValidationError):
        update_procedure(
            creator,
            proc.pk,
            ProcedureUpdateIn(
                procedure_type_id=proc_type.pk,
                patient_name="Paciente Teste",
                patient_registration_number="PRONT-900",
                procedure_start_datetime=late_local_start,
                procedure_end_datetime=late_local_start - timedelta(minutes=1),
            ),
        )

    retro_start = datetime(2026, 10, 5, 8, 0, tzinfo=BAHIA_TZ)
    updated = update_procedure(
        surgeon,
        proc.pk,
        ProcedureUpdateIn(
            procedure_type_id=proc_type.pk,
            patient_name="Paciente Corrigido",
            patient_registration_number="PRONT-900",
            surgeon_id=surgeon.pk,
            auxiliary_name="Auxiliar Livre",
            procedure_start_datetime=retro_start,
            procedure_end_datetime=retro_start + timedelta(hours=2),
            notes="Edicao retroativa",
        ),
    )
    assert updated.patient.name == "Paciente Corrigido"
    assert updated.resolved_auxiliary_name == "Auxiliar Livre"
    assert updated.notes == "Edicao retroativa"

    with pytest.raises(ProcedurePermissionError):
        delete_procedure(other, proc.pk)

    delete_procedure(creator, proc.pk)
    assert not Procedure.objects.filter(pk=proc.pk).exists()


@pytest.mark.django_db
def test_team_lead_can_list_filter_by_surgeon_update_and_delete_team_procedures() -> None:
    surgeon_a = _make_doctor("dr.equipe.a")
    surgeon_b = _make_doctor("dr.equipe.b")
    team_lead = _make_doctor("dr.chefe", is_team_lead=True)
    proc_type = _make_type("PROC-LEAD")
    patient = Patient.objects.create(name="Paciente Equipe", registration_number="PRONT-LEAD")

    start_a = datetime(2026, 12, 12, 9, 0, tzinfo=BAHIA_TZ)
    proc_a = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon_a,
        created_by=surgeon_a,
        procedure_start_datetime=start_a,
        procedure_end_datetime=start_a + timedelta(hours=1),
    )
    proc_b = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon_b,
        created_by=surgeon_b,
        procedure_start_datetime=start_a + timedelta(hours=2),
        procedure_end_datetime=start_a + timedelta(hours=3),
    )

    assert list(list_procedures_for_user(team_lead)) == [proc_b, proc_a]
    assert list(list_procedures_for_user(team_lead, surgeon_id=surgeon_a.pk)) == [proc_a]
    # Usuário comum com filtro surgeon_id de terceiro continua restrito ao próprio escopo.
    assert list(list_procedures_for_user(surgeon_a, surgeon_id=surgeon_b.pk)) == []

    updated = update_procedure(
        team_lead,
        proc_a.pk,
        ProcedureUpdateIn(
            procedure_type_id=proc_type.pk,
            patient_name="Paciente Atualizado Chefe",
            patient_registration_number="PRONT-LEAD",
            surgeon_id=surgeon_a.pk,
            procedure_start_datetime=start_a,
            procedure_end_datetime=start_a + timedelta(hours=1),
            notes="Ajustado pelo chefe",
        ),
    )
    assert updated.notes == "Ajustado pelo chefe"

    delete_procedure(team_lead, proc_b.pk)
    assert not Procedure.objects.filter(pk=proc_b.pk).exists()
