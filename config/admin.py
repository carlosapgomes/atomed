"""Painel administrativo customizado do AtoMed com identidade e anti-lockout."""

from typing import Any, cast

from django.contrib import admin
from django.contrib.admin.apps import AdminConfig
from django.contrib.auth import REDIRECT_FIELD_NAME
from django.contrib.auth.decorators import login_not_required
from django.http import HttpRequest, HttpResponse
from django.urls import URLPattern, URLResolver
from django.utils.decorators import method_decorator
from django.utils.translation import gettext_lazy as _
from django.views.decorators.cache import never_cache


class AtoMedAdminSite(admin.AdminSite):
    """Admin site institucional com tema próprio, anti-lockout e sem troca de senha."""

    site_header = "AtoMed — Administração"
    site_title = "AtoMed Admin"
    index_title = "Gestão do Sistema"

    def get_urls(self) -> list[URLPattern | URLResolver]:
        """Remove na origem as rotas de autoatendimento de troca de senha."""
        return [
            pattern
            for pattern in super().get_urls()
            if getattr(pattern, "name", None) not in {"password_change", "password_change_done"}
        ]

    @method_decorator(never_cache)
    @login_not_required
    def login(
        self, request: HttpRequest, extra_context: dict[str, Any] | None = None
    ) -> HttpResponse:
        """Aplica pre-check e contagem anti-lockout antes de autenticar no /admin."""
        from apps.accounts.ratelimit import (
            clear_login_failures,
            is_login_locked,
            register_failed_login,
        )

        if request.method == "POST":
            username = request.POST.get("username", "")
            if is_login_locked(request, username):
                return self._locked_login_response(request, extra_context)

        response = super().login(request, extra_context=extra_context)

        if request.method == "POST":
            username = request.POST.get("username", "")
            password = request.POST.get("password", "")
            if response.status_code == 302:
                clear_login_failures(request, username)
            elif password and not getattr(request, "kerberos_unavailable", False):
                register_failed_login(request, username)
        return response

    def _locked_login_response(
        self, request: HttpRequest, extra_context: dict[str, Any] | None
    ) -> HttpResponse:
        """Re-renderiza o login com erro genérico sem acionar backends ou revelar bloqueio."""
        from django.contrib.admin.forms import AdminAuthenticationForm
        from django.contrib.auth.views import LoginView
        from django.core.exceptions import ValidationError
        from django.urls import reverse

        class LockedLoginForm(AdminAuthenticationForm):
            def clean(self) -> dict[str, Any]:
                raise ValidationError(
                    self.error_messages["invalid_login"],
                    code="invalid_login",
                    params={"username": self.username_field.verbose_name},
                )

        context = {
            **self.each_context(request),
            "title": _("Log in"),
            "subtitle": None,
            "app_path": request.get_full_path(),
            "username": request.POST.get("username", ""),
        }
        if REDIRECT_FIELD_NAME not in request.GET and REDIRECT_FIELD_NAME not in request.POST:
            context[REDIRECT_FIELD_NAME] = reverse("admin:index", current_app=self.name)
        context.update(extra_context or {})

        defaults = {
            "extra_context": context,
            "authentication_form": LockedLoginForm,
            "template_name": self.login_template or "admin/login.html",
        }
        request.current_app = self.name
        return cast(HttpResponse, LoginView.as_view(**defaults)(request))


class AtoMedAdminConfig(AdminConfig):
    """AppConfig que vincula ``admin.site`` ao ``AtoMedAdminSite``."""

    default_site = "config.admin.AtoMedAdminSite"
