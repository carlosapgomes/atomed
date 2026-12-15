# spa-whitenoise-serving Specification

## Purpose

Garante que o próprio container Django/WhiteNoise sirva o build estático do PWA e o Service Worker em produção sem depender de runtime Node.js e sem conflitar com as rotas de API, Admin ou saúde.

## Requirements

### Requirement: Entrega do app shell SPA e ativos PWA pelo Django
O sistema SHALL servir `index.html` na raiz `/` e como fallback para rotas do cliente, além dos ativos raiz do PWA (`sw.js`, `registerSW.js`, `manifest.webmanifest`, `workbox-*.js` e ícones), com `Cache-Control: no-cache` para `index.html` e `sw.js`.

#### Scenario: Navegação em rota SPA e download do Service Worker
- **WHEN** um cliente requisita `/`, `/sw.js` ou `/manifest.webmanifest` no servidor Django com build presente
- **THEN** o sistema responde HTTP `200` com os respectivos conteúdos e `Cache-Control: no-cache` em `index.html` e `sw.js`

### Requirement: Preservação das rotas de backend diante do fallback SPA
O sistema SHALL impedir que o fallback SPA capture requisições destinadas a `/api/*`, `/admin/*`, `/static/*` ou `/healthz`.

#### Scenario: Rota inexistente de API continua retornando 404 da API
- **WHEN** um cliente requisita `/api/rota-inexistente`
- **THEN** o sistema responde com `404` de API e não retorna o `index.html` do PWA
