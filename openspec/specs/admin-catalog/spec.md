# admin-catalog Specification

## Purpose

Disponibiliza o painel administrativo institucional do AtoMed com identidade visual própria, bloqueio de autoatendimento de senha, gestão de usuários AD/locais e catálogo de tipos de procedimentos sem valores monetários.

## Requirements

### Requirement: Painel administrativo com identidade visual institucional
O sistema SHALL customizar o painel administrativo com o título institucional do AtoMed, aplicar a paleta Verde-Petróleo Clínico (`#0F766E` / `#115E59`) e aplicar proteção anti-lockout no formulário de login administrativo.

#### Scenario: Login administrativo com proteção anti-lockout
- **WHEN** um usuário excede o limite de falhas de login na rota administrativa
- **THEN** o painel administrativo recusa novas tentativas temporariamente com mensagem genérica sem revelar detalhes internos

### Requirement: Remoção completa de rotas e links de troca de senha
O sistema SHALL remover todas as rotas de troca e definição de senha do painel administrativo (`password_change`, `password_change_done` e alteração de senha por usuário), bem como remover links e botões de alteração de senha nos templates e formulários de edição de usuário.

#### Scenario: Rotas de troca de senha indisponíveis no painel administrativo
- **WHEN** um administrador autenticado acessa a rota de troca de senha ou visualiza a edição de um usuário
- **THEN** a rota de troca de senha não é resolvida (`NoReverseMatch` / HTTP 404) e o formulário exibe apenas o aviso de gestão externa de senha

### Requirement: Gestão administrativa de usuários com ad_upn
O sistema SHALL permitir o provisionamento e edição de usuários no painel administrativo com `username`, `ad_upn`, `professional_registration_number`, `department`, `account_status` e permissões, invalidando automaticamente a senha local sempre que `ad_upn` estiver preenchido.

#### Scenario: Usuário com ad_upn salvo com senha local inutilizada
- **WHEN** um administrador salva um usuário com `ad_upn` preenchido no painel administrativo
- **THEN** a conta é gravada sem senha local utilizável

### Requirement: Catálogo de tipos de procedimentos sem valores monetários
O sistema SHALL manter um catálogo administrativo de tipos de procedimento contendo `name`, `short_name` e `code` únicos, `description` opcional e indicador `is_active`, sem qualquer campo de valor monetário (`reimbursement_value`), com busca e filtro por status ativo.

#### Scenario: Cadastro e inativação de tipo de procedimento no painel administrativo
- **WHEN** um administrador cria um tipo de procedimento com nome, nome curto e código únicos e depois altera `is_active` para falso
- **THEN** o registro é persistido sem campos monetários e permanece filtrável por status no painel administrativo
