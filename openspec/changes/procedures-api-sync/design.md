# Design

## Context

A Change 1 entregou a fundação Django 5.2, autenticação Kerberos/local (`apps/accounts/models.py`, `backends.py`, `ratelimit.py`), `AtoMedAdminSite` e `ProcedureType` (`apps/procedures/models.py`). Veja `proposal.md` para motivação e as specs em `specs/{procedures-domain,pwa-auth-api,procedures-sync-api}/spec.md` para os contratos comportamentais.

## Goals / Non-Goals

**Goals:**
- Modelar `Patient` e `Procedure` em `apps/procedures/` aderentes ao `ADR-0004` (sem valores monetários e sem fechamento de competência).
- Montar a API tipada com `django-ninja` (`/api/`) usando autenticação por sessão Django + CSRF compatível com PWA same-origin servido pelo Django/WhiteNoise.
- Garantir privacidade LGPD em `/api/bootstrap` e idempotência transacional por item em `POST /api/sync/procedures`.

**Non-Goals:**
- Interface visual PWA em React/Vite/Dexie (Change 3).
- Exportação de relatórios `.xlsx` e `docker-compose.prod.yml` (Change 4).

## Decisions

### D1: Modelos `Patient` e `Procedure` (`apps/procedures/models.py`)
- **Decisão:**
  - `Patient`: `name` (`CharField(max_length=150)`), `registration_number` (`CharField(max_length=50, unique=True)` normalizado com `strip()`), `created_at`, `updated_at`.
  - `Procedure`:
    - `client_uuid` (`UUIDField(unique=True, default=uuid.uuid4, editable=False)`).
    - `procedure_type` (`ForeignKey(ProcedureType, on_delete=models.PROTECT)`).
    - `patient` (`ForeignKey(Patient, on_delete=models.PROTECT)`).
    - `surgeon` (`ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="performed_procedures")`).
    - `auxiliary_user` (`ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="assisted_procedures")`).
    - `auxiliary_name` (`CharField(max_length=150, blank=True)`).
    - `procedure_start_datetime` e `procedure_end_datetime` (`DateTimeField()`, aware).
    - `notes` (`TextField(blank=True)`).
    - `created_by` (`ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_procedures")`).
    - `created_at`, `updated_at`.
  - `Meta.constraints`: `CheckConstraint` garantindo `procedure_end_datetime > procedure_start_datetime` além de validação em `clean()`.
  - Property `resolved_auxiliary_name`: retorna `auxiliary_user.display_name` quando `auxiliary_user` está definido, ou `auxiliary_name` caso contrário.
  - Índices em `(surgeon, procedure_start_datetime)` e `(created_by, procedure_start_datetime)` para acelerar listagem e bootstrap.
- **Alternativa considerada:** Guardar `patient_name` e `registration_number` desnormalizados direto em `Procedure`; rejeitada porque dificulta busca/autocomplete consistente de pacientes recentes.

### D2: `NinjaAPI` com `SessionAuth` e CSRF (`config/api.py`)
- **Decisão:** Montar `api = NinjaAPI(title="AtoMed API", urls_namespace="api", csrf=True)` em `config/urls.py` sob `path("api/", api.urls)`. Endpoints autenticados usam `SessionAuth()` nativo do Django Ninja.
- **Sessão longa:** Configurar em `config/settings/base.py`: `SESSION_COOKIE_AGE = int(os.environ.get("SESSION_COOKIE_AGE", str(30 * 24 * 60 * 60)))` e `SESSION_SAVE_EVERY_REQUEST = True`.
- **Alternativa considerada:** JWT com refresh token; rejeitada porque o PWA será servido no mesmo domínio via Django/WhiteNoise (`ADR-0001`), onde cookie `HttpOnly` + `SameSite=Lax` + CSRF é mais simples e seguro contra XSS.

### D3: Endpoints de Autenticação da API (`apps/accounts/api.py`)
- **Decisão:**
  - `GET /api/auth/csrf` (`auth=None`): garante emissão do cookie `csrftoken` (`ensure_csrf_cookie`) e retorna `200 {"ok": true}`.
  - `POST /api/auth/login` (`auth=None`): executa `is_login_locked(request, username)` antes de `authenticate(request, username=..., password=...)`.
    - Se bloqueado: retorna `401 {"detail": "Credenciais inválidas."}`.
    - Se `authenticate` retorna `User`: chama `login(request, user)`, `clear_login_failures(request, username)` e retorna `200` com `UserMeOut`.
    - Se `getattr(request, "kerberos_unavailable", False)` for `True`: retorna `503 {"detail": "Serviço de autenticação temporariamente indisponível."}` sem registrar falha no anti-lockout.
    - Caso contrário: chama `register_failed_login(request, username)` e retorna `401 {"detail": "Credenciais inválidas."}`.
  - `POST /api/auth/logout` (`auth=SessionAuth()`): chama `logout(request)` e retorna `200 {"ok": true}`.
  - `GET /api/auth/me` (`auth=SessionAuth()`): retorna `UserMeOut` (`id`, `username`, `display_name`, `professional_registration_number`, `department`, `is_staff`).

### D4: Bootstrap Offline Restrito e Busca de Pacientes
- **Decisão:**
  - `GET /api/bootstrap` (`auth=SessionAuth()`): retorna:
    - `user`: `UserMeOut`
    - `procedure_types`: `ProcedureType.objects.filter(is_active=True).order_by("name")` (`id`, `name`, `short_name`, `code`, `description`)
    - `doctors`: `User.objects.filter(is_active=True, account_status=User.AccountStatus.ACTIVE).exclude(is_superuser=True, ad_upn__isnull=True)` (exclui admin local puro se desejado, ou lista usuários ativos com `id`, `display_name`, `professional_registration_number`, `department`)
    - `recent_patients`: pacientes distintos presentes nos últimos procedimentos onde `Q(surgeon=request.user) | Q(created_by=request.user)`, ordenados por último uso descendente, limitados a `100` registros (`id`, `name`, `registration_number`).
  - `GET /api/patients/search?q=` (`auth=SessionAuth()`): busca `icontains` em `name` ou `registration_number`, limitada a `10` itens (se `q.strip()` vazio, retorna `[]`).

### D5: Camada de Serviços e Sync Idempotente (`apps/procedures/services.py` e `api.py`)
- **Decisão:** Concentrar regras de negócio em `apps/procedures/services.py` (endpoints finos em `apps/procedures/api.py`):
  - `sync_procedures_batch(user, items)`: itera sobre os itens; para cada item abre `with transaction.atomic():`:
    1. Se `Procedure.objects.filter(client_uuid=item.client_uuid).exists()`: retorna resultado `status="duplicate"`, `id=existing.id`.
    2. Valida `procedure_type` ativo (ou existente), `surgeon` ativo (padrão = `user` se omitido), `auxiliary_user` ativo se informado (se `auxiliary_user_id` informado, limpa `auxiliary_name` ou preserva regra exclusiva), `end > start` com datetimes aware.
    3. Faz `find_or_create` de `Patient` por `registration_number.strip()` (atualizando ou mantendo nome existente sem duplicar).
    4. Cria `Procedure` com `created_by=user` e retorna `status="synced"`, `id=proc.id`.
    5. Qualquer erro de negócio/validação no item é capturado e devolvido como `status="error"`, `error=<mensagem>`, mantendo os demais itens do lote intactos.
  - `list_procedures_for_user(user, start_date=None, end_date=None)`: filtra por `Q(surgeon=user) | Q(created_by=user)` (ou todos se `user.is_staff`), convertendo `start_date`/`end_date` para bounds aware no fuso `America/Bahia` (`timezone.make_aware(datetime.combine(d, time.min), tz)` e `time.max`).
  - `update_procedure(user, procedure_id, payload)` e `delete_procedure(user, procedure_id)`: verificam permissão (`user.is_staff` ou `proc.surgeon_id == user.id` ou `proc.created_by_id == user.id`), levantando erro de permissão (`403`) caso contrário.

## Risks / Trade-offs

- **Concorrência de dois envios paralelos com o mesmo `client_uuid`:** → `client_uuid` tem constraint `UNIQUE` no banco; capturar `IntegrityError` no `transaction.atomic()` do item e consultar o registro existente devolvendo `status="duplicate"`.
- **Diferença de fuso horário entre browser e servidor:** → API exige/serializa ISO-8601 com timezone (`aware`) e aplica bounds de consulta exclusivamente em `America/Bahia`.
- **Admin local aparecer na lista de médicos do `/api/bootstrap`:** → Excluir superusuários sem `ad_upn` e sem CRM da lista `doctors` (ou filtrar usuários não-médicos) garante lista limpa no seletor de cirurgião/auxiliar.
