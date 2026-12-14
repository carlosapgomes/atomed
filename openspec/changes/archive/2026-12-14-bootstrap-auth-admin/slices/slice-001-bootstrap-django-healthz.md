# Slice 001: Bootstrap Django, settings por ambiente, proxy TLS e /healthz

## Identity
- **Slice:** 001 — Bootstrap Django, settings por ambiente, proxy TLS e `/healthz`
- **Change:** `bootstrap-auth-admin`
- **Task:** `../tasks.md` -> S1

## Objective
Estabelecer a base executável do projeto Django 5.2 LTS gerenciada por `uv` com settings modulares (`base`, `dev`, `prod`, `test`), suporte a proxy reverso TLS (Cloudflare Tunnel + Caddy), quality gate backend configurado e endpoint público `GET /healthz`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/bootstrap-auth-admin/design.md` — seção D1
- `openspec/changes/bootstrap-auth-admin/specs/project-bootstrap/spec.md`

## Requirements
- **R1** `pyproject.toml` (`uv`), `.gitignore` e `.env.example` configuram Python `>=3.13,<3.15`, dependências de produção (`django>=5.2,<6`, `psycopg[binary]`, `django-ninja`, `minikerberos==0.4.9`, `whitenoise`, `gunicorn`, `dj-database-url`, `python-dotenv`) e de dev (`pytest`, `pytest-django`, `ruff`, `mypy`, `django-stubs`), além de regras `ruff` com banned-apis (`datetime.date.today`, `datetime.datetime.utcnow`, `PasswordChangeView`, `PasswordChangeForm`) e `mypy` `strict = true` + `mypy_django_plugin`.
- **R2** `manage.py`, `config/wsgi.py`, `config/urls.py` e `config/settings/{base,dev,prod,test}.py` operam com `TIME_ZONE = "America/Bahia"`, `USE_TZ = True` e `LANGUAGE_CODE = "pt-br"`.
- **R3** `config/settings/prod.py` falha fechado (`ImproperlyConfigured` ou `RuntimeError`) quando `DJANGO_SECRET_KEY` (ou arquivo `DJANGO_SECRET_KEY_FILE`) ou `DATABASE_URL` estiverem ausentes/vazios, e configura `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")`, `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True`, `CSRF_TRUSTED_ORIGINS` e `ALLOWED_HOSTS` via ambiente.
- **R4** `GET /healthz` responde sem autenticação com HTTP `200` (`{"status": "ok"}`) quando `SELECT 1` no banco padrão tem sucesso e HTTP `503` (`{"status": "unavailable"}`) quando a consulta ao banco falha.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv sync` + `uv run ruff check .` + `uv run mypy .` | Inspeção de `pyproject.toml` confirmando `minikerberos==0.4.9` e banned-apis |
| R2 | `uv run python manage.py check --settings=config.settings.dev` | Teste em `config/tests/test_settings.py` validando `TIME_ZONE` e `LANGUAGE_CODE` |
| R3 | `uv run pytest config/tests/test_settings.py` | Teste simulando ausência de `DJANGO_SECRET_KEY`/`DATABASE_URL` e presença de `X-Forwarded-Proto: https` |
| R4 | `uv run pytest config/tests/test_healthz.py` | Teste com banco ativo (`200`) e mock de falha de conexão (`503`) |

## Expected blast radius
```yaml
expected_files:
  - pyproject.toml
  - uv.lock
  - .gitignore
  - .env.example
  - manage.py
  - config/__init__.py
  - config/wsgi.py
  - config/urls.py
  - config/settings/__init__.py
  - config/settings/base.py
  - config/settings/dev.py
  - config/settings/prod.py
  - config/settings/test.py
  - config/views.py
  - config/tests/__init__.py
  - config/tests/test_settings.py
  - config/tests/test_healthz.py
out_of_scope:
  - apps/accounts/*
  - apps/procedures/*
  - templates/admin/*
  - frontend/*
```
Preserved behavior: nenhum código pré-existente de aplicação; estrutura OpenSpec e `docs/adr/` permanecem intactas.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest config/tests/test_settings.py config/tests/test_healthz.py`
- **Expected failure:** `manage.py`, `config/` e módulos de teste ainda não existem (`ModuleNotFoundError` / comando `pytest` não disponível antes de `uv sync`).

## Implementation constraints
- Não introduzir `AUTH_USER_MODEL` ainda neste slice (será adicionado no slice 002); usar o modelo padrão temporariamente apenas para manter `manage.py check` verde.
- Não versionar `.env` real nem segredos.

## Validation
- **Focused:** `uv run python manage.py check --settings=config.settings.dev && uv run pytest config/tests/`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `uv sync` concluído e `pyproject.toml` contém `minikerberos==0.4.9`, `mypy` strict + `django-stubs` e `ruff` banned-apis.
- [ ] R2: `manage.py check --settings=config.settings.dev` passa e `TIME_ZONE == "America/Bahia"` / `LANGUAGE_CODE == "pt-br"` verificados em teste.
- [ ] R3: `config/tests/test_settings.py` prova falha fechada de `prod.py` sem `DJANGO_SECRET_KEY`/`DATABASE_URL` e reconhecimento de `X-Forwarded-Proto: https`.
- [ ] R4: `config/tests/test_healthz.py` prova HTTP `200` com banco saudável e HTTP `503` em falha de banco sem exigir autenticação.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION` se houver impedimento fora do contrato.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
