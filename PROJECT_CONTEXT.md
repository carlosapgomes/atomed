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
  -> Django Admin: gestão de User (ad_upn/CRM/especialidade) e ProcedureType
  -> Exportação .xlsx: relatório individual (médico) e gerencial (faturamento/admin)
```

## 2. Fontes autoritativas

| Artefato | Autoridade sobre |
| --- | --- |
| `AGENTS.md` | Stack, quality gates, invariantes de código e workflow OpenSpec |
| `docs/adr/` (`ADR-0001` a `ADR-0004`) | Decisões arquiteturais duradouras e rationale |
| `openspec/specs/` e `openspec/changes/` | Contratos vigentes e changes em andamento |
| `/projects/dev/assistdoc` (somente-leitura) | Referência de domínio e layout `.xlsx` |
| `/projects/dev/hmd` (somente-leitura) | Referência de Kerberos (`minikerberos`), admin local e padrões Django |
| `/projects/dev/infra-single-db` (somente-leitura) | Referência de segregação PostgreSQL central, redes e Caddy/Cloudflared |

## 3. Invariantes e regras não-negociáveis

- **Identidade visual (Verde-Petróleo Clínico):**
  - Nome `AtoMed`, `short_name: "AtoMed"`, sigla do ícone `AM`.
  - Primária `#0F766E` (hover/cabeçalho `#115E59`); claro `#F8FAFC` / cards `#FFFFFF` / texto `#0F172A`.
  - Modo escuro por preferência do sistema + alternância manual: fundo `#0B1317`, cards `#132026`, acento `#2DD4BF` / botão `#0D9488`.
  - Semânticas de sync: Sincronizado `#15803D`, Pendente offline `#B45309`, Erro `#B91C1C`.
- **Autenticação e acesso:**
  - `username` é string normalizada (`strip().lower()`) **sem validador de CPF** (suporta CPF e `nome.sobrenome`).
  - Usuários assistenciais com `ad_upn` autenticam via Kerberos AS-REQ (`minikerberos==0.4.9`), failover apenas por erro de transporte + anti-lockout local.
  - Admin local permanente: superusuário sem `ad_upn` autentica via `LocalAccountBackend`.
  - Nenhuma rota, link ou formulário de troca de senha no app nem no Django Admin.
  - Acesso dos médicos ocorre via domínio público atrás de Cloudflare Tunnel + Caddy (`SECURE_PROXY_SSL_HEADER`, `CSRF_TRUSTED_ORIGINS`).
- **Domínio e faturamento:**
  - **Sem valores monetários:** `ProcedureType` não tem `reimbursement_value`; planilhas não têm colunas de `R$`.
  - **Sem fechamento de competência:** lançamentos e edições retroativas são sempre permitidos.
  - Médico pode lançar procedimentos próprios ou de outro cirurgião (`surgeon` != `created_by`).
  - Campo Auxiliar aceita médico cadastrado (`auxiliary_user`) ou texto livre (`auxiliary_name`).
  - Relatórios `.xlsx` mantêm o layout do AssistDoc: individual (`Procedimentos` com turno `SD` 07:00–19:00 / `SN`) e gerencial (`Resumo` com contagem, `Detalhes` e uma aba por cirurgião, sem valores).
- **Offline-first e privacidade (LGPD):**
  - Outbox no IndexedDB com `client_uuid` (UUID v4) e sync idempotente.
  - Nunca baixar a base inteira de pacientes para o aparelho; apenas pacientes recentes dos procedimentos do próprio médico.
  - Sessão expirada offline não descarta rascunhos/Outbox; logout limpa IndexedDB após aviso se houver pendências.
- **Infraestrutura (`infra-single-db`):**
  - Database, role e rede exclusivos no cluster central `hospital-postgres` (`app_atomed`, `hospital_db_atomed`), ingress isolado (`hospital_ingress_atomed`), egress restrito ao alcance dos DCs Kerberos.

## 4. Estado atual e roadmap planejado

- **Estado atual:** Fase 1 (fundação documental e ADRs) concluída; repositório sem código de aplicação ainda.
- **Roadmap de changes OpenSpec:**
  1. **Change 1 — Bootstrap + Autenticação Kerberos AD + Admin:** estrutura Django 5.2/`uv`, `User` (`ad_upn`, CRM, especialidade), `KerberosBackend` + `LocalAccountBackend`, anti-lockout, remoção de troca de senha, Django Admin com `User` e `ProcedureType`.
  2. **Change 2 — Domínio de Procedimentos + API Django Ninja + Sync Idempotente:** models `Patient` e `Procedure`, endpoints REST + `/api/sync/procedures/` com `client_uuid`.
  3. **Change 3 — PWA Offline-First (React + Vite + Tailwind + Dexie):** login, cache local, formulário rápido, Outbox com badge de status, edição retroativa e tema Verde-Petróleo Clínico.
  4. **Change 4 — Relatórios Excel (`.xlsx`) + Empacotamento Produção:** exportação individual/gerencial (`openpyxl`), integração de build estático no Django/WhiteNoise e `docker-compose.prod.yml` aderente ao `infra-single-db`.
