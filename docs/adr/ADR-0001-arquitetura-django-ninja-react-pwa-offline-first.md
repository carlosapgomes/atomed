# ADR-0001: Arquitetura Django + Django Ninja + React PWA Offline-First

## Status

Accepted — 2026-12-14

## Contexto

O AtoMed precisa de um painel administrativo embarcado (gestão de usuários e catálogo de procedimentos), integração nativa em Python com Kerberos do hospital, e um frontend capaz de operar de forma confiável em ambiente hospitalar com cobertura heterogênea de Wi-Fi e 3G/4G. Um frontend puramente Django SSR dificulta a escrita offline, a manutenção de estado local no navegador e o controle de sincronização em dispositivos iOS e Android.

## Decisão

1. **Backend monolítico em Django 5.2 LTS + Django Ninja:**
   - O Django fornece ORM, migrations, Django Admin (`/admin`), autenticação e geração de relatórios `.xlsx`.
   - O Django Ninja expõe a API JSON tipada para o PWA, incluindo o endpoint idempotente de sincronização (`POST /api/sync/procedures/`).
2. **Frontend SPA PWA em React 19 + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` + `Dexie.js`:**
   - `vite-plugin-pwa` (Workbox) gerencia precache do app shell e versionamento do Service Worker.
   - `Dexie.js` (`dexie-react-hooks`) persiste cache local e fila **Outbox** no IndexedDB com reatividade via `useLiveQuery`.
   - Build estático gerado no CI/imagem Docker e servido pelo próprio container Django via **WhiteNoise** — sem runtime Node.js em produção.
3. **Estratégia Offline-First (Outbox + `client_uuid`):**
   - Cada procedimento criado offline recebe um `client_uuid` (UUID v4) gerado no cliente, garantindo idempotência no backend em caso de queda de rede ou retry.
   - Como o Safari/iOS não suporta Background Sync de forma confiável, a sincronização dispara em eventos `online`, ao abrir/focar o app e por botão manual ("Sincronizar agora"), exibindo indicador explícito de pendências.
   - Cache local restrito por privacidade (LGPD): apenas `ProcedureType` ativos, lista enxuta de médicos ativos e pacientes recentes dos procedimentos do próprio médico; logout avisa sobre pendências e limpa o IndexedDB.
4. **Identidade visual (Verde-Petróleo Clínico):**
   - Nome `AtoMed`, `short_name: "AtoMed"`, sigla do ícone `AM`.
   - Primária `#0F766E` (hover/cabeçalho `#115E59`), fundo claro `#F8FAFC` / cards `#FFFFFF` / texto `#0F172A`.
   - Modo escuro (preferência do sistema + alternância manual): fundo `#0B1317`, cards `#132026`, acento `#2DD4BF` / botão `#0D9488`.
   - Semânticas de sincronização: Sincronizado `#15803D`, Pendente offline `#B45309`, Erro `#B91C1C`.

## Alternativas Consideradas

1. **Django SSR + Alpine.js + Service Worker manual:** rejeitada pela fragilidade de navegação offline entre páginas SSR e maior custo de testes da fila Outbox.
2. **Sync engine dedicado (PowerSync / ElectricSQL / CRDT):** rejeitada por complexidade operacional excessiva para um domínio append-mostly por médico e sem infraestrutura extra no servidor Eon.
3. **Vue / Svelte no frontend:** viáveis, porém React + TypeScript + `dexie-react-hooks` + Vitest oferece maior previsibilidade de manutenção e testes de IndexedDB (`fake-indexeddb`).

## Consequências

- Mantém **1 único container de aplicação** em produção (Django + WhiteNoise + arquivos estáticos do Vite).
- Fronteira clara e tipada entre API (Django Ninja) e cliente PWA (TypeScript).
- Exige manter pipelines de validação distintos para Python (`ruff`, `mypy`, `pytest`) e TypeScript (`typecheck`, `lint`, `vitest`, `build`).
