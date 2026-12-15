import pytest
from django.core.exceptions import ValidationError

from apps.accounts.models import User


@pytest.mark.django_db
def test_username_accepts_and_normalizes_name_and_cpf_without_cpf_validator() -> None:
    name_user = User(username="  Maria.Silva  ", ad_upn="maria.silva@hospital.local")
    name_user.set_unusable_password()
    name_user.full_clean()
    name_user.save()

    cpf_user = User(username=" 12345678901 ", ad_upn="12345678901@hospital.local")
    cpf_user.set_unusable_password()
    cpf_user.full_clean()
    cpf_user.save()

    assert name_user.username == "maria.silva"
    assert cpf_user.username == "12345678901"

    username_validators = User._meta.get_field("username").validators
    assert all("cpf" not in type(v).__name__.lower() for v in username_validators)
    assert all(
        r"\d{11}" not in getattr(getattr(v, "regex", None), "pattern", "")
        for v in username_validators
    )


@pytest.mark.django_db
def test_create_user_normalizes_username_and_sets_defaults() -> None:
    user = User.objects.create_user(
        username="  Joao.Souza  ",
        password="irrelevant-password",
        first_name="João",
        last_name="Souza",
        professional_registration_number="CRM-BA 12345",
        department="Cirurgia Geral",
    )

    assert user.username == "joao.souza"
    assert user.account_status == User.AccountStatus.ACTIVE
    assert user.is_team_lead is False
    assert user.has_team_management_access is False
    assert user.display_name == "João Souza"
    assert user.professional_registration_number == "CRM-BA 12345"
    assert user.department == "Cirurgia Geral"


@pytest.mark.parametrize(
    ("is_staff", "is_team_lead", "expected"),
    [
        (False, False, False),
        (True, False, True),
        (False, True, True),
        (True, True, True),
    ],
)
def test_has_team_management_access_combinations(
    is_staff: bool,
    is_team_lead: bool,
    expected: bool,
) -> None:
    user = User(username="medico.perfil", is_staff=is_staff, is_team_lead=is_team_lead)
    assert user.has_team_management_access is expected


@pytest.mark.django_db
def test_display_name_falls_back_to_username() -> None:
    user = User.objects.create_user(username="ana.costa")
    assert user.display_name == "ana.costa"


def test_clean_normalizes_username_directly() -> None:
    user = User(username="  Ana.Lima  ")
    user.clean()
    assert user.username == "ana.lima"


@pytest.mark.django_db
@pytest.mark.parametrize(
    "bad_upn",
    ["sem-arroba", "@dominio.local", "usuario@", "a b@dominio.local"],
)
def test_ad_upn_rejects_invalid_format(bad_upn: str) -> None:
    user = User(username="medico.teste", ad_upn=bad_upn)
    user.set_unusable_password()
    with pytest.raises(ValidationError) as exc_info:
        user.full_clean()
    assert "ad_upn" in exc_info.value.message_dict


@pytest.mark.django_db
def test_blank_ad_upn_normalizes_to_none_allowing_multiple_local_users() -> None:
    first = User(username="admin.um", ad_upn="   ")
    first.set_unusable_password()
    first.full_clean()
    first.save()

    second = User(username="admin.dois", ad_upn="")
    second.set_unusable_password()
    second.full_clean()
    second.save()

    assert first.ad_upn is None
    assert second.ad_upn is None


@pytest.mark.django_db
def test_save_without_full_clean_normalizes_blank_ad_upn_to_none() -> None:
    first = User.objects.create(username="local1", ad_upn="")
    second = User.objects.create(username="local2", ad_upn="   ")

    assert first.ad_upn is None
    assert second.ad_upn is None
