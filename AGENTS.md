# AGENTS.md

## 1. Stack e versões

- **Backend:** Python 3.13+, Django 5.2 LTS + Django Ninja (API JSON tipada).
- **Banco:** PostgreSQL central (`psycopg` 3, padrão `infra-single-db`: database/role/rede próprios `app_atomed` / `hospital_db_atomed`).
- **Autenticação:** AD/Kerberos (`minikerberos==0.4.9`) + admin local permanente (superusuário sem `ad_upn`). Sem e-mails transacionais e sem troca de senha no app ou no Django Admin.
- **Relatórios e deploy:** `openpyxl` (`.xlsx`), Gunicorn, WhiteNoise (serve também o build estático do PWA — zero Node.js em produção).
- **Frontend (PWA):** React 19 + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` (Workbox) + `Dexie.js` (`dexie-react-hooks`).
- **Qualidade Backend:** `uv`, `ruff` (lint+format), `mypy` (`strict` + `django-stubs`), `pytest` + `pytest-django`.
- **Qualidade Frontend:** `npm run typecheck`, `npm run lint`, `npm test` (`Vitest` + `@testing-library/react` + `fake-indexeddb`), `npm run build`.

Projetos de referência (somente-leitura): `/projects/dev/assistdoc`, `/projects/dev/hmd`, `/projects/dev/infra-single-db`. Clonar padrões com adaptação ao AtoMed, nunca copiar código às cegas.

## 2. Comandos de validação (Quality Gate)

```bash
# Backend
uv run ruff check . && uv run ruff format --check .
uv run mypy .
uv run python manage.py makemigrations --check --dry-run
uv run pytest

# Frontend (em frontend/)
npm run typecheck && npm run lint && npm test && npm run build
```

## 3. Arquitetura e invariantes

- **Identidade de login:** `username` é string normalizada (`strip().lower()`) **sem validador de CPF** (aceita CPF e `nome.sobrenome`). `ad_upn` alimenta apenas Kerberos AS-REQ; superusuários sem `ad_upn` autenticam localmente (identidade administrativa permanente).
- **Sem troca de senha no app:** rotas de troca/definição de senha removidas do app e do Django Admin.
- **Domínio enxuto:**
  - **Sem valores monetários:** `ProcedureType` não possui `reimbursement_value`; relatórios `.xlsx` não possuem colunas de valor `R$`.
  - **Sem fechamento de competência:** lançamento e edição retroativa permanecem liberados.
  - **Lançamento por terceiros:** `surgeon` (executante) é separado de `created_by` (autor do lançamento).
  - **Auxiliar híbrido:** aceita médico cadastrado (`auxiliary_user`) ou texto livre (`auxiliary_name`).
- **Offline-First e privacidade (LGPD):**
  - Escrita offline via fila Outbox no IndexedDB com `client_uuid` (UUID v4) para sync idempotente.
  - Nunca baixar a base inteira de pacientes para o IndexedDB; armazenar apenas `ProcedureType` ativos, lista enxuta de médicos ativos e pacientes recentes dos procedimentos do próprio médico.
  - Logout avisa se houver pendências não sincronizadas e limpa o IndexedDB ao confirmar.
- **Timezone:** usar sempre datetimes aware e `django.utils.timezone.localdate(<aware>)`, nunca comparar `<aware>.date()` diretamente com `timezone.localdate()`.
- **Privacidade/PHI:** nunca versionar `.env`, segredos, dumps ou dados reais de pacientes em testes, fixtures ou logs.

## 4. Workflow OpenSpec (`openspec-flow`)

- Fluxo da change: `propose -> design (obrigatório) -> slices verticais (openspec-vertical-change-writer) -> execução (openspec-change-loop ou openspec-slice-loop) -> revisão humana -> archive`.
- O slice aprovado é o contrato: implementar a menor mudança correta dentro do blast radius esperado e escalar (`BLOCKED_NEEDS_DECISION`) se surgir decisão não prevista em `design.md`/ADRs.
- Ao arquivar uma change, atualizar `PROJECT_CONTEXT.md` no lugar apenas quando arquitetura, invariantes ou estado operacional mudarem — nunca empilhar histórico cronológico.

## 5. Política de commit e publicação

- Commits atômicos por slice, em português (ex.: `feat(accounts): autenticar via kerberos (slice-001)`).
- Nunca commitar `.env`, `secrets/`, caches, `tmp/` ou dados reais de pacientes.
- Nunca executar `git push`, `merge`, `openspec archive` ou deploy sem autorização explícita do usuário.

## 6. Anti-patterns proibidos

- Introduzir validador de CPF em `username`.
- Reintroduzir `reimbursement_value`, fechamento de competência ou troca de senha no app/admin.
- Baixar catálogo completo de pacientes para o navegador ou duplicar registros no sync por falta de `client_uuid`.
- Acoplar regra de negócio em views/endpoints finos ou reportar conclusão sem rodar o quality gate aplicável.
