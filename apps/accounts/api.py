"""Endpoints de autenticação por sessão, CSRF e proteção anti-lockout."""

from django.contrib.auth import authenticate, login, logout
from django.http import HttpRequest
from django.middleware.csrf import get_token
from ninja import Router, Status
from ninja.errors import HttpError
from ninja.security import SessionAuth
from ninja.utils import check_csrf

from apps.accounts.models import User
from apps.accounts.ratelimit import (
    clear_login_failures,
    is_login_locked,
    register_failed_login,
)
from apps.accounts.schemas import ErrorOut, LoginIn, OkOut, UserMeOut

router = Router(tags=["auth"])
session_auth = SessionAuth()


@router.get("/csrf", auth=None, response=OkOut)
def csrf_cookie(request: HttpRequest) -> OkOut:
    """Garante emissão do cookie csrftoken para o cliente."""
    get_token(request)
    return OkOut(ok=True)


@router.post(
    "/login",
    auth=None,
    response={200: UserMeOut, 401: ErrorOut, 503: ErrorOut},
)
def login_view(request: HttpRequest, payload: LoginIn) -> Status[UserMeOut | ErrorOut]:
    """Autentica via Kerberos/local com proteção CSRF e anti-lockout."""
    if check_csrf(request) is not None:
        raise HttpError(403, "CSRF check Failed")

    if is_login_locked(request, payload.username):
        return Status(401, ErrorOut(detail="Credenciais inválidas."))

    user = authenticate(request, username=payload.username, password=payload.password)
    if isinstance(user, User):
        login(request, user)
        clear_login_failures(request, payload.username)
        return Status(200, UserMeOut.model_validate(user))

    if getattr(request, "kerberos_unavailable", False):
        return Status(503, ErrorOut(detail="Serviço de autenticação temporariamente indisponível."))

    register_failed_login(request, payload.username)
    return Status(401, ErrorOut(detail="Credenciais inválidas."))


@router.post("/logout", auth=session_auth, response=OkOut)
def logout_view(request: HttpRequest) -> OkOut:
    """Encerra a sessão autenticada."""
    logout(request)
    return OkOut(ok=True)


@router.get("/me", auth=session_auth, response=UserMeOut)
def me_view(request: HttpRequest) -> UserMeOut:
    """Retorna os dados do usuário autenticado."""
    if not isinstance(request.user, User):
        raise HttpError(401, "Unauthorized")
    return UserMeOut.model_validate(request.user)
