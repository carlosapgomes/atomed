# pwa-auth-api Specification

## Purpose

Disponibiliza a API JSON de autenticação por sessão para o PWA, com proteção anti-lockout, sessão longa renovável e endpoint de bootstrap offline restrito segundo diretrizes de privacidade (LGPD).

## Requirements

### Requirement: Autenticação por sessão e proteção anti-lockout na API
O sistema SHALL expor endpoints de ciclo de sessão (`/api/auth/csrf`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`), aplicando anti-lockout antes de consultar os backends e retornando HTTP `503` quando o serviço Kerberos estiver indisponível ou HTTP `401` genérico em credenciais inválidas ou bloqueio temporário.

#### Scenario: Login válido na API retorna perfil do médico
- **WHEN** um usuário ativo informa `username` e senha válidos em `POST /api/auth/login`
- **THEN** o sistema cria sessão autenticada por cookie e retorna os dados básicos do usuário (`id`, `username`, `display_name`, CRM, especialidade, `is_staff`)

#### Scenario: Indisponibilidade do Active Directory retorna HTTP 503
- **WHEN** os controladores de domínio Kerberos estão inacessíveis durante `POST /api/auth/login`
- **THEN** o sistema responde com HTTP `503` indicando indisponibilidade temporária sem contar falha no anti-lockout

### Requirement: Sessão longa renovável para uso intermitente
O sistema SHALL manter sessão autenticada de longa duração configurável (padrão de 30 dias) e renovar sua expiração a cada requisição autenticada online.

#### Scenario: Consulta de sessão autenticada renova validade
- **WHEN** um cliente autenticado chama `GET /api/auth/me`
- **THEN** o sistema retorna HTTP `200` com os dados do usuário e estende a validade da sessão

### Requirement: Bootstrap offline restrito por privacidade (LGPD)
O sistema SHALL expor `GET /api/bootstrap` para usuários autenticados retornando apenas tipos de procedimento ativos, lista enxuta de médicos ativos e pacientes recentes vinculados aos procedimentos do próprio usuário (limitado aos 100 mais recentes), nunca expondo a base completa de pacientes do hospital.

#### Scenario: Bootstrap não vaza pacientes de outros médicos
- **WHEN** um médico autenticado solicita `GET /api/bootstrap`
- **THEN** a lista `recent_patients` contém exclusivamente pacientes de procedimentos em que o médico é `surgeon` ou `created_by`

### Requirement: Busca online limitada de pacientes
O sistema SHALL expor `GET /api/patients/search` para usuários autenticados retornando no máximo 10 pacientes correspondentes ao termo informado por nome ou prontuário.

#### Scenario: Busca por prontuário ou nome com limite de resultados
- **WHEN** um usuário autenticado consulta `GET /api/patients/search?q=<termo>`
- **THEN** o sistema retorna até 10 pacientes correspondentes e recusa acesso não autenticado com HTTP `401`
