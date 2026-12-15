import pytest
from django.contrib import admin
from django.test import Client, RequestFactory
from django.urls import reverse

from apps.accounts.admin import (
    HELP_TEXT_SENHA_FORA_DO_APLICATIVO,
    ReadOnlyPasswordHashSemBotaoWidget,
    UserAdmin,
    UserChangeFormSemTrocaDeSenha,
)
from apps.accounts.models import User


def test_user_admin_is_registered_on_custom_site() -> None:
    assert User in admin.site._registry
    user_admin = admin.site._registry[User]
    assert isinstance(user_admin, UserAdmin)
    assert "is_team_lead" in user_admin.list_display
    assert "is_team_lead" in user_admin.list_filter


@pytest.mark.django_db
def test_user_change_form_hides_password_button_and_keeps_external_help_text() -> None:
    ad_user = User.objects.create_user(
        username="medico.ad",
        ad_upn="medico.ad@hospital.local",
    )
    local_admin = User.objects.create_superuser(
        username="admin.local",
        password="local-password",
    )

    for account in (ad_user, local_admin):
        form = UserChangeFormSemTrocaDeSenha(instance=account)
        password_field = form.fields["password"]
        assert isinstance(password_field.widget, ReadOnlyPasswordHashSemBotaoWidget)
        assert password_field.help_text == HELP_TEXT_SENHA_FORA_DO_APLICATIVO
        rendered = form.as_p()
        assert "../password/" not in rendered
        assert HELP_TEXT_SENHA_FORA_DO_APLICATIVO in rendered


@pytest.mark.django_db
def test_user_admin_save_model_sets_unusable_password_when_ad_upn_present(
    rf: RequestFactory,
) -> None:
    user_admin = UserAdmin(User, admin.site)
    request = rf.post("/admin/accounts/user/")

    ad_user = User(username="dra.ana", ad_upn="dra.ana@hospital.local")
    ad_user.set_password("should-be-wiped")
    form = UserChangeFormSemTrocaDeSenha(instance=ad_user)
    user_admin.save_model(request, ad_user, form, change=False)

    ad_user.refresh_from_db()
    assert ad_user.has_usable_password() is False

    local_admin = User(username="admin.sem.upn", is_superuser=True, is_staff=True)
    local_admin.set_password("kept-local-secret")
    local_form = UserChangeFormSemTrocaDeSenha(instance=local_admin)
    user_admin.save_model(request, local_admin, local_form, change=False)

    local_admin.refresh_from_db()
    assert local_admin.has_usable_password() is True
    assert local_admin.check_password("kept-local-secret") is True


@pytest.mark.django_db
def test_user_admin_change_page_exposes_fields_and_removes_password_route(
    client: Client,
) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    target = User.objects.create_user(
        username="dr.carlos",
        ad_upn="dr.carlos@hospital.local",
        professional_registration_number="CRM-BA 12345",
        department="Cirurgia Geral",
    )
    target.set_password("temporary-password")
    target.save()

    client.force_login(superuser)
    change_url = reverse("admin:accounts_user_change", args=[target.pk])
    response = client.get(change_url)

    assert response.status_code == 200
    html = response.content.decode("utf-8")
    assert "ad_upn" in html
    assert "account_status" in html
    assert "is_team_lead" in html
    assert "professional_registration_number" in html
    assert "department" in html
    assert "../password/" not in html
    assert HELP_TEXT_SENHA_FORA_DO_APLICATIVO in html

    post_data = {
        "username": target.username,
        "first_name": "Carlos",
        "last_name": "Souza",
        "email": "",
        "is_active": "on",
        "date_joined_0": target.date_joined.strftime("%Y-%m-%d"),
        "date_joined_1": target.date_joined.strftime("%H:%M:%S"),
        "ad_upn": "dr.carlos@hospital.local",
        "account_status": User.AccountStatus.BLOCKED,
        "is_team_lead": "on",
        "professional_registration_number": "CRM-BA 99999",
        "department": "Ortopedia",
    }
    save_resp = client.post(change_url, post_data)
    assert save_resp.status_code == 302

    target.refresh_from_db()
    assert target.has_usable_password() is False
    assert target.account_status == User.AccountStatus.BLOCKED
    assert target.is_team_lead is True
    assert target.is_staff is False
    assert target.professional_registration_number == "CRM-BA 99999"
    assert target.department == "Ortopedia"

    # Rota por usuário removida: compatibilidade <path:object_id>/ redireciona
    # até o índice do admin sem exibir formulário de senha.
    pw_resp = client.get(f"/admin/accounts/user/{target.pk}/password/", follow=True)
    assert pw_resp.status_code == 200
    assert pw_resp.redirect_chain[-1][0] == reverse("admin:index")
    assert "password1" not in pw_resp.content.decode("utf-8")


@pytest.mark.django_db
def test_user_admin_add_page_creates_ad_user_without_usable_password(client: Client) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    client.force_login(superuser)

    add_url = reverse("admin:accounts_user_add")
    get_resp = client.get(add_url)
    assert get_resp.status_code == 200
    get_html = get_resp.content.decode("utf-8")
    assert "ad_upn" in get_html
    assert "is_team_lead" in get_html
    assert "professional_registration_number" in get_html
    assert "department" in get_html

    post_resp = client.post(
        add_url,
        {
            "username": "Dra.Beatriz",
            "ad_upn": "dra.beatriz@hospital.local",
            "usable_password": "true",
            "password1": "ignored-secret-123!",
            "password2": "ignored-secret-123!",
            "account_status": User.AccountStatus.ACTIVE,
            "is_team_lead": "on",
            "professional_registration_number": "CRM-BA 54321",
            "department": "Anestesiologia",
        },
    )
    assert post_resp.status_code == 302

    created = User.objects.get(username="dra.beatriz")
    assert created.ad_upn == "dra.beatriz@hospital.local"
    assert created.has_usable_password() is False
    assert created.is_team_lead is True
    assert created.is_staff is False
    assert created.professional_registration_number == "CRM-BA 54321"
    assert created.department == "Anestesiologia"
