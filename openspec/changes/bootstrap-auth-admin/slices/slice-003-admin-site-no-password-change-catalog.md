# Slice 003: AtoMedAdminSite (#0F766E), bloqueio de troca de senha, UserAdmin e catálogo ProcedureType

## Identity
- **Slice:** 003 — `AtoMedAdminSite` (`#0F766E`), bloqueio de troca de senha, `UserAdmin` e catálogo `ProcedureType`
- **Change:** `bootstrap-auth-admin`
- **Task:** `../tasks.md` -> S3

## Objective
Configurar o painel administrativo institucional (`AtoMedAdminSite`) com paleta Verde-Petróleo Clínico (`#0F766E`), proteção anti-lockout no `/admin`, remoção completa de troca de senha no Admin, `UserAdmin` para gestão AD/local e o catálogo `ProcedureType` (`apps/procedures`) sem valores monetários.

## Read first
- `AGENTS.md`
- `PROJECT_CONTEXT.md`
- `openspec/changes/bootstrap-auth-admin/design.md` — seções D4 e D5
- `openspec/changes/bootstrap-auth-admin/specs/admin-catalog/spec.md`
- `/projects/dev/hmd/apps/accounts/admin.py` e `/projects/dev/hmd/docs/adr/ADR-0011-troca-de-senha-fora-do-aplicativo.md` (somente-leitura, para padrão)

## Requirements
- **R1** `AtoMedAdminSite` (`config/admin.py`, registrado em `config/urls.py`) define `site_header = "AtoMed — Administração"`, `site_title = "AtoMed Admin"` e `index_title = "Gestão do Sistema"`, e `templates/admin/base_site.html` aplica a identidade Verde-Petróleo Clínico (`#0F766E`, hover/destaque `#115E59`).
- **R2** `AtoMedAdminSite.login()` executa `is_login_locked` antes da autenticação e `register_failed_login` / `clear_login_failures` conforme o desfecho, recusando tentativas bloqueadas com mensagem genérica sem revelar status interno ou consultar o KDC.
- **R3** As 3 rotas de troca/definição de senha (`admin:password_change`, `admin:password_change_done` em `AtoMedAdminSite.get_urls()` e `admin:auth_user_password_change` em `UserAdmin.get_urls()`) são removidas na origem (`reverse()` levanta `NoReverseMatch` e `/admin/password_change/` não exibe formulário de troca), e `templates/admin/base.html` é cópia fiel do template do Django 5.2 instalado sem o bloco do link de troca de senha (garantido por teste anti-drift).
- **R4** `UserAdmin` (`apps/accounts/admin.py`) usa `UserChangeFormSemTrocaDeSenha` + `ReadOnlyPasswordHashSemBotaoWidget` (template `accounts/widgets/read_only_password_hash.html` sem link `../password/` e `help_text` informativo de gestão externa na TI), expõe `ad_upn`, `account_status`, `professional_registration_number` e `department`, e chama `set_unusable_password()` no `save_model()` sempre que `ad_upn` estiver preenchido.
- **R5** `apps/procedures/models.py` e `apps/procedures/admin.py` implementam `ProcedureType` (`name`, `short_name` e `code` únicos; `description` opcional; `is_active` default `True`; `created_at`, `updated_at`), **sem** `reimbursement_value` ou qualquer campo monetário, com migration inicial e registro no `AtoMedAdminSite` com `search_fields = ("name", "short_name", "code")` e `list_filter = ("is_active",)`.

## Requirement -> Evidence matrix

| Requirement | Primary evidence | Secondary evidence (if needed) |
| --- | --- | --- |
| R1 | `uv run pytest config/tests/test_admin_site.py` | Verificação de `#0F766E` e título `"AtoMed — Administração"` no HTML de `/admin/login/` |
| R2 | `uv run pytest config/tests/test_admin_site.py` | Teste de POST em `/admin/login/` excedendo `LOGIN_ATTEMPTS_LIMIT` e validando recusa local |
| R3 | `uv run pytest config/tests/test_no_password_change.py` | Teste `NoReverseMatch` para os 3 nomes + teste anti-drift comparando `templates/admin/base.html` com o template do Django instalado |
| R4 | `uv run pytest apps/accounts/tests/test_admin.py` | Teste de `save_model()` com `ad_upn` validando `has_usable_password() is False` e ausência de `../password/` no form renderizado |
| R5 | `uv run pytest apps/procedures/tests/test_models.py apps/procedures/tests/test_admin.py` | Checagem estrutural confirmando ausência de `reimbursement_value` em `apps/procedures/` e filtros/busca no Admin |

## Expected blast radius
```yaml
expected_files:
  - config/settings/base.py
  - config/urls.py
  - config/admin.py
  - templates/admin/base_site.html
  - templates/admin/base.html
  - apps/accounts/admin.py
  - apps/accounts/templates/accounts/widgets/read_only_password_hash.html
  - apps/procedures/__init__.py
  - apps/procedures/apps.py
  - apps/procedures/models.py
  - apps/procedures/admin.py
  - apps/procedures/migrations/0001_initial.py
  - config/tests/test_admin_site.py
  - config/tests/test_no_password_change.py
  - apps/accounts/tests/test_admin.py
  - apps/procedures/tests/__init__.py
  - apps/procedures/tests/test_models.py
  - apps/procedures/tests/test_admin.py
out_of_scope:
  - apps/accounts/kerberos.py
  - apps/accounts/backends.py
  - frontend/*
```
Preserved behavior: autenticação Kerberos/local, comandos `ad_check`/`seed_admin` e `/healthz` dos slices anteriores permanecem intactos.

## Failing-before plan
- **Surface:** TDD (`pytest`)
- **Target:** `uv run pytest config/tests/test_admin_site.py config/tests/test_no_password_change.py apps/accounts/tests/test_admin.py apps/procedures/tests/`
- **Expected failure:** `AtoMedAdminSite`, `apps/procedures` e overrides de template admin ainda não existem (rotas `admin:password_change` ainda resolvem no `AdminSite` padrão).

## Implementation constraints
- Não reintroduzir `reimbursement_value` ou campos financeiros em `ProcedureType`.
- Não esconder links de senha por CSS; remover as rotas na origem e remover o markup no override de template conforme `ADR-0011` do HMD.

## Validation
- **Focused:** `uv run pytest config/tests/test_admin_site.py config/tests/test_no_password_change.py apps/accounts/tests/test_admin.py apps/procedures/tests/`
- **Project gates:** conforme `AGENTS.md` (seção 2 — backend completo).
- **Runtime / UI verification:** renderização de `/admin/login/` e `/admin/` via Django test client confirmando `#0F766E`, ausência de link de troca de senha e listagem de `ProcedureType`.

## Acceptance criteria
- [ ] R1: `/admin/login/` renderiza título `"AtoMed — Administração"` e CSS `#0F766E`.
- [ ] R2: `test_admin_site.py` prova anti-lockout no POST de `/admin/login/`.
- [ ] R3: `test_no_password_change.py` prova `NoReverseMatch` nas 3 rotas de senha e igualdade anti-drift de `templates/admin/base.html`.
- [ ] R4: `test_admin.py` prova `set_unusable_password()` ao salvar usuário com `ad_upn` e ausência do botão `../password/` no widget.
- [ ] R5: `apps/procedures/tests/` prova unicidade de `name`/`short_name`/`code`, filtro/busca no Admin e ausência total de campo monetário.
- [ ] Conclusão do worker em `READY_FOR_REVIEW` com todas as evidências e quality gate completo de `AGENTS.md` verde, ou `BLOCKED_NEEDS_DECISION`.

## Escalation conditions
Parar e retornar `BLOCKED_NEEDS_DECISION` se houver contradição no contrato, decisão de produto/arquitetura/segurança/persistência não aprovada ou expansão material de escopo.
