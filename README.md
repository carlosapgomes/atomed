# AtoMed

Sistema institucional médico (PWA Offline-First + Django 5.2 + Django Ninja) para registro de procedimentos cirúrgicos realizados pela equipe médica e exportação de relatórios de produção em Excel (`.xlsx`), sem valores monetários.

## Documentação e arquitetura

- `AGENTS.md` — stack, invariantes de domínio, workflow OpenSpec e comandos de validação.
- `PROJECT_CONTEXT.md` — snapshot vivo dos módulos implementados e regras operacionais.
- `docs/adr/` — decisões arquiteturais (`ADR-0001` a `ADR-0004`).
- `docs/RUNBOOK.md` — runbook operacional genérico de implantação, upgrade via GHCR, backup e rollback em produção.

## Stack

- **Backend:** Python 3.13+, Django 5.2 LTS, Django Ninja, Gunicorn, WhiteNoise, `openpyxl`, `minikerberos==0.4.9`, PostgreSQL (`psycopg` 3).
- **Frontend (PWA):** React 19, TypeScript, Vite, Tailwind CSS, `vite-plugin-pwa` (Workbox), `Dexie.js`.

## Desenvolvimento local

Pré-requisitos: Python 3.13+, `uv` e Node.js 24+ (`npm`).

```bash
# 1. Dependências backend e arquivo de ambiente
uv sync
cp .env.example .env

# 2. Migrações e superusuário local
uv run python manage.py migrate --settings=config.settings.dev
DJANGO_SUPERUSER_USERNAME=admin.atomed DJANGO_SUPERUSER_PASSWORD=trocar-em-dev \
  uv run python manage.py seed_admin --settings=config.settings.dev

# 3. Dependências e build do frontend (necessário para o WhiteNoise servir o PWA)
cd frontend
npm ci
npm run build
cd ..

# 4. Servidores locais
uv run python manage.py runserver --settings=config.settings.dev
# Opcional em outro terminal para HMR do frontend:
cd frontend && npm run dev
```

## Quality Gate

```bash
# Backend
uv run ruff check . && uv run ruff format --check .
uv run mypy .
uv run python manage.py makemigrations --check --dry-run
uv run pytest

# Frontend (em frontend/)
cd frontend
npm run typecheck && npm run lint && npm test && npm run build
```

## Empacotamento e produção (`docker-compose.prod.yml`)

O empacotamento segue o padrão `infra-single-db` e Cloudflare Tunnel + Caddy:

- **Container multi-stage (`Dockerfile`):** compila `frontend/` em `node:24-slim`, instala apenas dependências de runtime com `uv sync --frozen --no-dev` em `python:3.13-slim` (sem Node.js na imagem final), executa `collectstatic` e roda o Gunicorn na porta `8000` como usuário não-root `atomed` (`10001:10001`).
- **Hardening (`web`):** `read_only: true`, `tmpfs` em `/tmp`, `cap_drop: [ALL]`, `no-new-privileges:true`, sem publicação de portas no host (`expose: ["8000"]`) e healthcheck interno em `http://127.0.0.1:8000/healthz`.
- **Redes externas:** `hospital_db_atomed` (PostgreSQL central), `hospital_ingress_atomed` (upstream `atomed:8000` no Caddy) e `hospital_egress_atomed` (alcance aos DCs Kerberos).

### Pré-requisitos no host de produção

1. Redes externas criadas no Docker (`hospital_db_atomed`, `hospital_ingress_atomed`, `hospital_egress_atomed`) e banco/roles provisionados no cluster `hospital-postgres`.
2. `.env` preenchido no host (baseado em `.env.example`, fora do Git), definindo `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS` e `AD_DCS`.
3. Arquivos de segredos em `./secrets/` (ou caminhos customizados via `SECRET_KEY_FILE`, `APP_DATABASE_URL_FILE`, `MIGRATOR_DATABASE_URL_FILE`), legíveis pelo UID/GID `10001` (`chmod 0644` ou `chown 10001:10001`):
   - `secrets/secret_key.txt`
   - `secrets/database_url.txt` (role da aplicação)
   - `secrets/migrator_database_url.txt` (role DDL para migrações)

### Ordem de build e deploy

```bash
# 1. Build da imagem de produção
docker compose -f docker-compose.prod.yml build

# 2. Migrações e criação idempotente da tabela de cache (profile migrate)
docker compose -f docker-compose.prod.yml --profile migrate run --rm migrate

# 3. Provisionamento inicial do superusuário local (uma vez, ou quando necessário)
docker compose -f docker-compose.prod.yml --profile migrate run --rm \
  -e DJANGO_SUPERUSER_USERNAME=admin.atomed \
  -e DJANGO_SUPERUSER_PASSWORD=definir-senha-forte \
  migrate python manage.py seed_admin --settings=config.settings.prod

# 4. Subida do serviço web
docker compose -f docker-compose.prod.yml up -d web
```

## Licença

Distribuído sob a licença MIT. Veja [LICENSE](LICENSE) para mais detalhes.
