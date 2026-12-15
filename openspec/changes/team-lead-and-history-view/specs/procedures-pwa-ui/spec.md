# Spec Delta

## MODIFIED Requirements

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
