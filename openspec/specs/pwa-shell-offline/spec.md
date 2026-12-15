# pwa-shell-offline Specification

## Purpose

Fornece a estrutura SPA/PWA instalável do AtoMed com Service Worker de precache, identidade visual Verde-Petróleo Clínico (modos claro e escuro), armazenamento local em IndexedDB e cliente HTTP tipado com suporte a CSRF.

## Requirements

### Requirement: Aplicação PWA instalável com tema institucional claro e escuro
O sistema SHALL disponibilizar uma aplicação PWA instalável com nome `AtoMed`, nome curto `AtoMed`, sigla `AM` nos ícones, cor de tema `#0F766E` e suporte a modo claro padrão e modo escuro selecionável manualmente com persistência local.

#### Scenario: Alternância manual entre modo claro e modo escuro
- **WHEN** o usuário aciona o controle de tema para alternar entre modo claro e modo escuro
- **THEN** a interface aplica imediatamente a paleta correspondente e preserva a preferência escolhida ao recarregar a aplicação

### Requirement: Precache do app shell para abertura sem conexão
O sistema SHALL configurar Service Worker para armazenar em cache os ativos estáticos da aplicação, permitindo que o médico abra e opere o PWA mesmo sem conectividade com a rede.

#### Scenario: Abertura do PWA em modo offline
- **WHEN** o dispositivo está sem conexão à internet e o usuário abre o aplicativo previamente carregado
- **THEN** os arquivos da aplicação carregam a partir do cache local sem tela de erro do navegador

### Requirement: Armazenamento local IndexedDB para catálogo e fila Outbox
O sistema SHALL manter armazenamento local estruturado em IndexedDB para tipos de procedimento ativos, médicos ativos, pacientes recentes do próprio médico, procedimentos sincronizados e fila Outbox com `client_uuid` (UUID v4).

#### Scenario: Persistência local da fila Outbox entre recarregamentos
- **WHEN** um lançamento é enfileirado offline e o usuário fecha e reabre o aplicativo ainda sem sinal
- **THEN** o lançamento permanece salvo no IndexedDB com o mesmo `client_uuid` até ser sincronizado
