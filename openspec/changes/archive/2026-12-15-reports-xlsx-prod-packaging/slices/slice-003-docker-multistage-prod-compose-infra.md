# Slice 003: Dockerfile Multi-Stage, docker-compose.prod.yml (infra-single-db) e README

## Identity
- **Slice:** 003 — `Dockerfile` multi-stage, `docker-compose.prod.yml` (`infra-single-db`) e `README.md`
- **Change:** `reports-xlsx-prod-packaging`
- **Task:** `../tasks.md` -> S3

## Objective
Entregar o empacotamento de produção em container multi-stage (build Vite -> runtime Python 3.13 slim não-root sem Node.js), a orquestração `docker-compose.prod.yml` aderente ao `infra-single-db` e o `README.md` operacional.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/reports-xlsx-prod-packaging/design.md` — seção D4
- `openspec/changes/reports-xlsx-prod-packaging/specs/prod-packaging-infra/spec.md`
- `/projects/dev/hmd/Dockerfile` e `/projects/dev/hmd/docker-compose.prod.yml` (somente-leitura, para padrão)
- `.env.example` e `.gitignore`

## Requirements
- **R1** `Dockerfile` multi-stage compila `frontend/` no estágio `node:24-slim` (`npm ci && npm run build`), instala dependências Python via `uv sync --frozen --no-dev` no estágio `python:3.13-slim` (sem Node.js no estágio final), copia `/frontend/dist`, executa `collectstatic --noinput --settings=config.settings.prod` com variáveis dummy, cria usuário não-root `atomed` (`10001:10001`), define `USER 10001:10001` e inicia Gunicorn na porta `8000`.
- **R2** `.dockerignore` exclui `.git/`, `.venv/`, `frontend/node_modules/`, `.env`, `secrets/`, caches e arquivos temporários do contexto de build.
- **R3** `docker-compose.prod.yml` define: serviço `web` (`read_only: true`, `tmpfs /tmp`, `cap_drop: [ALL]`, `no-new-privileges:true`, `expose: ["8000"]` sem `ports`, `healthcheck` em `127.0.0.1:8000/healthz`, segredos via `*_FILE` em `/run/secrets/*`), serviço `migrate` com `profiles: ["migrate"]`, e redes externas `hospital_db_atomed`, `hospital_ingress_atomed` e `hospital_egress_atomed`.
- **R4** `README.md` e `.env.example` documentam o setup local (`uv` + `frontend/`), comandos de quality gate, variáveis de ambiente de produção e ordem de deploy com `docker-compose.prod.yml`.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | Inspeção estrutural + teste/checagem de `Dockerfile` | Confirmar estágios `node` -> `python:3.13-slim`, `uv sync --frozen --no-dev`, `collectstatic`, `USER 10001:10001` e `gunicorn` |
| R2 | Inspeção de `.dockerignore` | Confirmar exclusão de `.env`, `secrets/`, `.venv/`, `frontend/node_modules/` e `.git/` |
| R3 | `docker compose -f docker-compose.prod.yml config --quiet` (ou validação YAML/PyYAML se daemon/CLI indisponível) | Confirmar `read_only: true`, `cap_drop: [ALL]`, `expose: ["8000"]`, `*_FILE`, `profiles: ["migrate"]` e as 3 redes externas |
| R4 | Inspeção de `README.md` e `.env.example` | Confirmar ausência de segredos reais e comandos coerentes com `AGENTS.md` |

## Expected blast radius
```yaml
expected_files:
  - Dockerfile
  - .dockerignore
  - docker-compose.prod.yml
  - .env.example
  - README.md
out_of_scope:
  - apps/*
  - config/*
  - frontend/src/*
  - /projects/dev/infra-single-db/*
```
Preserved behavior: toda a aplicação backend e frontend e suas suítes de testes permanecem intactas.

## Failing-before plan
- **Surface:** CLI / verificação estrutural
- **Target:** `test -f Dockerfile && test -f docker-compose.prod.yml && test -f README.md`
- **Expected failure:** arquivos de empacotamento e documentação ainda não existem na raiz do repositório.

## Implementation constraints
- Nunca copiar `.env`, `secrets/` ou dados reais para a imagem ou versionar no Git.
- Não publicar `ports` no serviço `web` do `docker-compose.prod.yml` (o Caddy na `hospital_ingress_atomed` faz o proxy).
- Não executar `docker compose up` nem tocar no servidor Eon.

## Validation
- **Focused:** validar sintaxe de `docker-compose.prod.yml` (`docker compose -f docker-compose.prod.yml config --quiet` ou parser YAML) e checar diretivas de `Dockerfile`/`.dockerignore`.
- **Project gates:** conforme `AGENTS.md` (backend + frontend completos).
- **Runtime / UI verification:** `docker build` opcional apenas se Docker estiver disponível no ambiente; se indisponível, registrar explicitamente na evidência.

## Acceptance criteria
- [ ] R1: `Dockerfile` multi-stage construído com Node build -> Python 3.13 slim, `uv --no-dev`, `collectstatic`, `USER 10001:10001` e `gunicorn`.
- [ ] R2: `.dockerignore` exclui segredos, caches, `.venv` e `node_modules`.
- [ ] R3: `docker-compose.prod.yml` validado sintaticamente com hardening, `profile: ["migrate"]`, `*_FILE` e redes `hospital_{db,ingress,egress}_atomed`.
- [ ] R4: `README.md` e `.env.example` atualizados sem segredos reais.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todo o quality gate de `AGENTS.md` verde, ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
