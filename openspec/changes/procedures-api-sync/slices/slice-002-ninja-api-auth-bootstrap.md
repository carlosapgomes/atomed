# Slice 002: API Django Ninja — Sessão, Anti-lockout, Bootstrap LGPD e Busca de Pacientes

## Identity
- **Slice:** 002 — API Django Ninja: Sessão, Anti-lockout, Bootstrap LGPD e Busca de Pacientes
- **Change:** `procedures-api-sync`
- **Task:** `../tasks.md` -> S2

## Objective
Montar a API JSON tipada (`NinjaAPI` em `/api/`) com autenticação por sessão Django + CSRF, anti-lockout, distinção `401`/`503` na indisponibilidade do Kerberos, sessão longa renovável e endpoints `/api/bootstrap` (restrito por LGPD) e `/api/patients/search`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/procedures-api-sync/design.md` — seções D2, D3 e D4
- `openspec/changes/procedures-api-sync/specs/pwa-auth-api/spec.md`
- `config/urls.py`, `config/settings/base.py`, `apps/accounts/backends.py`, `apps/accounts/ratelimit.py`

## Requirements
- **R1** `config/api.py` monta `NinjaAPI(title="AtoMed API", urls_namespace="api", csrf=True)` em `config/urls.py` sob `/api/`, e `config/settings/base.py` configura `SESSION_COOKIE_AGE` (default `2592000` = 30 dias) e `SESSION_SAVE_EVERY_REQUEST = True`.
- **R2** `apps/accounts/api.py` expõe `GET /api/auth/csrf` (`auth=None`), `POST /api/auth/login` (`auth=None`), `POST /api/auth/logout` (`auth=SessionAuth()`) e `GET /api/auth/me` (`auth=SessionAuth()`).
- **R3** `POST /api/auth/login` aplica `is_login_locked` antes de autenticar, retorna `200` com `UserMeOut` (`id`, `username`, `display_name`, `professional_registration_number`, `department`, `is_staff`) e limpa falhas no sucesso, retorna `503` quando `request.kerberos_unavailable` for `True` (sem contar falha no anti-lockout), e retorna `401` genérico registrando falha nos demais casos.
- **R4** `GET /api/bootstrap` (`auth=SessionAuth()`) retorna `user`, `procedure_types` ativos, `doctors` ativos (excluindo superusuário local puro sem `ad_upn` e sem CRM) e `recent_patients` restritos aos pacientes de procedimentos onde `surgeon=request.user` ou `created_by=request.user` (máximo 100 mais recentes, LGPD).
- **R5** `GET /api/patients/search?q=` (`auth=SessionAuth()`) retorna até 10 pacientes filtrados por `name` ou `registration_number` (`[]` quando `q` vazio) e recusa requisições não autenticadas com `401`.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv run pytest apps/accounts/tests/test_api_auth.py` | Verificação de `SESSION_COOKIE_AGE` e `SESSION_SAVE_EVERY_REQUEST` |
| R2 | `uv run pytest apps/accounts/tests/test_api_auth.py` | Testes cobrindo CSRF cookie, login, logout e `/api/auth/me` autenticado/anônimo |
| R3 | `uv run pytest apps/accounts/tests/test_api_auth.py` | Testes cobrindo `401` em senha inválida/lockout e `503` quando `KerberosBackend` marca indisponibilidade |
| R4 | `uv run pytest apps/procedures/tests/test_api_bootstrap.py` | Teste provando isolamento LGPD (paciente de outro médico não aparece em `recent_patients`) e limite 100 |
| R5 | `uv run pytest apps/procedures/tests/test_api_bootstrap.py` | Teste validando busca por nome/prontuário, limite de 10 itens e `401` sem sessão |

## Expected blast radius
```yaml
expected_files:
  - config/settings/base.py
  - config/urls.py
  - config/api.py
  - apps/accounts/api.py
  - apps/accounts/schemas.py
  - apps/procedures/api.py
  - apps/procedures/schemas.py
  - apps/accounts/tests/test_api_auth.py
  - apps/procedures/tests/test_api_bootstrap.py
out_of_scope:
  - apps/accounts/kerberos.py
  - apps/accounts/backends.py
  - apps/procedures/models.py
  - frontend/*
```
Preserved behavior: `/admin/` (`AtoMedAdminSite`), `/healthz` e fluxos existentes em `apps/accounts/` e `apps/procedures/` permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest apps/accounts/tests/test_api_auth.py apps/procedures/tests/test_api_bootstrap.py`
- **Expected failure:** rotas `/api/auth/*`, `/api/bootstrap` e `/api/patients/search` retornam `404` antes de montar `config/api.py`.

## Implementation constraints
- Reutilizar `is_login_locked`, `register_failed_login` e `clear_login_failures` de `apps/accounts/ratelimit.py` (sem duplicar lógica de rate-limit).
- Nunca expor a lista completa de pacientes em `/api/bootstrap`.

## Validation
- **Focused:** `uv run pytest apps/accounts/tests/test_api_auth.py apps/procedures/tests/test_api_bootstrap.py`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `config/api.py` montado em `/api/` com `csrf=True`, `SESSION_COOKIE_AGE` (default 30 dias) e `SESSION_SAVE_EVERY_REQUEST = True`.
- [ ] R2: `/api/auth/{csrf,login,logout,me}` testados com sessão e CSRF.
- [ ] R3: `test_api_auth.py` prova `200`, `401` (com anti-lockout) e `503` (indisponibilidade Kerberos sem incrementar anti-lockout).
- [ ] R4: `test_api_bootstrap.py` prova que `recent_patients` contém apenas pacientes do próprio médico (`<= 100`) e `procedure_types` apenas ativos.
- [ ] R5: `test_api_bootstrap.py` prova busca limitada a 10 pacientes e recusa `401` sem autenticação.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
