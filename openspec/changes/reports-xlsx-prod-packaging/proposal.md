# Proposal

## Why

Com o backend Django, a API de sincronização idempotente e o PWA Offline-First concluídos nas Changes 1–3, o AtoMed precisa entregar a exportação de relatórios Excel (`.xlsx`) no formato validado pelo faturamento (sem valores monetários), servir o build estático do PWA diretamente pelo container Django/WhiteNoise (zero Node.js em produção) e fornecer o empacotamento Docker (`Dockerfile` multi-stage e `docker-compose.prod.yml`) aderente ao `infra-single-db`.

## What Changes

- Adição da dependência `openpyxl` e criação do módulo `apps/procedures/reports.py` para geração de planilhas `.xlsx`:
  - **Individual (médico):** aba `Procedimentos` com `Data`, `Cirurgião`, `CRM`, `Auxiliar`, `Especialidade`, `Turno` (`SD` 07:00–18:59 / `SN`), `Registro`, `Paciente`, `Procedimento`, `Código`, `Início`, `Término`, `Notas`.
  - **Gerencial / Faturamento (admin):** abas `Resumo` (contagem por cirurgião + `TOTAL`), `Detalhes` (lista consolidada) e uma aba por cirurgião — **sem** colunas de valor monetário (`R$`).
- Exposição do endpoint `GET /api/reports/procedures.xlsx` (filtros por mês `YYYY-MM` ou intervalo `start_date`/`end_date`, `scope=mine|all` com `all` restrito a `is_staff`) e ação de exportação no `AtoMedAdminSite`.
- Adição de interface de exportação `.xlsx` no PWA (`frontend/`), habilitada apenas online e respeitando o perfil (`is_staff` vê opção gerencial).
- Configuração do Django + WhiteNoise para servir o build estático do PWA (`frontend/dist`), arquivos raiz (`sw.js`, `manifest.webmanifest`, `registerSW.js`, `workbox-*.js`, `icon-*.svg`) e fallback SPA excluindo `/api/`, `/admin/`, `/static/` e `/healthz`, com `Cache-Control: no-cache` em `index.html` e `sw.js`.
- Criação de `Dockerfile` multi-stage (build Vite -> runtime Python 3.13 slim não-root com Gunicorn/WhiteNoise), `.dockerignore`, `docker-compose.prod.yml` aderente ao `infra-single-db` (`hospital_db_atomed`, `hospital_ingress_atomed`, `hospital_egress_atomed`, secrets `*_FILE`, profile `migrate`, rootfs read-only) e `README.md`.
- **Fora de escopo:** Alterações diretas no servidor Eon ou no repositório `infra-single-db` (executadas apenas mediante autorização explícita de deploy).

## Capabilities

### New Capabilities

- `xlsx-reports`: Geração de relatórios `.xlsx` individuais e gerenciais no layout esperado pelo faturamento (sem valores monetários), via API, PWA e Django Admin.
- `spa-whitenoise-serving`: Entrega integrada do build estático do PWA e Service Worker pelo Django/WhiteNoise sem runtime Node.js em produção.
- `prod-packaging-infra`: Empacotamento em container multi-stage endurecido e composição de produção aderente ao padrão `infra-single-db`.

### Modified Capabilities

<!-- Nenhuma capability existente alterada; adiciona exportação, entrega estática e empacotamento. -->

## Impact

- **Backend:** `pyproject.toml`, `uv.lock`, `apps/procedures/reports.py`, `apps/procedures/api.py`, `apps/procedures/admin.py`, `config/spa.py`, `config/urls.py`, `config/settings/{base,prod}.py`.
- **Frontend:** `frontend/src/components/ReportExportModal.tsx` (ou controle equivalente no header/lista), `frontend/src/api/client.ts`.
- **Infra/Docs:** `Dockerfile`, `.dockerignore`, `docker-compose.prod.yml`, `README.md`, `.env.example`.
