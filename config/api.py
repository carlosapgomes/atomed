"""Configuração central da API Django Ninja."""

from ninja import NinjaAPI

from apps.accounts.api import router as accounts_router
from apps.procedures.api import router as procedures_router

# No django-ninja 1.8+, CSRF em rotas autenticadas por sessão é aplicado via SessionAuth(csrf=True).
api = NinjaAPI(title="AtoMed API", urls_namespace="api")
api.add_router("/auth", accounts_router)
api.add_router("", procedures_router)
