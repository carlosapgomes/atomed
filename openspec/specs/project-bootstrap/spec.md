# project-bootstrap Specification

## Purpose

Fornece a estrutura inicial da aplicação Django, configurações isoladas por ambiente, suporte a proxy reverso TLS e verificação de saúde para operação confiável e reproduzível.

## Requirements

### Requirement: Configurações isoladas por ambiente e fuso horário institucional
O sistema SHALL separar configurações por ambiente (`base`, `dev`, `prod`, `test`) e operar com idioma `pt-br` e fuso horário `America/Bahia` (`USE_TZ` habilitado).

#### Scenario: Falha fechada em produção sem segredos obrigatórios
- **WHEN** a aplicação é iniciada com configurações de produção sem chave secreta ou URL de banco de dados configuradas
- **THEN** o sistema recusa a inicialização de forma explícita em vez de usar valores padrão inseguros

### Requirement: Suporte a proxy reverso TLS (Cloudflare Tunnel e Caddy)
O sistema SHALL reconhecer cabeçalhos de proxy reverso TLS confiável (`X-Forwarded-Proto`) e origens confiáveis de CSRF configuradas por ambiente para operar atrás de Cloudflare Tunnel e Caddy.

#### Scenario: Requisição HTTPS encaminhada pelo proxy reverso
- **WHEN** o proxy reverso encaminha uma requisição com `X-Forwarded-Proto: https` para a aplicação em produção
- **THEN** a aplicação trata a requisição como segura e aceita submissões autenticadas de origens confiáveis configuradas

### Requirement: Endpoint público de verificação de saúde
O sistema SHALL expor o endpoint `GET /healthz` sem exigir autenticação para monitoramento de disponibilidade pelos serviços de infraestrutura.

#### Scenario: Consulta de saúde com banco acessível
- **WHEN** um cliente realiza uma requisição `GET /healthz` com o banco de dados acessível
- **THEN** o sistema responde com status HTTP `200` e corpo JSON indicando estado saudável

#### Scenario: Consulta de saúde com banco indisponível
- **WHEN** um cliente realiza uma requisição `GET /healthz` enquanto o banco de dados está inacessível
- **THEN** o sistema responde com status HTTP `503` indicando indisponibilidade
