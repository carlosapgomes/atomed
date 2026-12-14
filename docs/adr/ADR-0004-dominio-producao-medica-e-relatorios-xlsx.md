# ADR-0004: Domínio de Produção Médica e Relatórios `.xlsx`

## Status

Accepted — 2026-12-14

## Contexto

O AtoMed substitui o sistema legado AssistDoc (`/projects/dev/assistdoc`), mantendo o núcleo de entidades e o layout de planilhas `.xlsx` já validados pelo setor de faturamento, mas incorporando ajustes explícitos de regra de negócio: remoção de valores monetários no sistema, flexibilidade no campo de auxiliar, ausência de fechamento de competência e possibilidade de lançamento em nome de outro cirurgião.

## Decisão

1. **Modelo de domínio:**
   - **`User`:** `username` (string normalizada, única), `ad_upn` (opcional), `display_name`, `professional_registration_number` (CRM), `department` (especialidade), `account_status` (`active` / `blocked`).
   - **`ProcedureType`:** `name` (único), `short_name` (único), `code` (único), `description`, `is_active` (permite inativar procedimentos no catálogo sem quebrar histórico). **Não possui `reimbursement_value`** (valores variam por procedimento e ao longo do ano e são conferidos no faturamento).
   - **`Patient`:** `name`, `registration_number` (prontuário único).
   - **`Procedure`:** `client_uuid` (UUID v4 único), `procedure_type` (`PROTECT`), `patient` (`PROTECT`), `surgeon` (FK `User` — executante, podendo ser diferente do usuário logado), `auxiliary_user` (FK opcional `User`, `SET_NULL`) e `auxiliary_name` (texto livre opcional), `procedure_start_datetime` e `procedure_end_datetime` (`aware`, validação `end > start`), `notes`, `created_by` (FK `User`), `created_at`, `updated_at`.
2. **Ausência intencional de fechamento de competência:**
   - Não há bloqueio mensal/competência; lançamentos e edições retroativas permanecem liberados para médicos e administradores, pois a conferência é manual pelo faturamento.
3. **Formato dos relatórios Excel (`.xlsx` via `openpyxl`):**
   - **Relatório individual (médico):** aba `Procedimentos` com colunas `Data`, `Cirurgião`, `CRM`, `Auxiliar`, `Especialidade`, `Turno` (`SD` para 07:00–18:59 e `SN` para demais horários), `Registro`, `Paciente`, `Procedimento`, `Código`, `Início`, `Término`, `Notas`.
   - **Relatório gerencial (admin/faturamento):**
     - Aba `Resumo`: `Cirurgião`, `Procedimentos` (contagem) e linha `TOTAL` *(sem coluna `Valor Total (R$)`)*.
     - Aba `Detalhes`: lista consolidada dos procedimentos *(sem coluna `Valor (R$)`)*.
     - Uma aba por cirurgião (nome truncado ao limite de 31 caracteres do Excel), seguindo o formato da planilha individual com contagem total.
   - Consultas de período utilizam sempre datetimes aware no fuso local (`timezone.localdate()` / bounds locais), corrigindo a fragilidade de datas do AssistDoc.

## Alternativas Consideradas

1. **Manter `reimbursement_value` com snapshot por procedimento:** rejeitada porque os valores variam por procedimento e ao longo do ano fora do controle do app e não devem ser mantidos no AtoMed.
2. **Adicionar fechamento de competência mensal:** rejeitada porque médicos lançam retroativamente e o faturamento confere os relatórios manualmente.

## Consequências

- Modelo enxuto, sem manutenção de tabelas de preços no app.
- Compatibilidade direta com o fluxo de conferência atual do faturamento.
- Relatórios `.xlsx` continuam sendo gerados no servidor (operação online).
