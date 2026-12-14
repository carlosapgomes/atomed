# Slice 003: Serviços e Endpoints de Procedimentos + Sync Idempotente por client_uuid

## Identity
- **Slice:** 003 — Serviços e Endpoints de Procedimentos + Sync Idempotente por `client_uuid`
- **Change:** `procedures-api-sync`
- **Task:** `../tasks.md` -> S3

## Objective
Implementar `apps/procedures/services.py` e os endpoints Django Ninja de listagem em fuso local (`America/Bahia`), edição retroativa, exclusão controlada e sincronização em lote idempotente (`POST /api/sync/procedures`) por `client_uuid`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/procedures-api-sync/design.md` — seção D5
- `openspec/changes/procedures-api-sync/specs/procedures-sync-api/spec.md`
- `apps/procedures/models.py`, `apps/procedures/api.py`, `apps/procedures/schemas.py`

## Requirements
- **R1** `apps/procedures/services.py` concentra toda a lógica de criação, sincronização em lote (`sync_procedures_batch`), listagem (`list_procedures_for_user`), atualização (`update_procedure`) e exclusão (`delete_procedure`), mantendo `apps/procedures/api.py` fino.
- **R2** `POST /api/sync/procedures` (`auth=SessionAuth()`) processa cada item em `transaction.atomic()` isolado: se `client_uuid` já existir, retorna `status="duplicate"` com `id` existente sem duplicar; se novo e válido, faz `find_or_create` de `Patient` por `registration_number` normalizado e retorna `status="synced"`; em erro de validação/domínio (ex.: `end <= start`, tipo ou cirurgião inativo), retorna `status="error"` com mensagem sem abortar os demais itens do lote.
- **R3** `GET /api/procedures` (`auth=SessionAuth()`) retorna procedimentos onde `surgeon=user` ou `created_by=user` (ou todos para `user.is_staff`), aceitando filtros opcionais `start_date` e `end_date` (`YYYY-MM-DD`) convertidos em bounds aware no fuso `America/Bahia`.
- **R4** `PUT /api/procedures/{id}` e `DELETE /api/procedures/{id}` (`auth=SessionAuth()`) permitem edição retroativa (inclusive em meses anteriores) e exclusão apenas para `created_by`, `surgeon` ou `is_staff`, retornando `403` para terceiros e `404` quando inexistente.
- **R5** Tanto no sync quanto na edição, o campo auxiliar aceita `auxiliary_user_id` (médico ativo) ou `auxiliary_name` (texto livre), e `surgeon_id` pode apontar para outro médico ativo (default = usuário autenticado).

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv run pytest apps/procedures/tests/test_services.py` | Inspeção confirmando regras em `services.py` e endpoints finos em `api.py` |
| R2 | `uv run pytest apps/procedures/tests/test_api_sync.py` | Testes cobrindo lote misto (`synced` + `duplicate` + `error`) e reenvio idempotente do mesmo `client_uuid` |
| R3 | `uv run pytest apps/procedures/tests/test_api_procedures.py` | Teste de procedimento às 22:30 `America/Bahia` (01:30 UTC do dia seguinte) filtrado pela data local |
| R4 | `uv run pytest apps/procedures/tests/test_api_procedures.py` | Testes de edição retroativa em mês anterior, exclusão permitida e `403` para terceiro sem vínculo |
| R5 | `uv run pytest apps/procedures/tests/test_api_sync.py apps/procedures/tests/test_api_procedures.py` | Testes cobrindo `surgeon != created_by`, `auxiliary_user_id` e `auxiliary_name` livre |

## Expected blast radius
```yaml
expected_files:
  - apps/procedures/services.py
  - apps/procedures/api.py
  - apps/procedures/schemas.py
  - apps/procedures/tests/test_services.py
  - apps/procedures/tests/test_api_sync.py
  - apps/procedures/tests/test_api_procedures.py
out_of_scope:
  - apps/accounts/*
  - config/admin.py
  - frontend/*
```
Preserved behavior: endpoints de `/api/auth/*`, `/api/bootstrap`, `/api/patients/search`, `/admin/` e `/healthz` permanecem funcionando sem regressão.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest apps/procedures/tests/test_services.py apps/procedures/tests/test_api_sync.py apps/procedures/tests/test_api_procedures.py`
- **Expected failure:** `apps/procedures/services.py` não existe e rotas `/api/procedures` / `/api/sync/procedures` retornam `404`.

## Implementation constraints
- Usar `zoneinfo.ZoneInfo("America/Bahia")` / `django.utils.timezone` para bounds de data local; nunca comparar `<aware>.date()` diretamente com `timezone.localdate()`.
- Capturar `IntegrityError` no `transaction.atomic()` de item paralelo com mesmo `client_uuid` e devolver `status="duplicate"`.

## Validation
- **Focused:** `uv run pytest apps/procedures/tests/`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend completo).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `apps/procedures/services.py` implementa os casos de uso e `test_services.py` passa.
- [ ] R2: `test_api_sync.py` prova idempotência por `client_uuid` (`duplicate`) e isolamento transacional por item em lote misto (`synced` + `error`).
- [ ] R3: `test_api_procedures.py` prova filtro por `start_date`/`end_date` respeitando `America/Bahia` (inclusive faixa 21:00–23:59 local).
- [ ] R4: `test_api_procedures.py` prova edição retroativa, exclusão pelo autor/cirurgião/staff e HTTP `403` para terceiros.
- [ ] R5: testes provam lançamento para outro cirurgião e ambos os modos de auxiliar (`auxiliary_user_id` e `auxiliary_name`).
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências e quality gate completo de `AGENTS.md` verde, ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
