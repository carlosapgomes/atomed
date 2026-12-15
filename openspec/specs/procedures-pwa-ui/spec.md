# procedures-pwa-ui Specification

## Purpose

Entrega a interface clínica mobile-first para lançamento rápido de procedimentos offline/online, autocomplete de pacientes recentes, acompanhamento do status de sincronização e edição ou exclusão retroativa sem travas de competência.

## Requirements

### Requirement: Formulário rápido de lançamento de procedimento offline e online
O sistema SHALL permitir registrar um procedimento selecionando tipo de procedimento ativo (com busca local por nome, nome curto ou código), paciente (nome e prontuário), cirurgião executante (padrão = médico logado, podendo escolher outro médico ativo), auxiliar (médico cadastrado ou texto livre), início/término com validação `término > início` e observações opcionais, sem campos de valor monetário.

#### Scenario: Lançamento offline salvo na fila Outbox
- **WHEN** o médico preenche os dados válidos sem conexão e envia o formulário
- **THEN** o sistema gera um `client_uuid` v4, grava o item na fila Outbox local e exibe o lançamento imediatamente na lista com badge "Pendente offline"

### Requirement: Autocomplete de pacientes recentes e busca online
O sistema SHALL sugerir pacientes recentes do próprio médico a partir do cache local ao digitar nome ou prontuário e SHALL complementar com busca online (`GET /api/patients/search`) quando houver conectividade.

#### Scenario: Seleção de paciente sugerido offline preenche nome e prontuário
- **WHEN** o médico digita parte do nome ou prontuário de um paciente recente sem conexão
- **THEN** o sistema exibe sugestões locais e, ao selecionar uma delas, preenche automaticamente nome e prontuário no formulário

### Requirement: Lista unificada com status de sincronização e filtros
O sistema SHALL organizar o PWA em duas abas para todos os usuários: `Lançar` (exibindo o formulário, todos os itens pendentes/com erro do Outbox e apenas os procedimentos sincronizados do dia atual em `America/Bahia`) e `Histórico` (exibindo todos os lançamentos visíveis ao perfil com filtro de mês/período, busca, paginação incremental de 20 itens e filtro por cirurgião para `is_team_lead` ou `is_staff`).

#### Scenario: Pendente local e sincronizado aparecem juntos com status distinto
- **WHEN** existem itens no Outbox local e procedimentos já sincronizados no servidor
- **THEN** a lista exibe os itens pendentes em destaque acima ou claramente identificados ao lado dos sincronizados

#### Scenario: Aba Lançar mostra apenas pendências do Outbox e procedimentos de hoje
- **WHEN** existem itens no Outbox, procedimentos sincronizados de hoje e procedimentos sincronizados de dias anteriores
- **THEN** a aba `Lançar` exibe os itens do Outbox e apenas os sincronizados de hoje, oferecendo atalho para a aba `Histórico`

#### Scenario: Aba Histórico pagina em blocos de 20 itens e exibe filtro de cirurgião ao chefe da equipe
- **WHEN** um chefe da equipe (`is_team_lead=True`) ou administrador abre a aba `Histórico` com mais de 20 procedimentos no período
- **THEN** o sistema exibe filtro por cirurgião, aplica filtro padrão no mês atual, mostra os primeiros 20 registros e permite carregar os próximos blocos

### Requirement: Edição retroativa e exclusão de procedimentos
O sistema SHALL permitir editar retroativamente ou excluir procedimentos pendentes no Outbox (localmente) e procedimentos já sincronizados no servidor (quando online e autorizado), sem bloqueio por fechamento de competência.

#### Scenario: Edição de item pendente com erro no Outbox permite reenvio
- **WHEN** o médico corrige um item marcado com erro no Outbox e salva
- **THEN** o item retorna ao estado pendente e é reenviado na próxima tentativa de sincronização
