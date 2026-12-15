# Slice 001: Geração de Relatórios .xlsx (openpyxl), Endpoint API e Ação no Admin

## Identity
- **Slice:** 001 — Geração de Relatórios `.xlsx` (`openpyxl`), Endpoint API e Ação no Admin
- **Change:** `reports-xlsx-prod-packaging`
- **Task:** `../tasks.md` -> S1

## Objective
Implementar a geração de planilhas `.xlsx` (`openpyxl`) no layout validado pelo faturamento (individual e gerencial, sem valores monetários), o endpoint `GET /api/reports/procedures.xlsx` com controle de acesso e a ação de exportação no `AtoMedAdminSite`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/reports-xlsx-prod-packaging/design.md` — seção D1
- `openspec/changes/reports-xlsx-prod-packaging/specs/xlsx-reports/spec.md`
- `pyproject.toml`, `apps/procedures/services.py`, `apps/procedures/api.py`, `apps/procedures/admin.py`

## Requirements
- **R1** `pyproject.toml` (`uv.lock`) adiciona `openpyxl` (e `types-openpyxl` se necessário para `mypy --strict`), mantendo `mypy .` e `ruff` verdes.
- **R2** `apps/procedures/reports.py` implementa `get_shift` (`SD` 07:00–18:59 / `SN` em `ZoneInfo("America/Bahia")`), `build_individual_workbook` (aba `Procedimentos` com as 13 colunas: `Data`, `Cirurgião`, `CRM`, `Auxiliar`, `Especialidade`, `Turno`, `Registro`, `Paciente`, `Procedimento`, `Código`, `Início`, `Término`, `Notas`) e `build_admin_workbook` (abas `Resumo` com `Cirurgião`, `Procedimentos` e linha `TOTAL`; `Detalhes`; e uma aba por cirurgião sanitizada/deduplicada até 31 caracteres), **sem** qualquer coluna monetária (`R$` / `reimbursement_value`).
- **R3** `GET /api/reports/procedures.xlsx` (`auth=SessionAuth()`) aceita `month` (`YYYY-MM`) ou `start_date`/`end_date` e `scope` (`mine` | `all`), recusando `scope=all` com `403` para não-staff, `401` para anônimos, e retornando `.xlsx` válido (`Content-Disposition: attachment`).
- **R4** `ProcedureAdmin` em `apps/procedures/admin.py` disponibiliza ação administrativa para exportar os procedimentos selecionados em `.xlsx` gerencial diretamente no `AtoMedAdminSite`.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv sync` + `uv run mypy .` + `uv run ruff check .` | Inspeção de `pyproject.toml` com `openpyxl` |
| R2 | `uv run pytest apps/procedures/tests/test_reports.py` | Leitura do workbook gerado com `openpyxl.load_workbook` validando abas, colunas, turnos `SD`/`SN` em `America/Bahia`, truncamento 31 chars e ausência de `R$` |
| R3 | `uv run pytest apps/procedures/tests/test_api_reports.py` | Testes cobrindo `401` anônimo, `403` com `scope=all` para médico comum, `200` com `month=YYYY-MM` e `scope=all` para `is_staff` |
| R4 | `uv run pytest apps/procedures/tests/test_admin.py` | Teste executando a action de exportação `.xlsx` no `ProcedureAdmin` |

## Expected blast radius
```yaml
expected_files:
  - pyproject.toml
  - uv.lock
  - apps/procedures/reports.py
  - apps/procedures/api.py
  - apps/procedures/admin.py
  - apps/procedures/tests/test_reports.py
  - apps/procedures/tests/test_api_reports.py
  - apps/procedures/tests/test_admin.py
out_of_scope:
  - frontend/*
  - config/spa.py
  - Dockerfile
  - docker-compose.prod.yml
```
Preserved behavior: endpoints de `/api/auth/*`, `/api/bootstrap`, `/api/procedures`, `/api/sync/procedures` e `AtoMedAdminSite` permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest apps/procedures/tests/test_reports.py apps/procedures/tests/test_api_reports.py`
- **Expected failure:** `openpyxl` / `apps/procedures/reports.py` ainda não existem e `GET /api/reports/procedures.xlsx` retorna `404`.

## Implementation constraints
- Nunca incluir colunas de valor monetário (`R$`, `Valor`, `reimbursement_value`).
- Usar sempre `ZoneInfo("America/Bahia")` para cálculo de turno (`SD`/`SN`) e bounds de mês (`YYYY-MM`).
- Sanitizar nomes de abas do Excel (`[]:*?/\`) e evitar colisão ao truncar em 31 caracteres.

## Validation
- **Focused:** `uv run pytest apps/procedures/tests/test_reports.py apps/procedures/tests/test_api_reports.py apps/procedures/tests/test_admin.py`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend completo).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `openpyxl` instalado via `uv` e `mypy`/`ruff` verdes.
- [ ] R2: `test_reports.py` prova estrutura exata de abas/colunas, turno `SD`/`SN` em `America/Bahia`, deduplicação de abas <= 31 chars e ausência de valores monetários.
- [ ] R3: `test_api_reports.py` prova `401`, `403` (`scope=all` não-staff) e `200` com `.xlsx` válido.
- [ ] R4: `test_admin.py` prova exportação `.xlsx` via action do `ProcedureAdmin`.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
