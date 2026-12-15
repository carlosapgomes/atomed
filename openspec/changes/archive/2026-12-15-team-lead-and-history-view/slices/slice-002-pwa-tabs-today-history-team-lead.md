# Slice 002: PWA em Duas Abas (Lançar / Histórico) e Permissões do Chefe da Equipe

## Identity
- **Slice:** 002 — PWA em Duas Abas (`Lançar` / `Histórico`) e Permissões do Chefe da Equipe
- **Change:** `team-lead-and-history-view`
- **Task:** `../tasks.md` -> S2

## Objective
Reorganizar o PWA em duas abas (`Lançar` com formulário + pendências offline + procedimentos de hoje; `Histórico` dedicado com filtro por mês, busca, paginação de 20 itens e filtro por cirurgião para chefe/admin) e liberar edição/exportação gerencial no frontend para `is_team_lead`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/team-lead-and-history-view/design.md` — seção D3
- `openspec/changes/team-lead-and-history-view/specs/procedures-pwa-ui/spec.md`
- `openspec/changes/team-lead-and-history-view/specs/xlsx-reports/spec.md`
- `frontend/src/types/api.ts`, `frontend/src/App.tsx`, `frontend/src/components/ProcedureList.tsx`, `frontend/src/components/ReportExportModal.tsx`

## Requirements
- **R1** `frontend/src/types/api.ts` adiciona `is_team_lead: boolean` em `UserMeOut`, e `ReportExportModal.tsx` exibe a opção *"Gerencial — toda a equipe"* quando `Boolean(user?.is_staff || user?.is_team_lead)`.
- **R2** `frontend/src/App.tsx` oferece navegação em duas abas (`Lançar` e `Histórico`) para todos os usuários autenticados (alvos de toque `>= 44px`, mantendo tema Verde-Petróleo Clínico claro/escuro).
- **R3** Na aba `Lançar`, `ProcedureList` (`mode="today"`) exibe **todos os itens do `outbox`** + apenas os procedimentos sincronizados cuja data local em `America/Bahia` é igual à data atual (`getTodayBahiaDate()`), com atalho *"Ver histórico completo"* para abrir a aba `Histórico`.
- **R4** Na aba `Histórico`, `ProcedureList` (`mode="history"`) inicia filtrando pelo mês atual em `America/Bahia`, permite alterar mês/período, buscar por paciente/prontuário/procedimento/cirurgião, filtrar por cirurgião (seletor exibido apenas quando `user.is_staff || user.is_team_lead`), e pagina os resultados em blocos de **20 itens** com botão *"Carregar mais"*.
- **R5** `ProcedureList` libera edição/exclusão de sincronizados quando `user.is_staff || user.is_team_lead || proc.surgeon.id === user.id || proc.created_by.id === user.id`; editar um item a partir do `Histórico` navega para `Lançar` com o formulário preenchido e retorna para `Histórico` após salvar ou cancelar.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `npm --prefix frontend test` (`tests/reportExport.test.tsx`) | Teste provando exibição de `scope=all` para `is_team_lead: true, is_staff: false` |
| R2 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Teste de alternância entre abas `Lançar` e `Histórico` |
| R3 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Teste com Outbox + procedimento de hoje + procedimento de mês anterior garantindo que `Lançar` oculta o antigo e `Histórico` o exibe |
| R4 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Testes com > 20 itens verificando paginação em blocos de 20 ("Carregar mais"), filtro por mês e seletor de cirurgião exclusivo de `is_team_lead`/`is_staff` |
| R5 | `npm --prefix frontend test` (`tests/procedureUi.test.tsx`) | Teste de `is_team_lead` editando procedimento de outro médico a partir do `Histórico` e retornando ao `Histórico` ao salvar/cancelar |

## Expected blast radius
```yaml
expected_files:
  - frontend/src/types/api.ts
  - frontend/src/components/ReportExportModal.tsx
  - frontend/src/components/ProcedureList.tsx
  - frontend/src/App.tsx
  - frontend/tests/reportExport.test.tsx
  - frontend/tests/procedureUi.test.tsx
  - frontend/tests/auth.test.tsx
out_of_scope:
  - apps/*
  - config/*
  - frontend/src/db/atomedDb.ts
```
Preserved behavior: fluxo offline-first, motor de sync (`syncEngine.ts`), tema claro/escuro e testes existentes permanecem passando.

## Failing-before plan
- **Surface:** TDD (`Vitest` + `@testing-library/react` + `fake-indexeddb`)
- **Target:** `npm --prefix frontend test -- tests/reportExport.test.tsx tests/procedureUi.test.tsx`
- **Expected failure:** abas `Lançar`/`Histórico`, paginação de 20 itens e reconhecimento de `is_team_lead` ainda não existem.

## Implementation constraints
- Garantir compatibilidade quando `user.is_team_lead` estiver `undefined` em cache antigo do IndexedDB (`Boolean(user?.is_staff || user?.is_team_lead)`).
- Manter estilo visual *Clinical Precision & Calm Utility* (`#0F766E` / dark mode, alvos `>= 44px`, `tabular-nums`).
- Atualizar mocks/fixtures em `frontend/tests/` que instanciam `UserMeOut` para incluir `is_team_lead: false` (ou `true` nos cenários de chefe).

## Validation
- **Focused:** `npm --prefix frontend test -- tests/reportExport.test.tsx tests/procedureUi.test.tsx`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend + frontend completos, incluindo `npm run build` para atualizar `frontend/dist` se aplicável).
- **Runtime / UI verification:** `npm --prefix frontend run build` passa sem erros.

## Acceptance criteria
- [ ] R1: `reportExport.test.tsx` prova opção gerencial visível para `is_team_lead: true, is_staff: false`.
- [ ] R2: `procedureUi.test.tsx` prova navegação entre abas `Lançar` e `Histórico`.
- [ ] R3: `procedureUi.test.tsx` prova que `Lançar` exibe apenas Outbox + procedimentos de hoje.
- [ ] R4: `procedureUi.test.tsx` prova filtro de mês padrão, paginação de 20 itens e seletor de cirurgião apenas para `is_team_lead`/`is_staff`.
- [ ] R5: `procedureUi.test.tsx` prova edição por `is_team_lead` e retorno à aba `Histórico` ao concluir/cancelar.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todos os quality gates de `AGENTS.md` verdes, ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
