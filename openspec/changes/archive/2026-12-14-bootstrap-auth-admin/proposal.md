# Proposal

## Why

O AtoMed está sendo construído do zero para substituir o legado AssistDoc, integrando autenticação institucional via Active Directory (Kerberos) e um painel administrativo Django no padrão já validado pelo hospital no HMD e no `infra-single-db`. Esta primeira change estabelece a fundação do projeto Django, a autenticação Kerberos/local e o cadastro administrativo de usuários e tipos de procedimento antes de construir a API de procedimentos, o PWA offline-first e os relatórios `.xlsx`.

## What Changes

- Criação da estrutura base do projeto Django 5.2 LTS com gerenciamento via `uv`, configurações separadas por ambiente (`base`, `dev`, `prod`, `test`), endpoint de saúde `GET /healthz` e suporte a proxy reverso TLS (Cloudflare Tunnel + Caddy).
- Criação do app `apps/accounts` com modelo `User` customizado (`username` string normalizada sem validador de CPF, `ad_upn` opcional para floresta multi-domínio, CRM, especialidade e `account_status`).
- Implementação da autenticação via Kerberos AS-REQ (`minikerberos==0.4.9`, failover restrito a erros de transporte, retry TCP em erro 52 e factory injetável para testes offline), combinada com `LocalAccountBackend` permanente apenas para superusuários sem `ad_upn` e proteção anti-lockout local.
- Personalização do Django Admin (`AtoMedAdminSite`) com identidade **Verde-Petróleo Clínico** (`#0F766E` / `#115E59`), anti-lockout no `/admin`, remoção completa das rotas/affordances de troca de senha e `UserAdmin` com invalidação automática de senha local quando `ad_upn` estiver preenchido.
- Criação do app `apps/procedures` com o modelo `ProcedureType` (`name`, `short_name`, `code`, `description`, `is_active`, **sem** `reimbursement_value`) registrado no Django Admin.
- Adição dos comandos administrativos `manage.py ad_check` e `manage.py seed_admin`.
- **Fora de escopo:** modelos `Patient` e `Procedure` + API Django Ninja de sincronização (Change 2), PWA React/Vite/Dexie (Change 3), relatórios `.xlsx` e empacotamento final de produção (Change 4).

## Capabilities

### New Capabilities

- `project-bootstrap`: Estrutura base Django 5.2, settings por ambiente (`America/Bahia`, `pt-br`), proxy TLS (Cloudflare Tunnel + Caddy), quality gate backend e endpoint `/healthz`.
- `kerberos-auth`: Modelo `User` com `username` livre normalizado, autenticação AD via Kerberos AS-REQ (`minikerberos`), fallback administrativo local permanente, proteção anti-lockout e comandos `ad_check` / `seed_admin`.
- `admin-catalog`: Django Admin customizado (`AtoMedAdminSite`) com tema institucional `#0F766E`, bloqueio total de troca de senha no app/admin, gestão de usuários AD/locais e catálogo `ProcedureType` sem valores monetários.

### Modified Capabilities

<!-- Nenhuma capability existente; projeto greenfield. -->

## Impact

- **Código novo:** `pyproject.toml`, `manage.py`, `config/`, `apps/accounts/`, `apps/procedures/`, `templates/admin/`, `static/admin/`, `.env.example`, `.gitignore`.
- **Dependências:** `django>=5.2,<6`, `psycopg[binary]`, `django-ninja`, `minikerberos==0.4.9`, `whitenoise`, `gunicorn`, `dj-database-url`, `python-dotenv`, além de `pytest`, `pytest-django`, `ruff`, `mypy`, `django-stubs`.
- **Infraestrutura:** prepara settings compatíveis com PostgreSQL central (`infra-single-db`) e terminação TLS externa (Cloudflare Tunnel + Caddy), sem alterar recursos produtivos nesta change.
