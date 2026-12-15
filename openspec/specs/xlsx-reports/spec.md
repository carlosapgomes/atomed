# xlsx-reports Specification

## Purpose

Entrega a geração e download de planilhas Excel (`.xlsx`) individuais e gerenciais no layout validado pelo faturamento, respeitando o fuso horário local e sem colunas de valores monetários.

## Requirements

### Requirement: Relatório individual em .xlsx para médicos
O sistema SHALL gerar arquivo `.xlsx` individual contendo a aba `Procedimentos` com as colunas `Data`, `Cirurgião`, `CRM`, `Auxiliar`, `Especialidade`, `Turno` (`SD` entre 07:00 e 18:59 no fuso `America/Bahia`, `SN` nos demais horários), `Registro`, `Paciente`, `Procedimento`, `Código`, `Início`, `Término` e `Notas`, sem qualquer coluna de valor monetário.

#### Scenario: Turno e colunas do relatório individual
- **WHEN** um médico gera o relatório individual contendo procedimentos às 10:00 e às 22:30 no fuso `America/Bahia`
- **THEN** a planilha contém a aba `Procedimentos` com as 13 colunas esperadas, turno `SD` para 10:00, turno `SN` para 22:30 e nenhuma coluna monetária

### Requirement: Relatório gerencial consolidado em .xlsx para faturamento
O sistema SHALL gerar arquivo `.xlsx` gerencial para administradores (`is_staff`) ou chefes da equipe (`is_team_lead`) contendo a aba `Resumo` (colunas `Cirurgião` e `Procedimentos` + linha `TOTAL`), a aba `Detalhes` (lista consolidada) e uma aba individual por cirurgião (nome limitado a 31 caracteres e sem caracteres inválidos), sem colunas de valor monetário.

#### Scenario: Planilha gerencial com múltiplas abas sem valores monetários
- **WHEN** um administrador ou chefe da equipe gera o relatório gerencial para um mês com procedimentos de dois cirurgiões
- **THEN** o workbook possui as abas `Resumo`, `Detalhes` e uma aba para cada cirurgião, totalizando corretamente as contagens sem colunas de `R$`

### Requirement: Endpoint autenticado e controle de acesso para exportação
O sistema SHALL expor `GET /api/reports/procedures.xlsx` exigindo autenticação, aceitando filtro por mês (`month=YYYY-MM`) ou período (`start_date`/`end_date`) e parâmetro `scope` (`mine` ou `all`), recusando `scope=all` para usuários sem `is_staff` nem `is_team_lead` com HTTP `403`.

#### Scenario: Médico comum não pode exportar relatório gerencial de toda a equipe
- **WHEN** um médico sem `is_staff` nem `is_team_lead` solicita `GET /api/reports/procedures.xlsx?scope=all`
- **THEN** o sistema recusa a requisição com HTTP `403`

#### Scenario: Chefe da equipe exporta relatório gerencial consolidado
- **WHEN** um médico com `is_team_lead=True` e `is_staff=False` solicita `GET /api/reports/procedures.xlsx?scope=all`
- **THEN** o sistema retorna HTTP `200` com a planilha gerencial consolidada de toda a equipe

### Requirement: Ação de exportação no PWA (online) e no Django Admin
O sistema SHALL oferecer fluxo de download de `.xlsx` no PWA (desabilitado com aviso quando offline e exibindo opção gerencial apenas para `is_staff` ou `is_team_lead`) e ação de exportação no painel administrativo restrita a `is_staff`.

#### Scenario: Exportação no PWA exige conectividade
- **WHEN** o usuário abre a opção de exportação no PWA estando sem conexão
- **THEN** o download fica bloqueado com aviso explícito informando necessidade de conexão com a internet

#### Scenario: Opção gerencial visível no PWA para chefe da equipe
- **WHEN** um usuário com `is_team_lead=True` e `is_staff=False` abre o modal de exportação no PWA estando online
- **THEN** o modal exibe a opção de exportar o relatório gerencial de toda a equipe
