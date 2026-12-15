# Design

## Context

As Changes 1–3 entregaram backend Django 5.2, Kerberos AD/admin local, API Django Ninja (`Patient`/`Procedure`/sync idempotente) e PWA Offline-First em `frontend/`. Veja `proposal.md` para motivação e as specs em `specs/{xlsx-reports,spa-whitenoise-serving,prod-packaging-infra}/spec.md` para os contratos comportamentais.

## Goals / Non-Goals

**Goals:**
- Gerar planilhas `.xlsx` (`openpyxl`) idênticas ao layout validado pelo faturamento no AssistDoc, porém sem valores monetários e com bounds corretos em `America/Bahia`.
- Expor exportação na API (`/api/reports/procedures.xlsx`), no Django Admin e no PWA (online).
- Servir `frontend/dist` diretamente pelo Django/WhiteNoise e entregar `Dockerfile` multi-stage + `docker-compose.prod.yml` no padrão HMD + `infra-single-db`.

**Non-Goals:**
- Executar `docker compose up` ou alterar configurações no servidor Eon nesta change.

## Decisions

### D1: Geração `.xlsx` (`apps/procedures/reports.py`) e Endpoint (`/api/reports/procedures.xlsx`)
- **Decisão:** Adicionar `openpyxl` em `pyproject.toml`. Criar funções puras em `apps/procedures/reports.py`:
  - `get_shift(dt)` -> converte `dt` para `ZoneInfo("America/Bahia")`, retorna `"SD"` se `7 <= dt_local.hour < 19`, senão `"SN"`.
  - `build_individual_workbook(procedures)` -> aba `Procedimentos` com as 13 colunas: `Data`, `Cirurgião`, `CRM`, `Auxiliar`, `Especialidade`, `Turno`, `Registro`, `Paciente`, `Procedimento`, `Código`, `Início`, `Término`, `Notas`.
  - `build_admin_workbook(procedures)` ->
    - Aba `Resumo`: `Cirurgião`, `Procedimentos` (contagem) e linha `TOTAL`.
    - Aba `Detalhes`: `Cirurgião`, `Procedimento`, `Paciente`, `Registro`, `Data`, `Registrado por`, `Notas`.
    - Uma aba por cirurgião (mesmas 13 colunas da individual + linha `TOTAL` com contagem na coluna `Procedimento`), sanitizando caracteres proibidos no Excel (`[]:*?/\`) e truncando/deduplicando títulos ao limite de 31 caracteres.
  - **Zero colunas monetárias** em qualquer aba.
- **Endpoint:** `GET /api/reports/procedures.xlsx` em `apps/procedures/api.py` (`auth=SessionAuth()`), aceitando `month: str | None = None` (`YYYY-MM`) ou `start_date`/`end_date`, e `scope: Literal["mine", "all"] = "mine"`. Se `scope == "all"` e `not user.is_staff`, retorna HTTP `403`. Retorna `HttpResponse` com `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` e `Content-Disposition: attachment; filename="..."`.
- **Django Admin:** Ação/view no `ProcedureAdmin` (`apps/procedures/admin.py`) permitindo baixar o relatório gerencial consolidado por seleção ou período diretamente pelo `/admin`.

### D2: UI de Exportação `.xlsx` no PWA (`frontend/`)
- **Decisão:** Adicionar componente `ReportExportModal.tsx` acionado por botão no `AppHeader.tsx` (ou barra de ações da lista).
  - Permite escolher mês (`<input type="month">`, default mês atual em `America/Bahia`) e escopo (médico vê apenas "Meus procedimentos"; `user.is_staff` vê opção adicional "Gerencial — toda a equipe").
  - Quando `!isOnline`, exibe aviso explícito e desabilita o botão de download.
  - Download usa `fetch` com `credentials: "include"` -> `Blob` -> `URL.createObjectURL` -> clique programático com nome do arquivo do header `Content-Disposition`.

### D3: Entrega do Build PWA pelo Django + WhiteNoise (`config/spa.py`)
- **Decisão:** Em `config/settings/base.py`, definir `PWA_DIST_DIR = Path(os.environ.get("PWA_DIST_DIR", str(BASE_DIR / "frontend" / "dist")))` e incluir `PWA_DIST_DIR / "assets"` em `STATICFILES_DIRS` quando existir (ou servir ativos de `PWA_DIST_DIR` via WhiteNoise / view dedicada).
- Como `vite build` referencia `/assets/...`, `/sw.js`, `/manifest.webmanifest`, `/registerSW.js` e `/icon-*.svg` na raiz `/`, configurar:
  - `WHITENOISE_ROOT = PWA_DIST_DIR` (quando `PWA_DIST_DIR.exists()`, o WhiteNoise serve diretamente `/assets/*`, `/manifest.webmanifest`, `/icon-*.svg`, `/registerSW.js`, `/workbox-*.js` na raiz com compressão e headers corretos).
  - View explícita em `config/spa.py` para `index.html` (raiz `/` e fallback `re_path(r"^(?!api/|admin/|static/|healthz$).*$")`) e `sw.js`, aplicando `Cache-Control: no-cache, no-store, must-revalidate` em `index.html` e `sw.js` para evitar Service Worker/shell preso em cache antigo.

### D4: Empacotamento Produção (`Dockerfile`, `docker-compose.prod.yml`, `README.md`)
- **Decisão:**
  - **`Dockerfile` multi-stage:**
    - Estágio 1 (`node:24-slim` AS `frontend-builder`): copia `frontend/package*.json`, roda `npm ci`, copia `frontend/` e roda `npm run build`.
    - Estágio 2 (`python:3.13-slim`): instala `uv`, copia `pyproject.toml` e `uv.lock`, roda `uv sync --frozen --no-dev`, copia código Python e `--from=frontend-builder /frontend/dist /app/frontend/dist`, executa `collectstatic --noinput --settings=config.settings.prod` com envs dummy, cria usuário/grupo `atomed` (`10001:10001`), `USER 10001:10001`, `EXPOSE 8000` e `CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3", "--threads", "2", "--timeout", "60", "--graceful-timeout", "30", "--capture-output", "--access-logfile", "-", "--error-logfile", "-"]`.
  - **`docker-compose.prod.yml`:**
    - Serviço `web`: `read_only: true`, `tmpfs: [/tmp:size=64m,mode=1777]`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `expose: ["8000"]`, `healthcheck` em `127.0.0.1:8000/healthz`, secrets `secret_key` e `database_url` (ou `app_db_password`) via `/run/secrets/*`, redes externas `hospital_db_atomed`, `hospital_ingress_atomed`, `hospital_egress_atomed`.
    - Serviço `migrate` (`profiles: ["migrate"]`): roda `python manage.py migrate --noinput --settings=config.settings.prod`.
  - **`README.md`:** Documenta setup local (`uv` + `npm`), comandos de teste/quality gate, variáveis de ambiente e runbook resumido de build/deploy.

## Risks / Trade-offs

- **Nomes de cirurgiões longos ou duplicados após truncar em 31 chars nas abas do Excel:** → Função de deduplicação de título (`nome[:28] + "..."` ou sufixo ` (2)` dentro de 31 chars) garante que `openpyxl` nunca levante exceção nem sobrescreva aba.
- **Conflito entre `WHITENOISE_ROOT` e fallback SPA:** → Testes de integração dedicados garantem que `/api/...` retorne `404` JSON/API, `/healthz` retorne `200`, `/sw.js` retorne JS com `no-cache` e `/qualquer-rota-spa` retorne `index.html`.
- **Atualização do `PWA` presa no navegador após deploy:** → `Cache-Control: no-cache` em `index.html` e `sw.js` garante que o Workbox detecte novas versões imediatamente ao voltar online.
