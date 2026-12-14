from pathlib import Path

import pytest
from django.conf import settings
from django.db import IntegrityError

from apps.procedures.models import ProcedureType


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
