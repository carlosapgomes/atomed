# ADR-0003: Integração com `infra-single-db` e Acesso via Cloudflare Tunnel

## Status

Accepted — 2026-12-14

## Contexto

O servidor de aplicativos do hospital (Eon) segue a arquitetura definida em `/projects/dev/infra-single-db`: um cluster PostgreSQL central (`hospital-postgres`) hospedando múltiplas aplicações com isolamento lógico e de rede por aplicação. Além disso, o hospital ainda não dispõe de DNS interno dedicado para os aplicativos web, portanto os médicos acessarão o AtoMed exclusivamente através da URL pública roteada via Cloudflare Tunnel + Caddy.

## Decisão

1. **Segregação de banco no PostgreSQL central (`infra-single-db`):**
   - O AtoMed utilizará uma database, role e credenciais próprias no cluster central (`hospital-postgres`), ex.: role/database `app_atomed`, conectada via rede privada dedicada `hospital_db_atomed`.
   - O código da aplicação não compartilha schemas, tabelas ou credenciais com outros aplicativos e recebe a conexão via `DATABASE_URL` / secrets por arquivo (`*_FILE`).
2. **Segregação de ingress e acesso via Cloudflare Tunnel:**
   - O container web do AtoMed conecta-se à rede de ingress isolada `hospital_ingress_atomed`, alcançada pelo Caddy (que recebe tráfego do `cloudflared`).
   - O Django configura `SECURE_PROXY_SSL_HEADER`, `CSRF_TRUSTED_ORIGINS` e cookies seguros (`SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`) compatíveis com terminação TLS no edge (Cloudflare + Caddy).
3. **Egress / alcance ao Active Directory:**
   - Como o AtoMed realiza autenticação Kerberos AS-REQ contra os Domain Controllers do hospital (sem acesso a APIs externas de internet), o serviço web precisa apenas de conectividade ao plano de banco (`hospital_db_atomed`), ao plano de ingress (`hospital_ingress_atomed`) e à rota autorizada para os DCs Kerberos.
4. **Segurança operacional:**
   - Nenhuma alteração é aplicada diretamente ao Eon sem planejamento prévio e autorização explícita; nenhum `.env`, credencial ou dump é versionado no repositório.

## Alternativas Consideradas

1. **Instância PostgreSQL dedicada para o AtoMed:** rejeitada como padrão por contrariar a consolidação operacional e de backup descrita no `infra-single-db`.
2. **Acesso apenas por IP/intranet sem Cloudflare Tunnel:** rejeitado pois não há DNS interno disponível para os aplicativos e os médicos acessam via URL pública tunelada em Wi-Fi/4G.

## Consequências

- Simplifica backup, PITR e operação no Eon ao reutilizar o cluster PostgreSQL central.
- Garante HTTPS válido no navegador — pré-requisito obrigatório para registro de Service Worker e funcionamento de PWA em iOS e Android.
- Exige registrar a aplicação e suas redes no inventário do `infra-single-db` antes do deploy em produção.
