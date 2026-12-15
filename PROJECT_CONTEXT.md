# PROJECT_CONTEXT.md

> **Snapshot vivo do estado atual do AtoMed.** Ao arquivar changes, edite este arquivo *no lugar* apenas quando arquitetura, invariantes ou estado operacional mudarem.

## 1. Objetivo e fluxo operacional

O **AtoMed** é um sistema institucional médico (PWA Offline-First + backend Django) para registro de procedimentos realizados pela equipe médica e exportação de relatórios de produção em Excel (`.xlsx`) para conferência manual do faturamento.

```text
[Médico / PWA Offline-First]
  -> Login online via AD/Kerberos (ou re-login transparente ao expirar sessão)
  -> Cache local (IndexedDB): ProcedureTypes ativos, médicos ativos, pacientes recentes do médico
  -> Lançamento / edição offline na fila Outbox (client_uuid v4)
  -> Sync idempotente ao recuperar sinal / abrir app / botão manual
[Backend Django + Django Ninja + PostgreSQL central]
  -> Persistência idempotente por client_uuid + validação de domínio
  -> Django Admin: gestão de User (ad_upn/CRM/especialidade), ProcedureType e exportação gerencial
  -> Exportação .xlsx: relatório individual (médico) e gerencial (faturamento/admin)
  -> Entrega estática do PWA via WhiteNoise (zero Node.js em produção)
```

## 2. Fontes autoritativas

| Artefato | Autoridade sobre |
| --- | --- |
| `AGENTS.md` | Stack, quality gates, invariantes de código e workflow OpenSpec |
| `docs/adr/` (`ADR-0001` a `ADR-0004`) | Decisões arquiteturais duradouras e rationale |
| `openspec/specs/` (12 specs) | Comportamento canônico vigente (`project-bootstrap`, `kerberos-auth`, `admin-catalog`, `procedures-domain`, `pwa-auth-api`, `procedures-sync-api`, `pwa-shell-offline`, `pwa-auth-sync`, `procedures-pwa-ui`, `xlsx-reports`, `spa-whitenoise-serving`, `prod-packaging-infra`) |
| `openspec/changes/` | Changes ativas e `archive/` (histórico) |
| `/projects/dev/assistdoc`, `/projects/dev/hmd`, `/projects/dev/infra-single-db` | Referências somente-leitura |

## 3. Mapa de módulos implementados

- `config/` — `settings/{base,dev,prod,test}.py` (`America/Bahia`, `pt-br`, sessão longa 30d renovável, `PWA_DIST_DIR`/`WHITENOISE_ROOT`, fail-closed em `prod.py`, proxy TLS Cloudflare/Caddy), `admin.py` (`AtoMedAdminSite` `#0F766E`, anti-lockout no `/admin`, remoção de rotas de troca de senha), `api.py` (`NinjaAPI` em `/api/`), `spa.py` (`serve_spa_index`, `serve_sw`, `add_pwa_headers` com `no-cache`), `views.py::healthz`, `urls.py`.
- `apps/accounts/` — `User` (`username` normalizado sem validador de CPF, `ad_upn`, CRM, especialidade, `account_status`, `is_team_lead` / `has_team_management_access`), `kerberos.py` (`minikerberos==0.4.9`, `KERBEROS_CLIENT_FACTORY`, retry TCP em erro 52, failover restrito a transporte), `backends.py` (`KerberosBackend`, `LocalAccountBackend`), `ratelimit.py` (anti-lockout por `username` e `IP+username`), `api.py`/`schemas.py` (`/api/auth/{csrf,login,logout,me}` com `401`/`503`), `admin.py` (`UserAdmin` sem troca de senha), comandos `ad_check` e `seed_admin`.
- `apps/procedures/` — `models.py` (`ProcedureType` sem `reimbursement_value`, `Patient` por prontuário único, `Procedure` com `client_uuid`, `surgeon`, `created_by`, auxiliar híbrido e constraint `end > start`), `services.py` (sync em lote idempotente com isolamento transacional, listagem com `surgeon_id` em fuso `America/Bahia`, edição retroativa e exclusão com permissão para autor/cirurgião/`is_team_lead`/`is_staff`), `reports.py` (`openpyxl`, individual e gerencial sem `R$`, turno `SD`/`SN`), `api.py`/`schemas.py` (`/api/bootstrap`, `/api/patients/search`, `/api/procedures`, `/api/sync/procedures`, `/api/reports/procedures.xlsx`), `admin.py` (inclui action de exportação `.xlsx`).
- `frontend/` — PWA React 19 + TypeScript + Vite + Tailwind + `vite-plugin-pwa` + `Dexie.js`: `db/atomedDb.ts`, `api/client.ts`, `auth/AuthContext.tsx`, `sync/syncEngine.ts`, `theme/ThemeProvider.tsx`, `utils/datetime.ts`, navegação em 2 abas (`Lançar` com Outbox + procedimentos de hoje; `Histórico` com filtro de mês, busca, paginação de 20 itens e filtro de cirurgião para chefe/admin) e `components/{AppHeader,SyncStatusPill,LoginView,ReloginModal,LogoutConfirmDialog,ProcedureForm,ProcedureList,ReportExportModal}.tsx`.
- Empacotamento e docs — `Dockerfile` (multi-stage Node -> Python 3.13 slim não-root `10001`), `.dockerignore`, `docker-compose.prod.yml` (`infra-single-db`, `read_only`, secrets `*_FILE`, profile `migrate`), `README.md`, `.env.example`.

## 4. Invariantes e regras não-negociáveis

- **Identidade visual (Verde-Petróleo Clínico):**
  - Nome `AtoMed`, `short_name: "AtoMed"`, sigla do ícone `AM`.
  - Primária `#0F766E` (hover/cabeçalho `#115E59`); claro `#F8FAFC` / cards `#FFFFFF` / texto `#0F172A`.
  - Modo escuro por preferência do sistema + alternância manual: fundo `#0B1317`, cards `#132026`, acento `#2DD4BF` / botão `#0D9488`.
  - Semânticas de sync: Sincronizado `#15803D`, Pendente offline `#B45309`, Erro `#B91C1C`.
- **Autenticação e acesso:**
  - `username` é string normalizada (`strip().lower()`) **sem validador de CPF** (suporta CPF e `nome.sobrenome`).
  - Usuários assistenciais com `ad_upn` autenticam via Kerberos AS-REQ (`minikerberos==0.4.9`), failover apenas por erro de transporte + anti-lockout local.
  - Admin local permanente: superusuário sem `ad_upn` autentica via `LocalAccountBackend`.
  - Chefe da equipe (`is_team_lead=True`, `is_staff=False`) tem acesso de equipe no PWA/API (`has_team_management_access`: visualizar/editar/excluir procedimentos da equipe e exportar `.xlsx` gerencial `scope=all`) sem acessar `/admin/`.
  - Nenhuma rota, link ou formulário de troca de senha no app nem no Django Admin.
  - Acesso dos médicos ocorre via domínio público atrás de Cloudflare Tunnel + Caddy (`SECURE_PROXY_SSL_HEADER`, `CSRF_TRUSTED_ORIGINS`).
- **Domínio e faturamento:**
  - **Sem valores monetários:** `ProcedureType` não tem `reimbursement_value`; planilhas não têm colunas de `R$`.
  - **Sem fechamento de competência:** lançamentos e edições retroativas são sempre permitidos.
  - Médico pode lançar procedimentos próprios ou de outro cirurgião (`surgeon` != `created_by`).
  - Campo Auxiliar aceita médico cadastrado (`auxiliary_user`) ou texto livre (`auxiliary_name`).
  - Relatórios `.xlsx` mantêm o layout do AssistDoc: individual (`Procedimentos` com turno `SD` 07:00–18:59 / `SN`) e gerencial (`Resumo` com contagem, `Detalhes` e uma aba por cirurgião, sem valores).
- **Offline-first e privacidade (LGPD):**
  - Outbox no IndexedDB com `client_uuid` (UUID v4) e sync idempotente.
  - Nunca baixar a base inteira de pacientes para o aparelho; apenas pacientes recentes dos procedimentos do próprio médico (máx. 100 em `/api/bootstrap`).
  - Sessão expirada offline não descarta rascunhos/Outbox; logout limpa IndexedDB após aviso se houver pendências.
- **Infraestrutura (`infra-single-db`):**
  - Database, role e rede exclusivos no cluster central `hospital-postgres` (`app_atomed`, `hospital_db_atomed`), ingress isolado (`hospital_ingress_atomed`), egress restrito ao alcance dos DCs Kerberos.

## 5. Estado atual e próximos passos

- **Estado atual:** v1.0 + melhoria de chefe da equipe e visão em duas abas concluídas — todas as 5 changes (`bootstrap-auth-admin`, `procedures-api-sync`, `pwa-offline-first`, `reports-xlsx-prod-packaging`, `team-lead-and-history-view`) implementadas e arquivadas (`115` testes backend + `36` testes frontend = `151` testes passando; `12` specs canônicas em `openspec/specs/`).
- **Próximos passos (mediante autorização explícita):** homologação de build Docker e onboarding das redes/database/secrets do AtoMed no `infra-single-db` e servidor Eon.
