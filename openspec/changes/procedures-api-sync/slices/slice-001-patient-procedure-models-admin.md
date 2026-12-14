# Slice 001: Modelos Patient e Procedure + Registro no AtoMedAdminSite

## Identity
- **Slice:** 001 — Modelos `Patient` e `Procedure` + Registro no `AtoMedAdminSite`
- **Change:** `procedures-api-sync`
- **Task:** `../tasks.md` -> S1

## Objective
Implementar os modelos de domínio `Patient` e `Procedure` em `apps/procedures/` (com `client_uuid`, `surgeon`, `created_by`, auxiliar híbrido e restrição `end > start`, sem valores monetários nem fechamento de competência) e registrá-los no `AtoMedAdminSite`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/procedures-api-sync/design.md` — seção D1
- `openspec/changes/procedures-api-sync/specs/procedures-domain/spec.md`
- `apps/procedures/models.py` e `apps/procedures/admin.py`

## Requirements
- **R1** `Patient` possui `name` (`CharField(max_length=150)`), `registration_number` (`CharField(max_length=50, unique=True)`) normalizado (`strip()`) em `clean()`/`save()`, `created_at` e `updated_at`.
- **R2** `Procedure` possui `client_uuid` (`UUIDField(unique=True, default=uuid.uuid4, editable=False)`), `procedure_type` (`PROTECT`), `patient` (`PROTECT`), `surgeon` (`PROTECT`), `auxiliary_user` (`SET_NULL`, `null=True, blank=True`), `auxiliary_name` (`CharField(max_length=150, blank=True)`), `procedure_start_datetime`, `procedure_end_datetime` (`DateTimeField`), `notes` (`TextField(blank=True)`), `created_by` (`PROTECT`), `created_at`, `updated_at`, e property `resolved_auxiliary_name`.
- **R3** `Procedure` impõe `procedure_end_datetime > procedure_start_datetime` via `clean()` e `CheckConstraint` no banco, e índices compostos em `(surgeon, procedure_start_datetime)` e `(created_by, procedure_start_datetime)`.
- **R4** `Patient` e `Procedure` são mantidos **sem** campos monetários (`reimbursement_value`) e **sem** travas de fechamento mensal de competência, e ambos são registrados no `AtoMedAdminSite` com `search_fields`, `list_display` e `list_filter` adequados.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv run pytest apps/procedures/tests/test_models.py` | Teste validando normalização de `registration_number` e unicidade |
| R2 | `uv run pytest apps/procedures/tests/test_models.py` | Teste validando `client_uuid` único, `surgeon != created_by` e `resolved_auxiliary_name` |
| R3 | `uv run pytest apps/procedures/tests/test_models.py` | Teste provando erro em `full_clean()` e `IntegrityError` no banco quando `end <= start` |
| R4 | `uv run pytest apps/procedures/tests/test_admin.py` | Checagem estrutural de ausência de `reimbursement_value` + listagem/busca no `AtoMedAdminSite` |

## Expected blast radius
```yaml
expected_files:
  - apps/procedures/models.py
  - apps/procedures/admin.py
  - apps/procedures/migrations/0002_patient_procedure.py
  - apps/procedures/tests/test_models.py
  - apps/procedures/tests/test_admin.py
out_of_scope:
  - apps/accounts/*
  - config/api.py
  - config/urls.py
  - frontend/*
```
Preserved behavior: `ProcedureType` existente, `AtoMedAdminSite`, autenticação Kerberos/local e `/healthz` permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest apps/procedures/tests/test_models.py apps/procedures/tests/test_admin.py`
- **Expected failure:** `ImportError` ao importar `Patient` e `Procedure` de `apps.procedures.models`.

## Implementation constraints
- Não adicionar `reimbursement_value` nem campos de competência fechada.
- Gerar migration limpa (`makemigrations --check --dry-run` deve passar ao final).

## Validation
- **Focused:** `uv run pytest apps/procedures/tests/`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `test_models.py` prova normalização e unicidade de `Patient.registration_number`.
- [ ] R2: `test_models.py` prova `client_uuid` único, `surgeon` separado de `created_by` e `resolved_auxiliary_name` para usuário cadastrado e texto livre.
- [ ] R3: `test_models.py` prova rejeição de `end <= start` na validação do model e na constraint de banco.
- [ ] R4: `test_admin.py` prova registro de `Patient` e `Procedure` no `AtoMedAdminSite` e ausência de campos monetários/bloqueio de competência.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
