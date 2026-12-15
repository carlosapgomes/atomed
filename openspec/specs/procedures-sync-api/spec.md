# procedures-sync-api Specification

## Purpose

Fornece a API JSON para listagem em fuso local, edição retroativa, exclusão controlada e sincronização em lote idempotente por `client_uuid` de procedimentos médicos.

## Requirements

### Requirement: Sincronização em lote idempotente por client_uuid
O sistema SHALL expor `POST /api/sync/procedures` aceitando uma lista de lançamentos com `client_uuid`, processando cada item em transação isolada e retornando resultado individual (`synced`, `duplicate` ou `error`) sem abortar o restante do lote diante de falha em um item.

#### Scenario: Reenvio do mesmo client_uuid não duplica procedimento
- **WHEN** um cliente envia um procedimento com `client_uuid` já persistido anteriormente
- **THEN** o sistema não cria novo registro e retorna `status: "duplicate"` com o identificador do procedimento existente

#### Scenario: Erro de validação em um item não impede outros itens do lote
- **WHEN** um lote contém um item válido e um item com `procedure_end_datetime` anterior ao início
- **THEN** o item válido é persistido (`synced`) e o item inválido retorna `status: "error"` com mensagem descritiva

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
