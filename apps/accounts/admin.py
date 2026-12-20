"""Django admin de ``apps.accounts`` com gestão AD/local e sem troca de senha."""

from __future__ import annotations

from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.forms import (
    ReadOnlyPasswordHashField,
    ReadOnlyPasswordHashWidget,
)
from django.contrib.auth.forms import (
    UserChangeForm as BaseUserChangeForm,
)
from django.forms.models import BaseModelForm
from django.http import HttpRequest
from django.urls import URLPattern

from .models import User

HELP_TEXT_SENHA_FORA_DO_APLICATIVO = (
    "Gerida fora do aplicativo — a troca de senha é feita pessoalmente na TI do hospital."
)


class ReadOnlyPasswordHashSemBotaoWidget(ReadOnlyPasswordHashWidget):
    """Widget de hash de senha sem o botão de troca ``../password/``."""

    template_name = "accounts/widgets/read_only_password_hash.html"


class UserChangeFormSemTrocaDeSenha(BaseUserChangeForm):  # type: ignore[type-arg]
    """Formulário de edição de usuário sem link ou instrução de troca de senha."""

    password = ReadOnlyPasswordHashField(
        widget=ReadOnlyPasswordHashSemBotaoWidget(),
        help_text=HELP_TEXT_SENHA_FORA_DO_APLICATIVO,
    )

    class Meta(BaseUserChangeForm.Meta):
        model = User

    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, **kwargs)
        password = self.fields.get("password")
        if password is not None:
            # BaseUserChangeForm.__init__ sobrescreve help_text quando não há senha utilizável.
            password.help_text = HELP_TEXT_SENHA_FORA_DO_APLICATIVO


@admin.register(User)
class UserAdmin(BaseUserAdmin):  # type: ignore[type-arg]
    """Administração de usuários AD e locais sem rota de troca de senha."""

    form = UserChangeFormSemTrocaDeSenha
    list_display = (
        "username",
        "full_name",
        "ad_upn",
        "account_status",
        "professional_registration_number",
        "department",
        "is_staff",
        "is_team_lead",
    )
    list_filter = ("account_status", "is_staff", "is_team_lead", "is_superuser", "is_active")
    search_fields = (
        "username",
        "ad_upn",
        "first_name",
        "last_name",
        "professional_registration_number",
        "department",
    )
    fieldsets = (
        *(BaseUserAdmin.fieldsets or ()),
        (
            "Acesso institucional",
            {"fields": ("ad_upn", "account_status", "is_team_lead")},
        ),
        (
            "Profissional",
            {"fields": ("professional_registration_number", "department")},
        ),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": (
                    "username",
                    "ad_upn",
                    "usable_password",
                    "password1",
                    "password2",
                ),
            },
        ),
        (
            "Acesso institucional",
            {"fields": ("account_status", "is_team_lead")},
        ),
        (
            "Profissional",
            {"fields": ("professional_registration_number", "department")},
        ),
    )

    @admin.display(description="Nome completo", ordering="first_name")
    def full_name(self, obj: User) -> str:
        """Retorna o nome completo do usuário ou ``username`` como fallback."""
        return obj.display_name

    def get_urls(self) -> list[URLPattern]:
        """Remove a rota ``auth_user_password_change`` mantendo as demais."""
        return [
            pattern
            for pattern in super().get_urls()
            if getattr(pattern, "name", None) != "auth_user_password_change"
        ]

    def save_model(
        self,
        request: HttpRequest,
        obj: User,
        form: BaseModelForm[User],
        change: bool,
    ) -> None:
        """Inutiliza senha local sempre que ``ad_upn`` estiver preenchido."""
        if obj.ad_upn:
            obj.set_unusable_password()
        super().save_model(request, obj, form, change)
