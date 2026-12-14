# ADR-0002: Autenticação Kerberos AD (`username` livre) e Admin Local Permanente

## Status

Accepted — 2026-12-14

## Contexto

Os médicos do hospital devem autenticar com a mesma credencial institucional da intranet (Active Directory via Kerberos), evitando múltiplas senhas e gestão manual de recuperação de senha. Diferentemente do HMD (onde todos os logins usam CPF), no contexto do AtoMed o identificador de login no AD pode ser `cpf` ou `nome.sobrenome`. Além disso, a política institucional não permite conta administrativa duplicada no AD, exigindo uma identidade administrativa local permanente para o `/admin`.

## Decisão

1. **Kerberos AS-REQ com `minikerberos==0.4.9` (padrão herdado do HMD):**
   - `KerberosBackend` valida usuário e senha diretamente contra os Domain Controllers via AS-REQ em Python puro (sem `krb5` nativo, sem LDAP e sem SSO/SPNEGO), descartando o TGT imediatamente após a validação.
   - Failover entre DCs ocorre **exclusivamente em erros de transporte** (`all_kdcs_unreachable` / `kdc_timeout`), nunca em erros definitivos do KDC (evitando lockout da conta no AD).
   - Anti-lockout local (rate-limit por `username` normalizado e `IP+username`) antes de acionar os DCs.
2. **`username` como string normalizada sem validador de CPF:**
   - O campo `username` aplica apenas `strip().lower()` e unicidade, **sem qualquer validação de formato de CPF**, aceitando tanto CPF quanto `nome.sobrenome`.
   - O campo `ad_upn` armazena o UPN completo (`<login>@<dominio>`), suportando floresta multi-domínio.
3. **Admin local permanente:**
   - `LocalAccountBackend` autentica **apenas superusuários sem `ad_upn`** (`blank`-aware), em qualquer ambiente, sem flag de habilitação.
   - Usuários comuns sem `ad_upn` e usuários com `ad_upn` nunca autenticam localmente.
4. **Sem troca de senha no aplicativo:**
   - Rotas, links e formulários de troca/reset de senha são removidos do aplicativo e do Django Admin (rotação da senha do admin local apenas via `manage.py changepassword`).
5. **Comportamento com PWA Offline-First:**
   - O login inicial exige conectividade com o backend (e DCs Kerberos).
   - Após autenticado, o PWA mantém sessão longa (renovada transparentemente quando online). Se a sessão expirar offline, os lançamentos permanecem salvos no IndexedDB; ao voltar o sinal, o PWA solicita re-login e retoma a sincronização da fila Outbox sem perda de dados.

## Alternativas Consideradas

1. **`python-gssapi` / `django-auth-ldap` / `kinit` via subprocesso:** rejeitadas pelos mesmos motivos documentados no HMD (dependência nativa em imagem slim, indisponibilidade de LDAPS/StartTLS e parsing frágil de stderr).
2. **Restringir `username` a CPF:** rejeitada porque parte dos usuários utiliza `nome.sobrenome` no AD.

## Consequências

- Elimina gestão de senhas de médicos e fluxos de reset por e-mail.
- Exige que o container web do AtoMed alcance os DCs Kerberos na rede interna/egress configurada.
- Garante que expiração de sessão em áreas sem sinal nunca cause perda de dados digitados pelo médico.
