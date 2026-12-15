# Proposal

## Why

Com o backend Django, autenticação Kerberos e API de sincronização idempotente concluídos nas Changes 1 e 2, o AtoMed precisa do cliente PWA Offline-First para que os médicos registrem e editem procedimentos de qualquer setor do hospital (com cobertura intermitente de Wi-Fi ou 3G/4G) com sincronização automática confiável ao recuperar sinal.

## What Changes

- Criação da aplicação frontend em `frontend/` com React 19, TypeScript, Vite, Tailwind CSS, `vite-plugin-pwa` (Workbox) e `Dexie.js` (`dexie-react-hooks`).
- Configuração do manifest PWA instalável (`AtoMed`, `short_name: "AtoMed"`, sigla `AM`, cor `#0F766E`), Service Worker de precache e tema institucional **Verde-Petróleo Clínico** com suporte a modo claro padrão e modo escuro (plantão noturno).
- Implementação da camada IndexedDB (`Dexie`) para cache restrito (`ProcedureType` ativos, médicos ativos, pacientes recentes do próprio médico), procedimentos sincronizados e fila Outbox (`client_uuid` v4).
- Implementação do fluxo de autenticação resiliente offline (`401`/`503`), re-login transparente sem perda da fila Outbox, logout com aviso de pendências e limpeza completa do IndexedDB, e motor de sincronização automática (`online`, `visibilitychange` e botão manual).
- Criação da interface clínica mobile-first (*Clinical Precision & Calm Utility*) com formulário rápido de procedimento (busca local de tipos, autocomplete de pacientes recentes + busca online, seleção de cirurgião e auxiliar híbrido, validação `end > start` no fuso `America/Bahia`) e lista unificada com edição/exclusão retroativa.
- **Fora de escopo:** Geração/download de planilhas `.xlsx`, empacotamento do build estático no WhiteNoise/Django e `docker-compose.prod.yml` (Change 4).

## Capabilities

### New Capabilities

- `pwa-shell-offline`: Aplicação SPA/PWA instalável, tema institucional Verde-Petróleo Clínico (claro/escuro), armazenamento IndexedDB e cliente HTTP tipado com CSRF.
- `pwa-auth-sync`: Autenticação Kerberos/local no PWA, operação offline com sessão prévia, re-login sem perda de rascunhos, logout com limpeza de dados locais, cache LGPD e sincronização idempotente.
- `procedures-pwa-ui`: Interface mobile-first para registro rápido offline/online de procedimentos, autocomplete de pacientes recentes, lista unificada de pendentes/sincronizados e edição/exclusão retroativa.

### Modified Capabilities

<!-- Nenhuma capability backend existente alterada; consome integralmente as APIs da Change 2. -->

## Impact

- **Código novo:** diretório `frontend/` (`package.json`, `tsconfig.json`, `vite.config.ts`, `src/`, `public/`, `tests/`), `.gitignore` atualizado para `frontend/node_modules/` e `frontend/dist/`.
- **Quality gate:** `npm run typecheck && npm run lint && npm test && npm run build` (Vitest + `@testing-library/react` + `fake-indexeddb`).
- **Backend:** nenhuma alteração necessária nas APIs existentes da Change 2 (`/api/auth/*`, `/api/bootstrap`, `/api/patients/search`, `/api/procedures`, `/api/sync/procedures`).
