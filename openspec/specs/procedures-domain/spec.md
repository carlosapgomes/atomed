# procedures-domain Specification

## Purpose

Define o modelo de domínio para pacientes e procedimentos médicos realizados, suportando identificador idempotente de cliente, lançamento por terceiros, auxiliar híbrido, ausência de valores monetários e edição retroativa liberada.

## Requirements

### Requirement: Cadastro de paciente por prontuário único normalizado
O sistema SHALL manter registros de pacientes com nome e número de prontuário (`registration_number`) único normalizado sem espaços nas extremidades.

#### Scenario: Reaproveitamento de paciente pelo mesmo prontuário
- **WHEN** dois lançamentos informam o mesmo `registration_number` (inclusive com espaços extras nas bordas)
- **THEN** o sistema normaliza o prontuário e vincula ambos os procedimentos ao mesmo registro de paciente sem duplicá-lo

### Requirement: Registro de procedimento com client_uuid e horários válidos
O sistema SHALL armazenar cada procedimento com `client_uuid` (UUID v4 único), vínculo ao tipo de procedimento, paciente, cirurgião executante (`surgeon`), autor do lançamento (`created_by`) e datetimes aware de início e término, rejeitando registros em que o término não seja posterior ao início.

#### Scenario: Rejeição de intervalo horário inválido
- **WHEN** um procedimento é submetido com horário de término igual ou anterior ao horário de início
- **THEN** o sistema recusa a persistência com erro de validação

### Requirement: Auxiliar híbrido e lançamento em nome de outro cirurgião
O sistema SHALL permitir que o autor do lançamento (`created_by`) registre procedimentos cujo cirurgião executante (`surgeon`) seja outro médico cadastrado ativo, e SHALL aceitar auxiliar informado como médico cadastrado ou como texto livre.

#### Scenario: Lançamento para outro cirurgião com auxiliar em texto livre
- **WHEN** um médico autenticado registra um procedimento selecionando outro médico ativo como `surgeon` e informando um nome em texto livre para o auxiliar
- **THEN** o sistema persiste `created_by` igual ao autor, `surgeon` igual ao executante selecionado e preserva o texto livre do auxiliar

### Requirement: Ausência de valores monetários e de fechamento de competência
O sistema SHALL operar sem campos de valor monetário (`reimbursement_value`) e sem bloqueio por fechamento mensal de competência, permitindo lançamentos e edições retroativas em qualquer data passada.

#### Scenario: Edição retroativa de procedimento de mês anterior
- **WHEN** um lançamento ou edição altera dados de um procedimento realizado em mês anterior
- **THEN** o sistema persiste a alteração normalmente sem bloqueio de competência
