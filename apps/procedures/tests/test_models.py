from datetime import timedelta
from pathlib import Path
from uuid import UUID

import pytest
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.utils import timezone

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType


@pytest.mark.django_db
def test_procedure_type_creation_defaults_and_timestamps() -> None:
    proc = ProcedureType.objects.create(
        name="Colecistectomia Videolaparoscópica",
        short_name="Colecistectomia VLP",
        code="PROC-001",
    )

    assert proc.is_active is True
    assert proc.description == ""
    assert proc.created_at is not None
    assert proc.updated_at is not None


@pytest.mark.django_db
@pytest.mark.parametrize(
    "kwargs",
    [
        {"name": "Apendicectomia", "short_name": "Apendicectomia B", "code": "PROC-B"},
        {"name": "Apendicectomia B", "short_name": "Apendic", "code": "PROC-B"},
        {"name": "Apendicectomia B", "short_name": "Apendicectomia B", "code": "PROC-A"},
    ],
)
def test_procedure_type_enforces_unique_name_short_name_and_code(
    kwargs: dict[str, str],
) -> None:
    ProcedureType.objects.create(
        name="Apendicectomia",
        short_name="Apendic",
        code="PROC-A",
    )

    with pytest.raises(IntegrityError):
        ProcedureType.objects.create(**kwargs)


def test_procedure_type_has_no_monetary_fields() -> None:
    field_names = {field.name for field in ProcedureType._meta.get_fields()}
    forbidden = {
        "reimbursement_value",
        "value",
        "price",
        "amount",
        "cost",
        "fee",
        "valor",
    }
    assert field_names.isdisjoint(forbidden)

    procedures_dir = Path(settings.BASE_DIR) / "apps/procedures"
    for py_file in procedures_dir.rglob("*.py"):
        if "tests" in py_file.parts:
            continue
        content = py_file.read_text(encoding="utf-8")
        assert "reimbursement_value" not in content


@pytest.mark.django_db
def test_patient_normalizes_registration_number_on_full_clean_and_save() -> None:
    patient_clean = Patient(name="Maria Silva", registration_number="  PRONT-001  ")
    patient_clean.full_clean()
    assert patient_clean.registration_number == "PRONT-001"

    patient_saved = Patient.objects.create(
        name="João Souza",
        registration_number="  PRONT-002 \t",
    )
    assert patient_saved.registration_number == "PRONT-002"
    assert patient_saved.created_at is not None
    assert patient_saved.updated_at is not None


@pytest.mark.django_db
def test_patient_enforces_unique_normalized_registration_number() -> None:
    Patient.objects.create(name="Maria Silva", registration_number="PRONT-100")

    duplicate = Patient(name="Outra Maria", registration_number=" PRONT-100 ")
    with pytest.raises(ValidationError) as exc_info:
        duplicate.full_clean()
    assert "registration_number" in exc_info.value.message_dict

    with pytest.raises(IntegrityError):
        Patient.objects.create(name="Outra Maria", registration_number=" PRONT-100 ")


@pytest.mark.django_db
def test_procedure_client_uuid_surgeon_created_by_and_retroactive_dates() -> None:
    proc_type = ProcedureType.objects.create(
        name="Colecistectomia",
        short_name="Colecist",
        code="PROC-10",
    )
    patient = Patient.objects.create(name="Carlos Lima", registration_number="PRONT-200")
    surgeon = User.objects.create_user(
        username="dr.cirurgiao",
        first_name="Ana",
        last_name="Costa",
    )
    author = User.objects.create_user(
        username="dr.autor",
        first_name="Bruno",
        last_name="Alves",
    )
    start = timezone.now() - timedelta(days=45, hours=2)
    end = start + timedelta(hours=1, minutes=30)

    procedure = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=author,
        procedure_start_datetime=start,
        procedure_end_datetime=end,
        notes="Procedimento retroativo sem bloqueio de competência.",
    )

    assert isinstance(procedure.client_uuid, UUID)
    assert procedure.client_uuid.version == 4
    assert procedure.surgeon == surgeon
    assert procedure.created_by == author
    assert procedure.surgeon != procedure.created_by
    assert procedure.created_at is not None
    assert procedure.updated_at is not None

    with pytest.raises(IntegrityError):
        Procedure.objects.create(
            client_uuid=procedure.client_uuid,
            procedure_type=proc_type,
            patient=patient,
            surgeon=surgeon,
            created_by=author,
            procedure_start_datetime=start,
            procedure_end_datetime=end,
        )


@pytest.mark.django_db
def test_procedure_resolved_auxiliary_name_supports_user_and_free_text() -> None:
    proc_type = ProcedureType.objects.create(
        name="Apendicectomia",
        short_name="Apendic",
        code="PROC-11",
    )
    patient = Patient.objects.create(name="Lucas Melo", registration_number="PRONT-201")
    surgeon = User.objects.create_user(username="dr.exec")
    aux_user = User.objects.create_user(
        username="dr.aux",
        first_name="Clara",
        last_name="Dias",
    )
    start = timezone.now() - timedelta(hours=3)
    end = start + timedelta(hours=1)

    with_user = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        auxiliary_user=aux_user,
        auxiliary_name="Texto Ignorado",
        created_by=surgeon,
        procedure_start_datetime=start,
        procedure_end_datetime=end,
    )
    assert with_user.resolved_auxiliary_name == "Clara Dias"

    with_free_text = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        auxiliary_name="Dra. Helena Externa",
        created_by=surgeon,
        procedure_start_datetime=start,
        procedure_end_datetime=end,
    )
    assert with_free_text.resolved_auxiliary_name == "Dra. Helena Externa"

    without_aux = Procedure.objects.create(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=surgeon,
        procedure_start_datetime=start,
        procedure_end_datetime=end,
    )
    assert without_aux.resolved_auxiliary_name == ""


@pytest.mark.django_db
@pytest.mark.parametrize("delta_minutes", [0, -15])
def test_procedure_rejects_end_not_after_start_in_clean_and_db(delta_minutes: int) -> None:
    proc_type = ProcedureType.objects.create(
        name="Hernioplastia",
        short_name="Hernia",
        code="PROC-12",
    )
    patient = Patient.objects.create(name="Pedro Reis", registration_number="PRONT-202")
    surgeon = User.objects.create_user(username="dr.hernia")
    start = timezone.now()
    end = start + timedelta(minutes=delta_minutes)

    invalid = Procedure(
        procedure_type=proc_type,
        patient=patient,
        surgeon=surgeon,
        created_by=surgeon,
        procedure_start_datetime=start,
        procedure_end_datetime=end,
    )
    with pytest.raises(ValidationError) as exc_info:
        invalid.full_clean()
    assert "procedure_end_datetime" in exc_info.value.message_dict

    with pytest.raises(IntegrityError):
        Procedure.objects.create(
            procedure_type=proc_type,
            patient=patient,
            surgeon=surgeon,
            created_by=surgeon,
            procedure_start_datetime=start,
            procedure_end_datetime=end,
        )


def test_procedure_indexes_and_no_monetary_or_competence_fields() -> None:
    index_fields = {tuple(index.fields) for index in Procedure._meta.indexes}
    assert ("surgeon", "procedure_start_datetime") in index_fields
    assert ("created_by", "procedure_start_datetime") in index_fields

    forbidden = {
        "reimbursement_value",
        "value",
        "price",
        "amount",
        "cost",
        "fee",
        "valor",
        "competence_closed",
        "closed_at",
        "is_closed",
        "billing_period",
    }
    for model in (Patient, Procedure):
        field_names = {field.name for field in model._meta.get_fields()}
        assert field_names.isdisjoint(forbidden)
