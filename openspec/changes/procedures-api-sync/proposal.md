# Proposal

## Why

Com a fundação Django, a autenticação Kerberos/local e o catálogo `ProcedureType` concluídos na Change 1, o AtoMed precisa do núcleo de domínio de produção médica (`Patient` e `Procedure`) e da API JSON tipada (Django Ninja) com sessão segura, bootstrap offline restrito (LGPD) e sincronização idempotente por `client_uuid` para viabilizar o PWA Offline-First (Change 3) e os relatórios `.xlsx` (Change 4).

## What Changes

- Adição dos modelos `Patient` e `Procedure` em `apps/procedures/` com `client_uuid` (UUID v4 único), vínculo separado de executante (`surgeon`) e autor do lançamento (`created_by`), auxiliar híbrido (`auxiliary_user` opcional ou `auxiliary_name` texto livre), validação de horários (`procedure_end_datetime > procedure_start_datetime`), sem valores monetários e sem fechamento de competência.
- Registro de `Patient` e `Procedure` no `AtoMedAdminSite` com busca, filtros e inspeção administrativa.
- Montagem da API Django Ninja (`/api/`) com autenticação por sessão Django + CSRF, sessão longa renovável online e proteção anti-lockout nos endpoints de autenticação (`/api/auth/csrf`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`).
- Exposição do endpoint de bootstrap offline (`/api/bootstrap`) com `procedure_types` ativos, lista enxuta de médicos ativos e pacientes recentes restritos aos procedimentos do próprio usuário (LGPD), além de busca online de pacientes (`/api/patients/search`).
- Implementação da camada de serviços `apps/procedures/services.py` e dos endpoints de listagem, edição retroativa, exclusão (`/api/procedures`) e sincronização em lote idempotente (`POST /api/sync/procedures`) com isolamento transacional por item.
- **Fora de escopo:** Frontend PWA React/Vite/Dexie (Change 3), geração de planilhas `.xlsx` e empacotamento final de produção (Change 4).

## Capabilities

### New Capabilities

- `procedures-domain`: Modelos `Patient` e `Procedure` (com `client_uuid`, `surgeon`, `created_by`, auxiliar híbrido e restrição `end > start`, sem valores monetários nem fechamento de competência) e administração no `AtoMedAdminSite`.
- `pwa-auth-api`: API de autenticação por sessão com anti-lockout, distinção de indisponibilidade Kerberos (`503`), sessão longa renovável e bootstrap offline enxuto com busca online de pacientes respeitando a LGPD.
- `procedures-sync-api`: API REST de listagem com filtros em fuso local (`America/Bahia`), edição retroativa/exclusão com controle de permissão e sincronização em lote idempotente por `client_uuid`.

### Modified Capabilities

<!-- Nenhuma capability existente alterada; estende o sistema com novas capabilities de domínio e API. -->

## Impact

- **Código novo/alterado:** `config/api.py`, `config/urls.py`, `config/settings/base.py`, `apps/accounts/api.py` (ou `apps/accounts/schemas.py`), `apps/procedures/models.py`, `apps/procedures/admin.py`, `apps/procedures/services.py`, `apps/procedures/api.py`, `apps/procedures/schemas.py`, `apps/procedures/migrations/0002_*.py` e suíte `pytest`.
- **Dependências:** Utiliza `django-ninja` e `minikerberos` já instalados no `pyproject.toml`.
- **Compatibilidade:** Mantém intactos `/healthz`, `AtoMedAdminSite`, `KerberosBackend`, `LocalAccountBackend` e `ProcedureType`.
