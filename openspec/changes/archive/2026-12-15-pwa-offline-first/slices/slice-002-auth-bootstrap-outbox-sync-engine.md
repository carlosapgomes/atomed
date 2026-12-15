# Slice 002: Autenticação Resiliente Offline, Bootstrap LGPD, Outbox e Motor de Sync

## Identity
- **Slice:** 002 — Autenticação Resiliente Offline, Bootstrap LGPD, Outbox e Motor de Sync
- **Change:** `pwa-offline-first`
- **Task:** `../tasks.md` -> S2

## Objective
Implementar o ciclo de autenticação Kerberos/local no PWA (`AuthContext` e tela de login), operação offline com sessão prévia, re-login sem perda da fila Outbox, logout com aviso de pendências e limpeza do IndexedDB, `refreshBootstrap()` e o motor de sincronização automática e manual (`syncOutbox`).

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/pwa-offline-first/design.md` — seções D3 e D4
- `openspec/changes/pwa-offline-first/specs/pwa-auth-sync/spec.md`
- `frontend/src/db/atomedDb.ts`, `frontend/src/api/client.ts` e `frontend/src/types/api.ts`

## Requirements
- **R1** Tela de login institucional (paleta `#0F766E` / dark mode, sem link de troca de senha) autentica via `POST /api/auth/login`, exibindo mensagem genérica para `401` e aviso específico de indisponibilidade do AD para `503`, salvando o usuário no `meta` do IndexedDB e disparando `refreshBootstrap()`.
- **R2** Ao abrir o app com `currentUser` salvo no IndexedDB: se `GET /api/auth/me` falhar por erro de rede (`offline`), o médico permanece autenticado localmente; se retornar `401` (sessão expirada), o app solicita re-login **preservando intactos os itens do Outbox e o cache**.
- **R3** Ao acionar logout: se houver itens no `outbox`, exibe confirmação explícita informando a quantidade de lançamentos pendentes não sincronizados; ao confirmar, chama `POST /api/auth/logout` (quando online), executa `clearAllLocalData()` limpando o IndexedDB e retorna à tela de login.
- **R4** `refreshBootstrap()` persiste `procedureTypes`, `doctors`, `recentPatients` (apenas os retornados pelo `/api/bootstrap`) e `procedures` (de `GET /api/procedures`) no IndexedDB; `enqueueProcedure()` grava item no `outbox` com `client_uuid` (UUID v4) e `status: "pending"`.
- **R5** `syncOutbox()` usa mutex em memória contra execuções concorrentes, envia itens `pending` para `POST /api/sync/procedures`, remove do `outbox` itens `synced` ou `duplicate`, mantém itens `error` visíveis com `errorMessage`, reverte para `pending` e aciona re-login em `401`, e é disparado automaticamente em eventos `window` `online`, `document` `visibilitychange` (`visible`) e por chamada manual.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `npm --prefix frontend test` (`tests/auth.test.tsx`) | Testes cobrindo login `200`, `401` genérico e `503` AD indisponível |
| R2 | `npm --prefix frontend test` (`tests/auth.test.tsx`) | Testes provando operação offline com `currentUser` em cache e preservação do Outbox ao receber `401` |
| R3 | `npm --prefix frontend test` (`tests/auth.test.tsx`) | Teste de logout com itens no Outbox exigindo confirmação e limpando IndexedDB (`fake-indexeddb`) |
| R4 | `npm --prefix frontend test` (`tests/syncEngine.test.ts`) | Testes validando persistência de `refreshBootstrap()` e geração de `client_uuid` v4 em `enqueueProcedure()` |
| R5 | `npm --prefix frontend test` (`tests/syncEngine.test.ts`) | Testes de lote misto (`synced` + `duplicate` + `error`), `401` no sync, mutex e listeners `online`/`visibilitychange` |

## Expected blast radius
```yaml
expected_files:
  - frontend/src/auth/AuthContext.tsx
  - frontend/src/components/LoginView.tsx
  - frontend/src/components/ReloginModal.tsx
  - frontend/src/components/LogoutConfirmDialog.tsx
  - frontend/src/sync/syncEngine.ts
  - frontend/src/App.tsx
  - frontend/tests/auth.test.tsx
  - frontend/tests/syncEngine.test.ts
out_of_scope:
  - apps/*
  - config/*
  - frontend/src/components/ProcedureForm.tsx
  - frontend/src/components/ProcedureList.tsx
```
Preserved behavior: configuração PWA/manifest, `atomedDb.ts`, `ThemeProvider` e backend Django permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`Vitest` + `@testing-library/react` + `fake-indexeddb`)
- **Target:** `npm --prefix frontend test -- tests/auth.test.tsx tests/syncEngine.test.ts`
- **Expected failure:** `AuthContext`, `LoginView` e `syncEngine.ts` ainda não existem.

## Implementation constraints
- Nunca apagar `outbox` quando `/api/auth/me` ou `/api/sync/procedures` retornar `401`; apenas no logout explicitamente confirmado.
- Nunca exibir formulários ou links de troca/esqueci minha senha na tela de login.
- Usar `crypto.randomUUID()` (com fallback seguro se necessário) para `client_uuid`.

## Validation
- **Focused:** `npm --prefix frontend test -- tests/auth.test.tsx tests/syncEngine.test.ts`
- **Project gates:** conforme `AGENTS.md` (seção 2 — frontend completo).
- **Runtime / UI verification:** não aplicável (integrado na UI completa do slice 003).

## Acceptance criteria
- [ ] R1: `auth.test.tsx` prova login `200`, erro `401` e aviso específico `503`.
- [ ] R2: `auth.test.tsx` prova continuidade offline com cache e preservação do Outbox durante re-login após `401`.
- [ ] R3: `auth.test.tsx` prova aviso de pendências no logout e limpeza total do IndexedDB ao confirmar.
- [ ] R4: `syncEngine.test.ts` prova gravação de bootstrap no IndexedDB e criação de itens no Outbox com `client_uuid` v4.
- [ ] R5: `syncEngine.test.ts` prova tratamento de `synced`/`duplicate`/`error`, `401` no sync, mutex e disparo via `online` e `visibilitychange`.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
