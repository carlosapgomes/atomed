# Slice 002: UI de Exportação .xlsx no PWA e Entrega SPA/PWA pelo Django/WhiteNoise

## Identity
- **Slice:** 002 — UI de Exportação `.xlsx` no PWA e Entrega SPA/PWA pelo Django/WhiteNoise
- **Change:** `reports-xlsx-prod-packaging`
- **Task:** `../tasks.md` -> S2

## Objective
Adicionar o fluxo de exportação `.xlsx` na interface do PWA (somente online, respeitando `is_staff`) e configurar o Django + WhiteNoise para servir o build estático do PWA (`frontend/dist`) e o Service Worker sem interferir nas rotas de API, Admin ou saúde.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/reports-xlsx-prod-packaging/design.md` — seções D2 e D3
- `openspec/changes/reports-xlsx-prod-packaging/specs/xlsx-reports/spec.md`
- `openspec/changes/reports-xlsx-prod-packaging/specs/spa-whitenoise-serving/spec.md`
- `config/urls.py`, `config/settings/base.py`, `frontend/src/components/AppHeader.tsx`, `frontend/src/api/client.ts`

## Requirements
- **R1** `frontend/` ganha fluxo de exportação `.xlsx` (`ReportExportModal.tsx` acionado no `AppHeader.tsx`): seletor de mês (`YYYY-MM`, default mês atual em `America/Bahia`), escolha de escopo exibindo "Gerencial (toda a equipe)" apenas quando `user.is_staff`, bloqueio com aviso explícito quando `!isOnline` e download via `GET /api/reports/procedures.xlsx`.
- **R2** `config/settings/base.py` define `PWA_DIST_DIR` (configurável por env, default `BASE_DIR / "frontend" / "dist"`) e integra `WHITENOISE_ROOT = PWA_DIST_DIR` quando o diretório existir.
- **R3** `config/spa.py` e `config/urls.py` servem `index.html` na raiz `/` e em rotas SPA (`re_path`), além de `sw.js` com `Cache-Control: no-cache, no-store, must-revalidate`, excluindo explicitamente `/api/`, `/admin/`, `/static/` e `/healthz` (que mantêm comportamento nativo e `404` próprio em rotas inválidas de API).

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `npm --prefix frontend test` (`tests/reportExport.test.tsx`) | Testes cobrindo bloqueio offline, exibição de `scope=all` apenas para `is_staff` e chamada ao endpoint de download |
| R2 | `uv run pytest config/tests/test_spa_serving.py` | Verificação de `PWA_DIST_DIR` e `WHITENOISE_ROOT` em `config/settings/base.py` |
| R3 | `uv run pytest config/tests/test_spa_serving.py` | Testes com `PWA_DIST_DIR` temporário provando `/` (`200` + `no-cache`), `/sw.js` (`200` + `no-cache`), fallback SPA e `/api/inexistente` (`404` não-HTML) |

## Expected blast radius
```yaml
expected_files:
  - config/settings/base.py
  - config/spa.py
  - config/urls.py
  - config/tests/test_spa_serving.py
  - frontend/src/api/client.ts
  - frontend/src/components/AppHeader.tsx
  - frontend/src/components/ReportExportModal.tsx
  - frontend/src/App.tsx
  - frontend/tests/reportExport.test.tsx
out_of_scope:
  - apps/accounts/*
  - apps/procedures/reports.py
  - Dockerfile
  - docker-compose.prod.yml
```
Preserved behavior: fluxo offline-first do PWA, `/admin/`, `/api/*` e `/healthz` continuam funcionando sem regressão.

## Failing-before plan
- **Surface:** TDD (`pytest` + `Vitest`)
- **Target:** `uv run pytest config/tests/test_spa_serving.py` e `npm --prefix frontend test -- tests/reportExport.test.tsx`
- **Expected failure:** `config/spa.py` e `ReportExportModal.tsx` ainda não existem; `/` no Django retorna `404`.

## Implementation constraints
- Não exigir que `frontend/dist` exista para rodar a suíte `pytest` padrão (usar `tmp_path` + `override_settings(PWA_DIST_DIR=...)` nos testes).
- Manter o estilo visual Verde-Petróleo Clínico (`#0F766E` / dark mode) e alvos de toque `>= 44px` no modal de exportação.

## Validation
- **Focused:** `uv run pytest config/tests/test_spa_serving.py && npm --prefix frontend test -- tests/reportExport.test.tsx`
- **Project gates:** conforme `AGENTS.md` (backend e frontend completos).
- **Runtime / UI verification:** `npm --prefix frontend run build` gera `frontend/dist/` servível pelo Django.

## Acceptance criteria
- [ ] R1: `reportExport.test.tsx` prova bloqueio offline, controle `is_staff` e disparo do download `.xlsx`.
- [ ] R2: `PWA_DIST_DIR` e `WHITENOISE_ROOT` configurados sem quebrar testes quando `dist` não existe.
- [ ] R3: `test_spa_serving.py` prova `200` + `no-cache` em `/` e `/sw.js`, fallback SPA e preservação de `404` em `/api/*`, `/admin/*` e `/healthz`.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
