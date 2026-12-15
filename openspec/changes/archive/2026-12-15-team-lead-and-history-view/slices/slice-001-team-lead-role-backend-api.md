# Slice 001: Perfil Chefe da Equipe (is_team_lead) no Modelo, Admin e APIs

## Identity
- **Slice:** 001 — Perfil Chefe da Equipe (`is_team_lead`) no Modelo, Admin e APIs
- **Change:** `team-lead-and-history-view`
- **Task:** `../tasks.md` -> S1

## Objective
Adicionar o campo `is_team_lead` ao modelo `User`, expô-lo no `UserAdmin` e em `UserMeOut`, e liberar listagem, filtro por `surgeon_id`, edição/exclusão da equipe e exportação gerencial `.xlsx` (`scope=all`) para chefes de equipe sem conceder acesso ao `/admin/`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/team-lead-and-history-view/design.md` — seções D1 e D2
- `openspec/changes/team-lead-and-history-view/specs/procedures-sync-api/spec.md`
- `openspec/changes/team-lead-and-history-view/specs/xlsx-reports/spec.md`
- `apps/accounts/models.py`, `apps/accounts/admin.py`, `apps/accounts/schemas.py`, `apps/procedures/services.py`, `apps/procedures/api.py`

## Requirements
- **R1** `apps/accounts/models.py` adiciona `is_team_lead = models.BooleanField("Chefe da equipe", default=False)` e property `has_team_management_access -> bool` (`bool(self.is_staff or self.is_team_lead)`), com migration `0002_user_is_team_lead.py` gerada sem drift.
- **R2** `UserAdmin` (`apps/accounts/admin.py`) expõe `is_team_lead` em `list_display`, `list_filter`, `fieldsets` e `add_fieldsets`; `UserMeOut` (`apps/accounts/schemas.py`) inclui `is_team_lead: bool`.
- **R3** `apps/procedures/services.py` e `apps/procedures/api.py` usam `user.has_team_management_access` em `list_procedures_for_user` (que também aceita `surgeon_id: int | None = None`), `_get_procedure_for_authorized_user` (edição/exclusão) e `GET /api/reports/procedures.xlsx` (`scope=all`), mantendo `403` para médicos comuns (`is_staff=False, is_team_lead=False`).
- **R4** Usuários com `is_team_lead=True` e `is_staff=False` continuam bloqueados no `/admin/` (`AtoMedAdminSite`), preservando o princípio do menor privilégio.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv run python manage.py makemigrations --check --dry-run && uv run pytest apps/accounts/tests/test_models.py` | Teste de `has_team_management_access` para combinações de `is_staff` e `is_team_lead` |
| R2 | `uv run pytest apps/accounts/tests/test_admin.py apps/accounts/tests/test_api_auth.py` | Verificação de `is_team_lead` no form do `UserAdmin` e no JSON de `/api/auth/me` |
| R3 | `uv run pytest apps/procedures/tests/test_api_procedures.py apps/procedures/tests/test_api_reports.py apps/procedures/tests/test_services.py` | Testes de `is_team_lead` listando/filtrando por `surgeon_id`, editando/excluindo procedimento de outro médico e baixando `scope=all`, vs `403` para usuário comum |
| R4 | `uv run pytest config/tests/test_admin_site.py` | Teste tentando acessar `/admin/` com `is_team_lead=True, is_staff=False` e confirmando recusa |

## Expected blast radius
```yaml
expected_files:
  - apps/accounts/models.py
  - apps/accounts/migrations/0002_user_is_team_lead.py
  - apps/accounts/admin.py
  - apps/accounts/schemas.py
  - apps/procedures/services.py
  - apps/procedures/api.py
  - apps/accounts/tests/test_models.py
  - apps/accounts/tests/test_admin.py
  - apps/accounts/tests/test_api_auth.py
  - apps/procedures/tests/test_services.py
  - apps/procedures/tests/test_api_procedures.py
  - apps/procedures/tests/test_api_reports.py
  - config/tests/test_admin_site.py
out_of_scope:
  - frontend/*
  - apps/procedures/reports.py
  - Dockerfile
```
Preserved behavior: comportamento de `is_staff=True` e médico comum (`is_staff=False, is_team_lead=False`), autenticação Kerberos/local e formato `.xlsx` permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest apps/procedures/tests/test_api_procedures.py apps/procedures/tests/test_api_reports.py`
- **Expected failure:** `TypeError` / `AttributeError` ao passar `is_team_lead=True` em `User` ou `surgeon_id` em `GET /api/procedures`.

## Implementation constraints
- Não conceder `is_staff=True` automaticamente quando `is_team_lead=True`.
- Manter tipagem estrita (`mypy --strict`) em todos os arquivos alterados.

## Validation
- **Focused:** `uv run pytest apps/accounts/tests/ apps/procedures/tests/ config/tests/test_admin_site.py`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend completo).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `User.is_team_lead` e `has_team_management_access` criados, migration gerada e `makemigrations --check --dry-run` verde.
- [ ] R2: `UserAdmin` e `UserMeOut` expõem `is_team_lead`.
- [ ] R3: testes provam `is_team_lead` listando, filtrando por `surgeon_id`, editando/excluindo procedimentos de outros médicos e baixando `scope=all` `.xlsx`, mantendo `403` para médico comum.
- [ ] R4: teste prova que `is_team_lead=True, is_staff=False` não acessa `/admin/`.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
