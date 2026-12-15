# prod-packaging-infra Specification

## Purpose

Estabelece o empacotamento em container multi-stage endurecido (zero Node.js em produção) e a orquestração produtiva aderente ao padrão `infra-single-db` e ao Cloudflare Tunnel + Caddy.

## Requirements

### Requirement: Dockerfile multi-stage sem Node.js em produção e usuário não-root
O sistema SHALL fornecer um `Dockerfile` multi-stage que compila o frontend no estágio Node, instala dependências Python congeladas via `uv --no-dev` no estágio `python:3.13-slim`, executa `collectstatic` no build e roda Gunicorn sob usuário não-root dedicado.

#### Scenario: Imagem final executa sem privilégios de root
- **WHEN** a imagem Docker de produção é construída a partir do `Dockerfile`
- **THEN** o container final contém os estáticos compilados do PWA sem runtime Node.js e executa o Gunicorn com usuário não-root

### Requirement: Orquestração de produção aderente ao infra-single-db
O sistema SHALL fornecer `docker-compose.prod.yml` com serviço `web` endurecido (`read_only: true`, `tmpfs /tmp`, `cap_drop: [ALL]`, `no-new-privileges:true`, sem portas publicadas no host), `profile: ["migrate"]` para migrações, leitura de segredos via `*_FILE` e redes externas segregadas (`hospital_db_atomed`, `hospital_ingress_atomed`, `hospital_egress_atomed`).

#### Scenario: Validação sintática e de segurança do compose de produção
- **WHEN** o arquivo `docker-compose.prod.yml` é inspecionado ou validado
- **THEN** o serviço `web` conecta apenas às redes segregadas do AtoMed, monta segredos via `/run/secrets/*` e não publica porta direta no host
