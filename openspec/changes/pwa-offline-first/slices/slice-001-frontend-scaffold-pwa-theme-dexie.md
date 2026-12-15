# Slice 001: Scaffold Frontend PWA, Tema Verde-Petróleo Clínico, Dexie e Cliente API

## Identity
- **Slice:** 001 — Scaffold Frontend PWA, Tema Verde-Petróleo Clínico, Dexie e Cliente API
- **Change:** `pwa-offline-first`
- **Task:** `../tasks.md` -> S1

## Objective
Criar o projeto frontend em `frontend/` (React 19 + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` + `Dexie.js`), com manifest instalável (`AtoMed`, `AM`, `#0F766E`), tokens de tema claro/escuro, banco IndexedDB tipado e cliente HTTP compatível com CSRF da API Django Ninja.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/pwa-offline-first/design.md` — seções D1, D2, D3 e D4
- `openspec/changes/pwa-offline-first/specs/pwa-shell-offline/spec.md`
- `apps/accounts/schemas.py` e `apps/procedures/schemas.py` (para alinhamento exato dos tipos TypeScript)

## Requirements
- **R1** `frontend/package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore` (ignorando `frontend/node_modules/` e `frontend/dist/`) e configuração de ESLint/Vitest implementam os scripts `typecheck`, `lint`, `test` e `build`, com proxy `/api` -> `http://127.0.0.1:8000` em dev.
- **R2** `vite-plugin-pwa` gera manifest instalável com `name: "AtoMed"`, `short_name: "AtoMed"`, `theme_color: "#0F766E"`, `background_color: "#F8FAFC"`, ícones com sigla `AM` em `frontend/public/`, `navigateFallback: "/index.html"` e `navigateFallbackDenylist: [/^\/api\//, /^\/admin\//, /^\/healthz/]`.
- **R3** Tema Verde-Petróleo Clínico (`#0F766E` / `#115E59`, claro `#F8FAFC`/`#FFFFFF`; dark mode `#0B1317`/`#132026`/`#2DD4BF`/`#0D9488`) e `ThemeProvider`/hook permitem alternância manual entre modo claro e escuro com persistência em `localStorage` e aplicação da classe `dark` em `document.documentElement`.
- **R4** `frontend/src/db/atomedDb.ts` define `AtomedDatabase` (`Dexie`) com tabelas `procedureTypes`, `doctors`, `recentPatients`, `procedures`, `outbox` e `meta`, além de `clearAllLocalData()`, e `frontend/src/api/client.ts` expõe cliente HTTP tipado com `credentials: "include"` e envio automático de `X-CSRFToken` (chamando `/api/auth/csrf` quando necessário).

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `npm --prefix frontend run typecheck && npm --prefix frontend run lint && npm --prefix frontend run build` | Inspeção de `frontend/package.json` e `vite.config.ts` |
| R2 | `npm --prefix frontend run build` | Verificação de `frontend/dist/manifest.webmanifest` e `sw.js` gerados com `AtoMed` e `#0F766E` |
| R3 | `npm --prefix frontend test` (`tests/theme.test.tsx`) | Teste validando alternância claro/escuro e persistência em `localStorage` |
| R4 | `npm --prefix frontend test` (`tests/db.test.ts`, `tests/apiClient.test.ts`) | Testes com `fake-indexeddb` (`clearAllLocalData`) e mock de `fetch` com `X-CSRFToken` |

## Expected blast radius
```yaml
expected_files:
  - .gitignore
  - frontend/package.json
  - frontend/package-lock.json
  - frontend/tsconfig.json
  - frontend/vite.config.ts
  - frontend/eslint.config.js
  - frontend/index.html
  - frontend/public/icon-192.svg
  - frontend/public/icon-512.svg
  - frontend/src/index.css
  - frontend/src/main.tsx
  - frontend/src/App.tsx
  - frontend/src/types/api.ts
  - frontend/src/db/atomedDb.ts
  - frontend/src/api/client.ts
  - frontend/src/theme/ThemeProvider.tsx
  - frontend/tests/setup.ts
  - frontend/tests/theme.test.tsx
  - frontend/tests/db.test.ts
  - frontend/tests/apiClient.test.ts
out_of_scope:
  - apps/*
  - config/*
  - frontend/src/sync/*
  - frontend/src/components/*
```
Preserved behavior: toda a suíte backend (`uv run pytest`) e endpoints Django permanecem intactos sem regressão.

## Failing-before plan
- **Surface:** TDD (`Vitest`) + build (`Vite`)
- **Target:** `npm --prefix frontend test`
- **Expected failure:** diretório `frontend/` e `package.json` ainda não existem.

## Implementation constraints
- Manter `tsconfig.json` com `strict: true` (sem `any` implícito).
- Alinhar todos os tipos em `frontend/src/types/api.ts` exatamente aos schemas Pydantic de `apps/accounts/schemas.py` e `apps/procedures/schemas.py`.
- Nunca incluir campos de valor monetário (`reimbursement_value`).

## Validation
- **Focused:** `npm --prefix frontend test`
- **Project gates:** conforme `AGENTS.md` (seção 2 — frontend completo).
- **Runtime / UI verification:** `npm --prefix frontend run build` gera `dist/manifest.webmanifest` e `dist/sw.js` válidos.

## Acceptance criteria
- [ ] R1: `typecheck`, `lint`, `test` e `build` passam em `frontend/`.
- [ ] R2: `dist/manifest.webmanifest` contém `name: "AtoMed"`, `short_name: "AtoMed"`, `theme_color: "#0F766E"` e `dist/sw.js` é gerado pelo Workbox.
- [ ] R3: `theme.test.tsx` prova alternância claro/escuro e persistência em `localStorage`.
- [ ] R4: `db.test.ts` e `apiClient.test.ts` provam criação/limpeza no `fake-indexeddb` e envio de `X-CSRFToken` + `credentials: "include"`.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
