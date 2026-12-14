# kerberos-auth Specification

## Purpose

Garante a autenticação institucional dos médicos via Active Directory (Kerberos) com identificador de login flexível, proteção contra bloqueio de contas no AD e identidade administrativa local permanente.

## Requirements

### Requirement: Identidade de usuário com login string flexível sem validador de CPF
O sistema SHALL armazenar `username` como string única normalizada (`strip` e minúsculas) sem impor validação de formato de CPF, aceitando tanto CPF quanto identificadores no formato `nome.sobrenome`, além de `ad_upn` opcional (`usuario@dominio`), CRM, especialidade e status da conta (`active` ou `blocked`).

#### Scenario: Cadastro e busca com username alfabético ou numérico
- **WHEN** usuários são cadastrados com `username` no formato `nome.sobrenome` ou como sequência numérica de CPF com espaços ou maiúsculas
- **THEN** o sistema aceita ambos os formatos e normaliza o identificador para minúsculas sem espaços nas extremidades

### Requirement: Autenticação institucional via Kerberos AS-REQ sem retenção de credenciais
O sistema SHALL autenticar usuários que possuem `ad_upn` exclusivamente contra o serviço Kerberos do Active Directory via AS-REQ, descartando o ticket imediatamente após validar a senha e nunca recorrendo à senha local para esses usuários.

#### Scenario: Login bem-sucedido de médico provisionado no AD
- **WHEN** um usuário ativo com `ad_upn` informa `username` e senha válidos no Active Directory
- **THEN** o sistema autentica o usuário após validação bem-sucedida no KDC e não retém senha nem cache de ticket em disco

#### Scenario: Conta bloqueada não gera tráfego Kerberos
- **WHEN** um usuário com `account_status` igual a `blocked` tenta autenticar
- **THEN** o sistema recusa a autenticação imediatamente antes de consultar qualquer controlador de domínio

### Requirement: Failover restrito a erros de transporte e retentativa TCP
O sistema SHALL avançar para o próximo controlador de domínio configurado apenas diante de erros de transporte ou indisponibilidade do KDC, interrompendo imediatamente em códigos definitivos de autenticação do protocolo e repetindo via TCP no mesmo KDC quando receber erro de resposta grande (`KRB-ERROR 52`).

#### Scenario: Erro definitivo de senha não repete em outro controlador
- **WHEN** o primeiro controlador de domínio retorna código definitivo de credencial inválida ou conta revogada
- **THEN** o sistema encerra a tentativa sem reenviar a senha para os demais controladores de domínio

#### Scenario: Falha de transporte aciona o próximo controlador
- **WHEN** o primeiro controlador de domínio falha por timeout ou erro de conexão
- **THEN** o sistema tenta a validação no próximo controlador de domínio configurado

### Requirement: Identidade administrativa local permanente
O sistema SHALL autenticar localmente apenas superusuários ativos sem `ad_upn`, recusando autenticação local para usuários comuns sem `ad_upn` e para qualquer usuário com `ad_upn` preenchido, em qualquer ambiente.

#### Scenario: Superusuário local sem ad_upn acessa o sistema
- **WHEN** um superusuário ativo sem `ad_upn` informa sua senha local válida
- **THEN** o sistema autentica o superusuário sem consultar o Active Directory

#### Scenario: Usuário comum sem ad_upn é recusado
- **WHEN** um usuário não-superusuário sem `ad_upn` tenta autenticar com senha local
- **THEN** o sistema recusa a autenticação

### Requirement: Proteção anti-lockout local antes do KDC
O sistema SHALL contabilizar falhas consecutivas de autenticação por `username` normalizado e por par IP+`username` em cache compartilhado, bloqueando temporariamente novas tentativas antes de consultar o KDC ou o backend local quando o limite configurado for atingido.

#### Scenario: Bloqueio temporário após exceder tentativas
- **WHEN** um mesmo `username` ou par IP+`username` acumula falhas até o limite configurado dentro da janela de tempo
- **THEN** tentativas subsequentes são recusadas localmente sem gerar tráfego para os controladores de domínio até o fim do período de bloqueio

### Requirement: Comandos operacionais de diagnóstico e bootstrap
O sistema SHALL disponibilizar comandos administrativos para verificar a conectividade Kerberos contra os controladores configurados (`ad_check`) e criar ou atualizar de forma idempotente o superusuário local inicial (`seed_admin`).

#### Scenario: Bootstrap idempotente do administrador local
- **WHEN** o comando `seed_admin` é executado repetidamente com os mesmos dados de administrador
- **THEN** o superusuário local sem `ad_upn` existe ao final sem duplicação nem erro
