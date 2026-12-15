# pwa-auth-sync Specification

## Purpose

Define o ciclo de autenticação Kerberos/local no PWA, a continuidade offline sem perda de rascunhos em caso de sessão expirada, o logout seguro com limpeza do IndexedDB e o motor de sincronização automática e manual.

## Requirements

### Requirement: Login institucional no PWA com distinção entre 401 e 503
O sistema SHALL autenticar o médico via `POST /api/auth/login` após obter token CSRF, exibindo mensagem genérica para credenciais inválidas (`401`) e aviso específico de serviço temporariamente indisponível quando o Active Directory estiver fora do ar (`503`).

#### Scenario: Falha de conectividade com Active Directory exibe aviso 503
- **WHEN** o backend retorna HTTP `503` durante tentativa de login
- **THEN** a tela de login informa que o serviço de autenticação está temporariamente indisponível em vez de acusar senha incorreta

### Requirement: Operação offline e re-login sem perda da fila Outbox
O sistema SHALL permitir operação offline com a sessão previamente carregada no dispositivo e, caso a sessão expire no servidor (`401` durante sincronização ou requisição online), solicitar re-login sem descartar os itens pendentes na fila Outbox.

#### Scenario: Sessão expirada ao recuperar sinal preserva pendências
- **WHEN** o PWA tenta sincronizar itens pendentes e recebe HTTP `401` do servidor
- **THEN** os itens permanecem intactos no Outbox e, após o médico reautenticar, a sincronização é retomada automaticamente

### Requirement: Logout com aviso de pendências e limpeza do IndexedDB
O sistema SHALL avisar explicitamente se houver lançamentos pendentes não sincronizados antes de concluir o logout e SHALL limpar integralmente os dados locais do IndexedDB ao confirmar a saída.

#### Scenario: Confirmação de logout limpa dados locais
- **WHEN** o médico confirma o logout mesmo havendo aviso ou após sincronizar
- **THEN** o sistema encerra a sessão no servidor e apaga todos os dados armazenados no IndexedDB

### Requirement: Sincronização automática multi-gatilho e disparo manual
O sistema SHALL disparar a sincronização da fila Outbox automaticamente ao detectar retorno de rede (`online`), ao retornar o aplicativo para primeiro plano (`visibilitychange`) e por ação manual do usuário, enviando lotes para `POST /api/sync/procedures` e atualizando o status de cada item (`synced`, `duplicate` ou `error`).

#### Scenario: Sincronização ao voltar online marca itens enviados e isola erros
- **WHEN** a conexão retorna com itens pendentes no Outbox e o servidor responde com `synced` para um item e `error` para outro
- **THEN** o item sincronizado sai do Outbox e o item com erro permanece visível com a mensagem de erro para correção
