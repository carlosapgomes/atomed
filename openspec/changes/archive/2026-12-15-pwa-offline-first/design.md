# Design

## Context

As Changes 1 e 2 entregaram o backend Django 5.2 + Django Ninja (`/api/auth/*`, `/api/bootstrap`, `/api/patients/search`, `/api/procedures`, `/api/sync/procedures`) e `AtoMedAdminSite`. Veja `proposal.md` para motivação e as specs em `specs/{pwa-shell-offline,pwa-auth-sync,procedures-pwa-ui}/spec.md` para os contratos comportamentais.

## Goals / Non-Goals

**Goals:**
- Construir o frontend SPA/PWA em `frontend/` (React 19 + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` + `Dexie.js`).
- Aplicar identidade visual institucional **Verde-Petróleo Clínico** (`#0F766E`) com modo claro padrão e modo escuro (plantão noturno).
- Garantir fluxo offline-first resiliente (inclusive em Safari/iOS) com fila Outbox por `client_uuid`, re-login sem perda de rascunhos e privacidade LGPD (limpeza no logout).
- Cobrir fluxos críticos com testes automatizados (`Vitest` + `@testing-library/react` + `fake-indexeddb`).

**Non-Goals:**
- Exportação de planilhas `.xlsx` e empacotamento do build estático no WhiteNoise/Django (Change 4).
- Alterações no backend Django (Change 2 já fornece todos os contratos de API).

## Decisions

### D1: Stack de Frontend e Integração Local (`frontend/`)
- **Decisão:** Criar projeto Vite em `frontend/` com:
  - Runtime: `react`, `react-dom`, `dexie`, `dexie-react-hooks`, `lucide-react` (ícones clínicos leves).
  - Build/Dev/Test: `typescript`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite` (ou Tailwind v3/v4 configurado com `darkMode: "class"`), `vite-plugin-pwa`, `vitest`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, `fake-indexeddb`, `eslint`.
  - `vite.config.ts`: proxy `/api` -> `http://127.0.0.1:8000` em dev; `VitePWA` com `registerType: "autoUpdate"`, manifest `name: "AtoMed"`, `short_name: "AtoMed"`, `theme_color: "#0F766E"`, `background_color: "#F8FAFC"`, ícones SVG/PNG com sigla `AM`, `navigateFallback: "/index.html"` e `navigateFallbackDenylist: [/^\/api\//, /^\/admin\//, /^\/healthz/]`.
  - Scripts obrigatórios em `frontend/package.json`: `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `test` (`vitest run`), `build` (`vite build`).
- **Alternativa considerada:** Background Sync API nativa do Service Worker; rejeitada como mecanismo principal porque Safari/iOS não oferece suporte confiável (`ADR-0001`).

### D2: Direção Estética Institucional (`frontend-design` — *Clinical Precision & Calm Utility*)
- **Decisão:** Interface hospitalar sóbria, de alta legibilidade, pensada para uso com uma mão no celular em corredores/centro cirúrgico e em plantão noturno:
  - **Paleta Verde-Petróleo Clínico:**
    - Claro (padrão): fundo `#F8FAFC`, cards `#FFFFFF`, bordas `#E2E8F0`, texto primário `#0F172A`, secundário `#475569`, primária `#0F766E`, hover/cabeçalho `#115E59`.
    - Escuro (`html.dark`, preferência do sistema + toggle manual salvo em `localStorage`): fundo `#0B1317`, cards `#132026`, bordas `#1E293B`, texto primário `#F1F5F9`, secundário `#94A3B8`, acento `#2DD4BF`, botão primário `#0D9488`.
  - **Semânticas de sync (sempre ícone + rótulo textual, nunca só cor):**
    - Sincronizado: `#15803D` (fundo suave `#DCFCE7` / dark `#052E16`).
    - Pendente offline: `#B45309` (fundo suave `#FEF3C7` / dark `#451A03`).
    - Erro de sync: `#B91C1C` (fundo suave `#FEE2E2` / dark `#450A0A`).
  - **Tipografia e ergonomia:** sans-serif limpa de sistema (`Inter`, `system-ui`, `sans-serif`), classe `tabular-nums` em prontuários, datas, horários e contadores; controles e botões com altura mínima `44px` (`min-h-11`); cabeçalho fixo compacto com pílula viva de conexão/pendências (`Online` / `Offline` / `X pendentes`) e botão de sincronização manual.

### D3: Schema IndexedDB (`frontend/src/db/atomedDb.ts`)
- **Decisão:** Banco `atomed_db` no `Dexie` com tabelas:
  - `procedureTypes`: `&id, code, short_name, name`
  - `doctors`: `&id, display_name`
  - `recentPatients`: `&id, registration_number, name`
  - `procedures`: `&id, client_uuid, procedure_start_datetime` (cache dos sincronizados)
  - `outbox`: `&client_uuid, status, createdAt` (`status: "pending" | "syncing" | "error"`, `payload: OutboxPayload`, `errorMessage?: string`, `createdAt: string`)
  - `meta`: `&key` (guarda `currentUser` e `lastBootstrapAt`)
- Função `clearAllLocalData()` limpa todas as tabelas em transação única no logout confirmado.

### D4: Cliente HTTP, Sessão Resiliente e Motor de Sync (`frontend/src/api/client.ts` e `frontend/src/sync/syncEngine.ts`)
- **Decisão:**
  - `apiClient`: usa `fetch` com `credentials: "include"`, lê cookie `csrftoken` e envia `X-CSRFToken` em `POST`/`PUT`/`DELETE` (chamando `GET /api/auth/csrf` antes do login ou se cookie ausente).
  - **Resiliência offline da sessão:** ao iniciar o app:
    1. Carrega `currentUser` do `meta` no IndexedDB para permitir uso imediato offline se o médico já estava logado.
    2. Se `navigator.onLine` (ou tentativa online): chama `GET /api/auth/me`. Se retornar `200`, atualiza `currentUser` e dispara `refreshBootstrap()` + `syncOutbox()`. Se retornar `401`, marca estado `needsRelogin = true` (abre modal/banner de re-login **sem limpar o IndexedDB nem o Outbox**). Se houver erro de rede (`TypeError`), permanece operando offline com os dados locais.
  - **Motor de sync (`syncOutbox`):**
    - Lock em memória (`isSyncing`) para evitar disparos concorrentes.
    - Coleta itens `outbox` com `status === "pending"` (e permite retentar `"error"` após edição ou clique explícito).
    - Envia para `POST /api/sync/procedures`:
      - Se `401`: volta itens para `"pending"` e aciona `onSessionExpired()` (re-login sem perda).
      - Para cada resultado: `"synced"` ou `"duplicate"` remove do `outbox` e atualiza lista sincronizada; `"error"` atualiza item no `outbox` com `status: "error"` e `errorMessage`.
    - Listeners globais em `window` (`online`) e `document` (`visibilitychange` quando `visibilityState === "visible"`), além de botão manual *"Sincronizar agora"*.

### D5: Formulário Rápido e Lista Unificada (`frontend/src/components/` e `frontend/src/utils/datetime.ts`)
- **Decisão:**
  - **Datas em `America/Bahia` (`-03:00`):** inputs de data e hora locais (`YYYY-MM-DD`, `HH:mm`) convertidos explicitamente com offset `-03:00` (ex.: `2026-12-14T22:30:00-03:00`) antes de salvar no Outbox/API, garantindo consistência com `ZoneInfo("America/Bahia")` do backend independente do fuso configurado no aparelho.
  - **Defaults ágeis:** `surgeon_id` inicia no médico logado (podendo selecionar outro médico ativo); busca incremental no catálogo local `procedureTypes` por `code`, `short_name` ou `name`; campo **Auxiliar** com alternância limpa entre médico cadastrado (`auxiliary_user_id`) e texto livre (`auxiliary_name`); autocomplete local em `recentPatients` complementado por `GET /api/patients/search` com debounce (300ms) quando online.
  - **Lista unificada:** `useLiveQuery` combina `outbox` (pendentes/erro no topo com badge de status e ação rápida de corrigir/excluir) + `procedures` sincronizados (filtráveis por período `start_date`/`end_date`, com edição retroativa e exclusão quando online e autorizado).

## Risks / Trade-offs

- **Device com relógio em outro fuso horário:** → Serialização explícita com offset `-03:00` (`America/Bahia`) evita desvio entre celular e servidor.
- **Disparo simultâneo de `online` + `visibilitychange` + clique manual:** → Mutex em memória (`inFlightSyncPromise`) garante que apenas um lote rode por vez; mesmo em caso extremo de concorrência, `client_uuid` garante idempotência no backend.
- **Médico faz logout com itens pendentes:** → Modal de confirmação exibe contagem exata de itens não sincronizados antes de limpar o IndexedDB.
