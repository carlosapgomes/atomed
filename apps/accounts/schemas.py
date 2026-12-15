"""Schemas da API de autenticação e sessão."""

from ninja import Schema


class OkOut(Schema):
    """Resposta booleana simples."""

    ok: bool


class ErrorOut(Schema):
    """Mensagem de erro padronizada da API."""

    detail: str


class LoginIn(Schema):
    """Credenciais de login do usuário."""

    username: str
    password: str


class UserMeOut(Schema):
    """Dados básicos do usuário autenticado."""

    id: int
    username: str
    display_name: str
    professional_registration_number: str
    department: str
    is_staff: bool
    is_team_lead: bool
