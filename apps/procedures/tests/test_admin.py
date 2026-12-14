import pytest
from django.contrib import admin
from django.test import Client
from django.urls import reverse

from apps.accounts.models import User
from apps.procedures.admin import ProcedureTypeAdmin
from apps.procedures.models import ProcedureType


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
