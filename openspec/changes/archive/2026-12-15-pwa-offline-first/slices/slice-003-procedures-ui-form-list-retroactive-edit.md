# Slice 003: UI Clínica Mobile-First — Formulário Rápido, Lista Unificada e Edição Retroativa

## Identity
- **Slice:** 003 — UI Clínica Mobile-First: Formulário Rápido, Lista Unificada e Edição Retroativa
- **Change:** `pwa-offline-first`
- **Task:** `../tasks.md` -> S3

## Objective
Construir a interface clínica principal do PWA seguindo a direção estética *Clinical Precision & Calm Utility* (`design.md` D2), com barra superior de status/sync, formulário rápido de lançamento (offline/online), autocomplete de pacientes recentes + busca online, lista unificada via `useLiveQuery`, filtros de período e edição/exclusão retroativa.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/pwa-offline-first/design.md` — seções D2 e D5
- `openspec/changes/pwa-offline-first/specs/procedures-pwa-ui/spec.md`
- `/home/dev/.gemini/config/skills/frontend-design/SKILL.md`
- `frontend/src/db/atomedDb.ts`, `frontend/src/sync/syncEngine.ts`, `frontend/src/auth/AuthContext.tsx`

## Requirements
- **R1** App Shell e cabeçalho institucional (`#0F766E` / dark mode `#132026`, toggle de tema, botão de logout, pílula viva de status `Online`/`Offline` + contagem de pendências + botão manual *"Sincronizar agora"* com alvos de toque `>= 44px` e `tabular-nums` em prontuários/datas/horários).
- **R2** Utilitário `frontend/src/utils/datetime.ts` converte data/hora de formulário para ISO-8601 explícito em `America/Bahia` (`-03:00`) e formata datas/horários para exibição local consistente, validando `término > início` antes de enfileirar ou salvar.
- **R3** `ProcedureForm.tsx` permite: busca local em `procedureTypes` (por `code`, `short_name` ou `name`), entrada de paciente com autocomplete local de `recentPatients` complementado por `GET /api/patients/search` (debounce quando online), seleção de `surgeon_id` (default = usuário logado), campo **Auxiliar** híbrido (alternância entre médico cadastrado ou texto livre), observações opcionais e **zero campos monetários**, salvando offline no Outbox (`enqueueProcedure`) e disparando `syncOutbox()` quando online.
- **R4** `ProcedureList.tsx` usa `useLiveQuery` para exibir em lista unificada os itens do `outbox` (badges visuais com ícone+texto: *Pendente offline* `#B45309` ou *Erro* `#B91C1C` com mensagem) e os procedimentos sincronizados (*Sincronizado* `#15803D`), com filtro por período (`start_date`/`end_date`) e busca rápida.
- **R5** Edição retroativa e exclusão funcionam sem bloqueio de competência: itens no `outbox` (inclusive com erro) podem ser editados/excluídos localmente (voltando a `pending` ao salvar); procedimentos sincronizados podem ser editados (`PUT /api/procedures/{id}`) e excluídos (`DELETE /api/procedures/{id}`) quando online e autorizado.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Renderização de header, pílula de status/pendências, toggle de tema e botão manual de sync |
| R2 | `npm --prefix frontend test` (`tests/datetime.test.ts`) | Testes unitários validando offset `-03:00` e rejeição de `end <= start` |
| R3 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Testes de busca de `ProcedureType`, autocomplete local/online de paciente, auxiliar híbrido e criação offline no Outbox |
| R4 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Teste com `fake-indexeddb` exibindo itens pendentes/erro do Outbox junto com sincronizados e filtro de período |
| R5 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Testes de correção de item com erro no Outbox + edição/exclusão retroativa de item sincronizado via `PUT`/`DELETE` |

## Expected blast radius
```yaml
expected_files:
  - frontend/src/utils/datetime.ts
  - frontend/src/components/AppHeader.tsx
  - frontend/src/components/SyncStatusPill.tsx
  - frontend/src/components/ProcedureForm.tsx
  - frontend/src/components/ProcedureList.tsx
  - frontend/src/App.tsx
  - frontend/tests/datetime.test.ts
  - frontend/tests/procedureUi.test.tsx
out_of_scope:
  - apps/*
  - config/*
  - frontend/src/db/atomedDb.ts
```
Preserved behavior: fluxo de login/re-login/logout (`AuthContext`), motor de sync (`syncEngine.ts`) e backend Django permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`Vitest` + `@testing-library/react` + `fake-indexeddb`)
- **Target:** `npm --prefix frontend test -- tests/datetime.test.ts tests/procedureUi.test.tsx`
- **Expected failure:** `datetime.ts`, `ProcedureForm.tsx` e `ProcedureList.tsx` ainda não existem.

## Implementation constraints
- Seguir estritamente a direção estética do `design.md` D2 (*Clinical Precision & Calm Utility*, `#0F766E`, modo claro + escuro, badges sempre com ícone + texto, `tabular-nums` em números clínicos, toque `>= 44px`) e aplicar as diretrizes da skill `frontend-design` (`/home/dev/.gemini/config/skills/frontend-design/SKILL.md`).
- Nunca exibir valores monetários nem bloquear edição de datas passadas.
- Respeitar os campos exatos de `ProcedureUpdateIn` e `SyncProcedureItemIn` ao enviar à API.

## Validation
- **Focused:** `npm --prefix frontend test -- tests/datetime.test.ts tests/procedureUi.test.tsx`
- **Project gates:** conforme `AGENTS.md` (seção 2 — frontend completo: `typecheck`, `lint`, `test`, `build`).
- **Runtime / UI verification:** `npm --prefix frontend run build` concluído sem erros e sem warnings de TypeScript/ESLint.

## Acceptance criteria
- [ ] R1: Header exibe status online/offline, contador de pendências, botão de sync manual e toggle claro/escuro.
- [ ] R2: `datetime.test.ts` prova serialização com `-03:00` (`America/Bahia`) e bloqueio de `end <= start`.
- [ ] R3: `procedureUi.test.tsx` prova busca local de `ProcedureType`, autocomplete de `recentPatients` + busca online, auxiliar híbrido e gravação offline no Outbox.
- [ ] R4: `procedureUi.test.tsx` prova lista unificada (`Outbox` + sincronizados) com badges distintos e filtro de datas.
- [ ] R5: `procedureUi.test.tsx` prova edição de item com erro no Outbox e edição/exclusão retroativa online (`PUT`/`DELETE`).
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todo o quality gate frontend de `AGENTS.md` verde, ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
