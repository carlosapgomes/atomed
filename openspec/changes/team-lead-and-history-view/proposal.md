# Proposal

## Why

O chefe da equipe precisa visualizar, ajustar/excluir procedimentos de toda a equipe e baixar a planilha consolidada `.xlsx` diretamente no PWA usando seu login do Active Directory, sem ter acesso ao Django Admin (`/admin/`), evitando edições manuais na planilha que criam desencontro com o banco. Ao mesmo tempo, separar a tela do PWA em duas visões (`Lançar` e `Histórico`) evita que a página inicial cresça indefinidamente quando houver dezenas de procedimentos registrados.

## What Changes

- Adição do atributo booleano `is_team_lead` (*"Chefe da equipe"*, padrão `False`) no modelo `User`, gerenciável no `UserAdmin` e exposto na API (`/api/auth/me`, `/api/bootstrap`).
- Ampliação das permissões de listagem, edição retroativa, exclusão (`/api/procedures`) e exportação gerencial (`GET /api/reports/procedures.xlsx?scope=all`) para usuários com `is_team_lead=True`, mantendo o `/admin/` restrito exclusivamente a `is_staff=True`.
- Adição do parâmetro opcional `surgeon_id` em `GET /api/procedures` para filtragem por cirurgião.
- Reorganização do PWA em duas abas para todos os usuários:
  - **Lançar:** formulário rápido + lista compacta *"Hoje e pendências"* (todos os itens do Outbox + procedimentos do dia atual em `America/Bahia`).
  - **Histórico:** lista dedicada com filtro por mês/período (padrão: mês atual), busca rápida, paginação incremental (blocos de 20 itens) e filtro por cirurgião visível para chefe da equipe e admin.
- **Fora de escopo:** acesso ao `/admin/` para `is_team_lead`, alteração de layout das planilhas `.xlsx`, ou deploy em produção.

## Capabilities

### New Capabilities

<!-- Nenhuma nova capability; modifica 3 capabilities existentes. -->

### Modified Capabilities

- `procedures-sync-api`: amplia listagem, edição retroativa e exclusão da equipe toda para `is_team_lead` (além de `is_staff`) e adiciona filtro opcional `surgeon_id` em `GET /api/procedures`.
- `xlsx-reports`: libera `GET /api/reports/procedures.xlsx?scope=all` e a opção gerencial no PWA para `is_team_lead` (além de `is_staff`), mantendo `/admin/` restrito a `is_staff`.
- `procedures-pwa-ui`: reorganiza o PWA nas abas `Lançar` (Outbox + procedimentos de hoje) e `Histórico` (filtro de mês/período, busca, paginação de 20 itens e filtro por cirurgião para `is_team_lead`/`is_staff`).

## Impact

- **Backend:** `apps/accounts/models.py`, `apps/accounts/migrations/0002_user_is_team_lead.py`, `apps/accounts/admin.py`, `apps/accounts/schemas.py`, `apps/procedures/services.py`, `apps/procedures/api.py`, testes `pytest`.
- **Frontend:** `frontend/src/types/api.ts`, `frontend/src/api/client.ts`, `frontend/src/App.tsx`, `frontend/src/components/ProcedureList.tsx`, `frontend/src/components/ReportExportModal.tsx`, testes `Vitest`.
