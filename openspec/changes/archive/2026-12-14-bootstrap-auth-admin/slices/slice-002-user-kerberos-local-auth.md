# Slice 002: Modelo User (username livre), KerberosBackend, LocalAccountBackend, anti-lockout e comandos

## Identity
- **Slice:** 002 — Modelo `User` (`username` livre), `KerberosBackend`, `LocalAccountBackend`, anti-lockout e comandos
- **Change:** `bootstrap-auth-admin`
- **Task:** `../tasks.md` -> S2

## Objective
Implementar `apps/accounts` com `User(AbstractUser)` aceitando `username` string normalizada sem validador de CPF, autenticação AD via Kerberos AS-REQ (`minikerberos==0.4.9`) com failover restrito a transporte, identidade administrativa local permanente, anti-lockout em cache e comandos `ad_check` e `seed_admin`.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/bootstrap-auth-admin/design.md` — seções D2 e D3
- `openspec/changes/bootstrap-auth-admin/specs/kerberos-auth/spec.md`
- `/projects/dev/hmd/apps/accounts/kerberos.py` e `/projects/dev/hmd/apps/accounts/backends.py` (somente-leitura, para padrão)

## Requirements
- **R1** `apps.accounts.models.User(AbstractUser)` (`AUTH_USER_MODEL = "accounts.User"`) normaliza `username` (`strip().lower()`) no `clean()` **sem qualquer validador de formato de CPF** (aceitando tanto CPF quanto `nome.sobrenome`), e adiciona `ad_upn` (`CharField(max_length=150, unique=True, null=True, blank=True)`, validador `^[^@\s]+@[^@\s]+$`), `professional_registration_number`, `department`, `account_status` (`active`/`blocked`, default `active`) e property `display_name`, com migration inicial gerada.
- **R2** `apps/accounts/kerberos.py` implementa `validate_password` e `validate_with_failover` usando `minikerberos==0.4.9` via `KERBEROS_CLIENT_FACTORY` injetável (testes 100% sem rede), descartando o TGT imediatamente, serializando timeout de socket com `threading.Lock`, repetindo via TCP no mesmo DC diante de `KRB-ERROR 52`, e avançando em `AD_DCS` **somente** em erros de transporte (`kdc_unreachable`, `kdc_timeout`), interrompendo imediatamente em códigos definitivos (`6`, `18`, `23`, `24`, `37`).
- **R3** `apps.accounts.backends.KerberosBackend` autentica apenas usuários ativos (`is_active` e `account_status == "active"`) com `ad_upn` preenchido (`blank`-aware); usuário inexistente, sem `ad_upn` ou bloqueado retorna `None` sem acionar o KDC; indisponibilidade (`all_kdcs_unreachable` / `kdc_timeout`) marca `request.kerberos_unavailable = True`.
- **R4** `apps.accounts.backends.LocalAccountBackend` autentica **exclusivamente** superusuários ativos sem `ad_upn` (`blank`-aware) em qualquer ambiente (sem flag de habilitação); recusa usuários comuns sem `ad_upn` e qualquer usuário com `ad_upn`.
- **R5** `apps/accounts/ratelimit.py` implementa `register_failed_login`, `is_login_locked` e `clear_login_failures` por `username` normalizado e por `IP+username` (extraindo IP via `TRUSTED_PROXY_HEADER` configurável) no cache do Django.
- **R6** Comandos `manage.py ad_check` (diagnóstico manual contra DCs via factory configurada) e `manage.py seed_admin` (criação/atualização idempotente de superusuário local sem `ad_upn`) executam com saída determinística e sem duplicação.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv run pytest apps/accounts/tests/test_models.py` | Checagem estrutural em `apps/accounts/models.py` confirmando ausência de validador de CPF em `username` |
| R2 | `uv run pytest apps/accounts/tests/test_kerberos.py` | Testes com fakes cobrindo códigos `6/18/23/24/37`, retry TCP em `52` e failover em transporte |
| R3 | `uv run pytest apps/accounts/tests/test_backends.py` | Verificação de zero chamadas ao factory quando conta é bloqueada, inexistente ou sem `ad_upn` |
| R4 | `uv run pytest apps/accounts/tests/test_backends.py` | Testes cobrindo superusuário sem `ad_upn` (aceito), usuário comum sem `ad_upn` (recusado) e usuário com `ad_upn` (recusado) |
| R5 | `uv run pytest apps/accounts/tests/test_ratelimit.py` | Testes cobrindo `username`, `IP+username`, limpeza no sucesso e `TRUSTED_PROXY_HEADER` |
| R6 | `uv run pytest apps/accounts/tests/test_commands.py` | Execução repetida de `call_command("seed_admin")` validando contagem única e `ad_check` com factory fake |

## Expected blast radius
```yaml
expected_files:
  - config/settings/base.py
  - config/settings/dev.py
  - config/settings/prod.py
  - config/settings/test.py
  - apps/accounts/__init__.py
  - apps/accounts/apps.py
  - apps/accounts/models.py
  - apps/accounts/migrations/0001_initial.py
  - apps/accounts/kerberos.py
  - apps/accounts/backends.py
  - apps/accounts/ratelimit.py
  - apps/accounts/management/__init__.py
  - apps/accounts/management/commands/__init__.py
  - apps/accounts/management/commands/ad_check.py
  - apps/accounts/management/commands/seed_admin.py
  - apps/accounts/tests/__init__.py
  - apps/accounts/tests/test_models.py
  - apps/accounts/tests/test_kerberos.py
  - apps/accounts/tests/test_backends.py
  - apps/accounts/tests/test_ratelimit.py
  - apps/accounts/tests/test_commands.py
out_of_scope:
  - apps/procedures/*
  - templates/admin/*
  - config/admin.py
  - frontend/*
```
Preserved behavior: `GET /healthz` e configurações de `config/settings/` do slice 001 continuam passando sem regressão.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest apps/accounts/tests/`
- **Expected failure:** `apps/accounts/` e `AUTH_USER_MODEL = "accounts.User"` ainda não existem.

## Implementation constraints
- Nunca acoplar testes ao Active Directory real; toda chamada Kerberos em teste usa `KERBEROS_CLIENT_FACTORY` fake.
- Nunca logar senhas ou códigos KDC na resposta ao usuário final.
- Atualizar `AGENTS.md`/`config/settings/base.py` com `AUTH_USER_MODEL = "accounts.User"` e `AUTHENTICATION_BACKENDS` na ordem fixa (`KerberosBackend`, `LocalAccountBackend`).

## Validation
- **Focused:** `uv run pytest apps/accounts/tests/`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend).
- **Runtime / UI verification:** não aplicável.

## Acceptance criteria
- [ ] R1: `test_models.py` prova aceitação e normalização de `username` como CPF e `nome.sobrenome`, além de migration inicial limpa (`makemigrations --check --dry-run`).
- [ ] R2: `test_kerberos.py` prova descarte de TGT, retry TCP no erro 52, failover restrito a erros de transporte e parada imediata nos códigos definitivos.
- [ ] R3: `test_backends.py` prova `KerberosBackend` ignorando usuários bloqueados/sem `ad_upn` sem consultar KDC e marcando `request.kerberos_unavailable = True` em indisponibilidade.
- [ ] R4: `test_backends.py` prova `LocalAccountBackend` aceitando apenas superusuário ativo sem `ad_upn`.
- [ ] R5: `test_ratelimit.py` prova bloqueio por `username` e `IP+username` e limpeza após sucesso.
- [ ] R6: `test_commands.py` prova idempotência de `seed_admin` e funcionamento de `ad_check`.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências ou `BLOCKED_NEEDS_DECISION` se houver impedimento fora do contrato.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
