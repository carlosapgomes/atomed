# Design

## Context

O repositório `/projects/dev/atomed` possui apenas a documentação fundacional (`AGENTS.md`, `PROJECT_CONTEXT.md` e `docs/adr/ADR-0001..0004`), sem código Python/Django implementado ainda. Veja `proposal.md` para motivação e escopo, e as specs em `specs/{project-bootstrap,kerberos-auth,admin-catalog}/spec.md` para os contratos comportamentais.

Restrições-chave herdadas dos ADRs:
- Autenticação institucional via Kerberos AD (`minikerberos==0.4.9`), com `username` podendo ser CPF ou `nome.sobrenome` (sem validador de CPF).
- Superusuário local permanente sem `ad_upn` e ausência total de troca de senha no app/admin.
- Acesso externo via Cloudflare Tunnel + Caddy (`X-Forwarded-Proto: https`) e compatibilidade com banco PostgreSQL central (`infra-single-db`).
- Identidade visual institucional **Verde-Petróleo Clínico** (`#0F766E` / `#115E59`).

## Goals / Non-Goals

**Goals:**
- Estabelecer o projeto Django 5.2 LTS com `uv`, `ruff`, `mypy --strict` (`django-stubs`), `pytest-django` e settings modulares (`base`, `dev`, `prod`, `test`).
- Implementar `apps/accounts` com `User`, `KerberosBackend`, `LocalAccountBackend`, anti-lockout em cache e comandos `ad_check` / `seed_admin`.
- Configurar `AtoMedAdminSite` com tema `#0F766E`, bloqueio das 3 rotas de troca de senha e gestão de `User` e `ProcedureType` (`apps/procedures`).
- Garantir qualidade 100% offline na suíte de testes via `KERBEROS_CLIENT_FACTORY` injetável.

**Non-Goals:**
- Endpoints de produção médica (`Patient`, `Procedure`) e API de sincronização Django Ninja (Change 2).
- Frontend PWA React/Vite/Dexie (Change 3).
- Geração de planilhas `.xlsx` e `docker-compose.prod.yml` definitivo (Change 4).

## Decisions

### D1: Estrutura de settings e tooling (`uv` + `config/settings/`)
- **Decisão:** Adotar `pyproject.toml` gerenciado por `uv`, Python `>=3.13,<3.15`, `django>=5.2,<6`, `psycopg[binary]`, `django-ninja`, `whitenoise`, `gunicorn`, `dj-database-url`, `python-dotenv`, e `config/settings/{base,dev,prod,test}.py` com `TIME_ZONE = "America/Bahia"` e `LANGUAGE_CODE = "pt-br"`.
- **Proxy TLS e fail-closed:** `prod.py` exige `DJANGO_SECRET_KEY` (ou `*_FILE`) e `DATABASE_URL` não vazios (falhando na inicialização se ausentes), habilita `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")`, `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True` e lê `CSRF_TRUSTED_ORIGINS` e `ALLOWED_HOSTS` do ambiente.
- **Healthcheck (`/healthz`):** View simples em `config/urls.py` (ou `apps/accounts/views_health.py`) que executa `SELECT 1` na conexão padrão, retornando `200 {"status": "ok"}` ou `503 {"status": "unavailable"}`.
- **Alternativa considerada:** `settings.py` único com `if DEBUG:`; rejeitada por dificultar isolamento do banco de testes e validação estrita de produção.

### D2: `User` customizado com `username` string normalizada (sem validador de CPF)
- **Decisão:** `apps.accounts.models.User` herda de `AbstractUser` definindo `AUTH_USER_MODEL = "accounts.User"`. O campo `username` (herdado de `AbstractUser`, `max_length=150`, `unique=True`) é normalizado no `clean()` e nos pontos de entrada (`strip().lower()`), **sem** `RegexValidator` de CPF, permitindo tanto CPF quanto `nome.sobrenome`.
- **Campos adicionais:** `ad_upn` (`CharField(max_length=150, unique=True, null=True, blank=True)` com validador `^[^@\s]+@[^@\s]+$` para suportar floresta multi-domínio), `professional_registration_number` (CRM, `CharField(max_length=30, blank=True)`), `department` (especialidade, `CharField(max_length=100, blank=True)`), `account_status` (`active` | `blocked`, default `active`). Property `display_name` retorna `get_full_name() or username`.
- **Alternativa considerada:** Usar `email` ou `ad_upn` como `USERNAME_FIELD`; rejeitada porque o usuário digita apenas o login curto (`cpf` ou `nome.sobrenome`) conhecido na intranet.

### D3: Autenticação Kerberos AS-REQ + Admin Local Permanente (`ADR-0002`)
- **Decisão:** `AUTHENTICATION_BACKENDS` em ordem fixa:
  1. `apps.accounts.backends.KerberosBackend`: carrega usuário pelo `username` normalizado; se inexistente ou sem `ad_upn` (blank-aware), retorna `None` sem tráfego Kerberos. Se `account_status != "active"` ou `!is_active`, retorna `None` antes do AS-REQ. Caso contrário, chama `validate_with_failover(user.ad_upn, password)` via `KERBEROS_CLIENT_FACTORY`.
  2. `apps.accounts.backends.LocalAccountBackend`: herda de `ModelBackend`, mas autentica **exclusivamente** superusuários ativos sem `ad_upn` (regra hermética em qualquer ambiente, sem flag).
- **Protocolo Kerberos (`apps/accounts/kerberos.py`):** usa `minikerberos==0.4.9`, descarta o TGT após validar, aplica timeout com lock de módulo para `socket.setdefaulttimeout`, reprocessa via TCP no mesmo DC diante de `KRB-ERROR 52` (`RESPONSE_TOO_BIG`), e só avança para o próximo DC em `AD_DCS` diante de erros de transporte (`kdc_unreachable`, `kdc_timeout`). Códigos definitivos (`6`, `18`, `23`, `24`, `37`) encerram imediatamente para evitar lockout no AD.
- **Anti-lockout (`apps/accounts/ratelimit.py`):** contadores por `username` normalizado e por `IP+username` (usando `TRUSTED_PROXY_HEADER` configurável para extrair o IP real atrás do Cloudflare/Caddy) no cache do Django, verificados antes de chamar `authenticate()`.

### D4: `AtoMedAdminSite`, Tema `#0F766E` e Bloqueio de Troca de Senha
- **Decisão:** Subclasse `AtoMedAdminSite(AdminSite)` em `config/admin.py` registrada como `admin_site` padrão:
  - `site_header = "AtoMed — Administração"`, `site_title = "AtoMed Admin"`, `index_title = "Gestão do Sistema"`.
  - Override de `templates/admin/base_site.html` (CSS institucional `#0F766E` / `#115E59`) e `templates/admin/base.html` (cópia fiel do template do Django 5.2 sem o bloco de link `admin:password_change`, protegido por teste anti-drift).
  - `AtoMedAdminSite.get_urls()` filtra `password_change` e `password_change_done`; `UserAdmin.get_urls()` filtra `auth_user_password_change`.
  - `UserChangeFormSemTrocaDeSenha` usa `ReadOnlyPasswordHashSemBotaoWidget` (template próprio sem botão `../password/`) e texto informativo de gestão externa na TI.
  - `UserAdmin.save_model()` chama `obj.set_unusable_password()` sempre que `obj.ad_upn` estiver preenchido.
  - `AtoMedAdminSite.login()` executa pre-check e registro de falhas no anti-lockout para tentativas locais.
- **Alternativa considerada:** Ocultar links apenas via CSS; rejeitada porque as rotas continuariam acessíveis e vulneráveis a enumeração/uso acidental.

### D5: Catálogo `ProcedureType` (`apps/procedures/models.py`)
- **Decisão:** Model `ProcedureType` com `name` (unique, `max_length=150`), `short_name` (unique, `max_length=50`), `code` (unique, `max_length=30`), `description` (`TextField(blank=True)`), `is_active` (`BooleanField(default=True)`), `created_at` e `updated_at`. Sem `reimbursement_value` conforme `ADR-0004`. Registrado no `AtoMedAdminSite` com `list_display`, `list_filter = ("is_active",)` e `search_fields = ("name", "short_name", "code")`.

## Risks / Trade-offs

- **Upgrade de versão patch do Django 5.2 altera `admin/base.html`** → Teste anti-drift falha explicitamente apontando a necessidade de ressincronizar `templates/admin/base.html`.
- **Timeout global de socket no `minikerberos==0.4.9`** → Serialização da janela de socket com `threading.Lock` em `apps/accounts/kerberos.py`, suficiente para o volume de logins simultâneos do hospital.
- **Lockout acidental de médico no AD por múltiplas tentativas** → Failover restrito a erros de transporte + anti-lockout local antes de consultar os DCs.
- **Cache `LocMemCache` em dev vs. multi-worker em prod** → `base.py`/`dev.py` usam `LocMemCache`, enquanto `prod.py` documenta/suporta cache compartilhado (`DatabaseCache` ou Redis via env) para que o anti-lockout funcione entre workers Gunicorn.
