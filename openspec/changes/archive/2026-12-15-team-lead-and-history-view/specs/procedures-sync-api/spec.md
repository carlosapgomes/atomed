# Spec Delta

## MODIFIED Requirements

### Requirement: Listagem de procedimentos com filtro por período no fuso local
O sistema SHALL expor `GET /api/procedures` retornando os procedimentos em que o usuário autenticado é `surgeon` ou `created_by` (ou todos para `is_staff` ou `is_team_lead`), filtráveis por `start_date`, `end_date` (no fuso horário `America/Bahia`) e `surgeon_id` opcional.

#### Scenario: Procedimento entre 21h e 23h59 locais respeita data local
- **WHEN** um procedimento inicia às 22:30 no fuso `America/Bahia` (01:30 UTC do dia seguinte) e o usuário filtra pela data local correspondente
- **THEN** o sistema inclui o procedimento no resultado da data local correta

#### Scenario: Chefe da equipe lista e filtra procedimentos de outro cirurgião
- **WHEN** um usuário com `is_team_lead=True` e `is_staff=False` consulta `GET /api/procedures?surgeon_id=<id>`
- **THEN** o sistema retorna os procedimentos daquele cirurgião mesmo sem vínculo direto de autoria

### Requirement: Edição retroativa e exclusão com controle de permissão
O sistema SHALL expor `PUT /api/procedures/{id}` e `DELETE /api/procedures/{id}` permitindo edição retroativa e exclusão apenas pelo autor (`created_by`), pelo cirurgião executante (`surgeon`), por chefe da equipe (`is_team_lead`) ou por administrador (`is_staff`), recusando terceiros com HTTP `403`, e SHALL manter o painel `/admin/` inacessível para `is_team_lead` sem `is_staff`.

#### Scenario: Terceiro sem vínculo não pode editar ou excluir procedimento
- **WHEN** um médico que não é `created_by`, `surgeon`, `is_team_lead` nem `is_staff` envia `PUT` ou `DELETE` para um procedimento
- **THEN** o sistema recusa a operação com HTTP `403`

#### Scenario: Chefe da equipe edita e exclui procedimento de outro médico sem acessar /admin/
- **WHEN** um usuário com `is_team_lead=True` e `is_staff=False` envia `PUT` ou `DELETE` para procedimento de outro cirurgião ou tenta acessar `/admin/`
- **THEN** a operação na API é permitida (`200`) e o acesso ao `/admin/` é recusado
