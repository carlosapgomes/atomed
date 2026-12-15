# Design

## Context

Atualmente, apenas usuários com `is_staff=True` conseguem listar/editar procedimentos de toda a equipe e exportar o relatório `.xlsx` gerencial (`scope=all`), o que obriga dar acesso ao `/admin/` para um chefe de equipe que usa login AD. Além disso, `frontend/src/App.tsx` renderiza `ProcedureForm` e todo o histórico de `ProcedureList` na mesma tela, tornando a navegação pesada quando há dezenas de procedimentos. Veja `proposal.md` para motivação e as delta specs para os requisitos atualizados.

## Goals / Non-Goals

**Goals:**
- Introduzir o perfil `is_team_lead` no modelo `User`, liberando gestão da equipe e exportação gerencial `.xlsx` no PWA/API sem conceder acesso ao `/admin/`.
- Separar a experiência do PWA em duas abas (`Lançar` e `Histórico`) para todos os usuários, mantendo a tela inicial focada em pendências do Outbox + procedimentos do dia atual e o histórico dedicado com filtro por mês, busca, filtro por cirurgião (chefe/admin) e paginação de 20 itens.

**Non-Goals:**
- Sistema genérico de permissões/grupos M2M (desnecessário para um único papel adicional de coordenador).
- Paginação server-side no `/api/procedures` (o volume mensal de uma equipe médica é atendido com folga em uma única resposta JSON; a paginação visual em blocos de 20 itens no PWA resolve a fluidez de tela).

## Decisions

### D1: Campo `User.is_team_lead` e menor privilégio (`apps/accounts/`)
- **Decisão:** Adicionar `is_team_lead = models.BooleanField("Chefe da equipe", default=False)` em `apps/accounts/models.py` (migration `0002_user_is_team_lead.py`), com property tipada `has_team_management_access -> bool` retornando `bool(self.is_staff or self.is_team_lead)`.
- Expor `is_team_lead` nos `fieldsets`, `add_fieldsets`, `list_display` e `list_filter` de `UserAdmin` (`apps/accounts/admin.py`).
- Adicionar `is_team_lead: bool` em `UserMeOut` (`apps/accounts/schemas.py`).
- **Segurança:** `AtoMedAdminSite` continua exigindo `is_staff=True`, portanto `is_team_lead=True` com `is_staff=False` não acessa `/admin/`.
- **Alternativa considerada:** Usar `django.contrib.auth.models.Group("team_lead")`; rejeitada por exigir data migration/seed de grupo e consultas adicionais sem ganho de domínio.

### D2: Permissões e filtro `surgeon_id` na API (`apps/procedures/`)
- **Decisão:** Em `apps/procedures/services.py`:
  - `list_procedures_for_user(user, start_date=None, end_date=None, surgeon_id=None)`: usa `user.has_team_management_access` no lugar de `user.is_staff` para liberar todos os procedimentos; quando `surgeon_id` for informado, filtra `surgeon_id=surgeon_id` (para usuário comum, continua respeitando o escopo `Q(surgeon=user) | Q(created_by=user)`).
  - `_get_procedure_for_authorized_user(user, procedure_id)`: usa `user.has_team_management_access` para autorizar edição retroativa e exclusão pelo chefe da equipe.
- Em `apps/procedures/api.py`:
  - `GET /api/procedures` aceita `surgeon_id: int | None = None`.
  - `GET /api/reports/procedures.xlsx` usa `user.has_team_management_access` ao validar `scope == "all"`.

### D3: Navegação em 2 abas (`Lançar` / `Histórico`) no PWA (`frontend/`)
- **Decisão:**
  - `frontend/src/types/api.ts`: adicionar `is_team_lead: boolean` em `UserMeOut`.
  - `frontend/src/components/ReportExportModal.tsx`: substituir `user?.is_staff` por `Boolean(user?.is_staff || user?.is_team_lead)`.
  - `frontend/src/App.tsx`: adicionar estado de navegação `activeTab: "launch" | "history"` e `returnTab: "launch" | "history"` (barra de abas acessível logo abaixo do resumo de sessão, com alvos de toque `>= 44px`).
  - `frontend/src/components/ProcedureList.tsx`:
    - Prop `mode: "today" | "history"` + `onOpenHistory?: () => void`.
    - **`mode="today"` (aba `Lançar`):** exibe **todos os itens do `outbox`** + apenas procedimentos sincronizados cuja data local em `America/Bahia` (`getBahiaDateKey`) seja igual a `getTodayBahiaDate()`, sem filtros pesados, e exibe botão *"Ver histórico completo"* chamando `onOpenHistory`.
    - **`mode="history"` (aba `Histórico`):** filtro padrão no mês atual (`YYYY-MM` em `America/Bahia`, usando `startDate`/`endDate` do mês selecionado ou intervalo customizado), busca textual (paciente, prontuário, procedimento ou cirurgião), seletor `Cirurgião` (renderizado apenas quando `user.is_staff || user.is_team_lead`), e paginação incremental em blocos de **20 itens** (`PAGE_SIZE = 20`) com botão *"Carregar mais (X restantes)"*.
    - `canModifySynced`: `Boolean(user && (user.is_staff || user.is_team_lead || proc.surgeon.id === user.id || proc.created_by.id === user.id))`.
    - Ao clicar em **Editar** na aba `Histórico`, define `editingTarget`, `returnTab = "history"` e muda para `activeTab = "launch"`; ao salvar ou cancelar edição, retorna para `returnTab`.

## Risks / Trade-offs

- **Médico com sessão antiga no IndexedDB antes da mudança (`meta.currentUser` sem `is_team_lead`):** → `Boolean(user?.is_staff || user?.is_team_lead)` trata `undefined` como `false` de forma segura até o próximo `/api/auth/me` ou `/api/bootstrap` online atualizar o perfil.
- **Chefe da equipe editando procedimento de outro médico offline:** → `ProcedureList` já bloqueia edição/exclusão de sincronizados quando `!isOnline`; apenas itens locais do Outbox são editáveis offline.
