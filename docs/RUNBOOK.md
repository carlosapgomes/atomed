# Runbook de Implantação, Upgrade e Operação — AtoMed

Guia operacional de referência para implantação, upgrade via GHCR, backup e rollback em produção (Docker Compose + PostgreSQL + proxy reverso/túnel). Valores específicos de servidor, domínio, sub-redes e DCs devem ser mantidos exclusivamente no `.env` do host ou no inventário privado da infraestrutura.

---

## 1. Topologia de Produção

| Elemento | Configuração esperada |
| --- | --- |
| Diretório de deploy | `/srv/apps/atomed` (apenas `docker-compose.prod.yml`, `.env` e `secrets/` — sem necessidade de clonar o repositório no host) |
| Projeto Compose | `name: atomed-prod` (container principal `atomed-prod-web-1`) |
| Imagem GHCR | `ghcr.io/<owner>/atomed:vX.Y.Z@sha256:<digest>` (sempre pinada `tag@digest` no `.env`) |
| Banco de dados | PostgreSQL central, DB `app_atomed`, alias `postgres-app-atomed`, roles `app_atomed_runtime` (DML + `atomed_cache`) e `app_atomed_migrator` (DDL) |
| Redes Docker | `hospital_db_atomed` (`<subnet-db>`, `--internal`), `hospital_ingress_atomed` (`<subnet-ingress>`, `--internal`), `hospital_egress_atomed` (`<subnet-egress>`) |
| Edge / Proxy | Proxy reverso compartilhado (ex.: Caddy) conectado à rede `hospital_ingress_atomed`, encaminhando `http://<dominio-publico>` para `atomed:8000` com `X-Forwarded-Proto: https`, restrito ao IP do túnel (`<ip-cloudflared>`) |
| Domínio público | `https://<dominio-publico>` (túnel -> `HTTP` -> `<alias-caddy-origin>:80`) |
| Segredos | `/srv/apps/atomed/secrets/*.txt` (`chown 10001:10001`, diretório `0700`, arquivos `0600`): `secret_key.txt`, `database_url.txt`, `migrator_database_url.txt`, `superuser_password.txt` |
| Env file | `--env-file .env` explícito em todo comando `docker compose` |

---

## 2. Implantação Inicial (Day-0, Zero Downtime no Postgres)

1. **Redes Docker isoladas:**
   ```bash
   docker network create --internal --subnet <subnet-db> hospital_db_atomed
   docker network create --internal --subnet <subnet-ingress> hospital_ingress_atomed
   docker network create --subnet <subnet-egress> hospital_egress_atomed
   ```
2. **PostgreSQL central (sem reiniciar a instância):**
   - Fazer backup de `pg_hba.conf` e do `compose.yaml` do Postgres.
   - Criar a database `app_atomed` e as roles `app_atomed_migrator` e `app_atomed_runtime` com privilégios mínimos.
   - Definir senhas aleatórias (`openssl rand -hex 24`) e gravar `secrets/migrator_database_url.txt` e `secrets/database_url.txt` apontando para `postgres-app-atomed:5432/app_atomed`.
   - Conectar o Postgres à rede do AtoMed sem restart:
     ```bash
     docker network connect --alias postgres-app-atomed hospital_db_atomed <container-postgres>
     ```
   - Liberar acesso `scram-sha-256` apenas para `<subnet-db>` no `pg_hba.conf` e recarregar com `SELECT pg_reload_conf();`.
3. **App e segredos (`/srv/apps/atomed`):**
   - Copiar `docker-compose.prod.yml`, gerar `secrets/secret_key.txt` e `secrets/superuser_password.txt`, ajustar `chown -R 10001:10001 secrets && chmod 700 secrets && chmod 600 secrets/*.txt .env`.
   - Fazer `pull`, rodar `--profile migrate run --rm migrate`, executar `seed_admin` (`DJANGO_SUPERUSER_USERNAME=admin.atomed` montando `secrets/superuser_password.txt`) e subir `up -d --no-build web`.
4. **Proxy reverso e túnel:**
   - Conectar o proxy à rede `hospital_ingress_atomed`, adicionar a rota `http://<dominio-publico>` apontando para `atomed:8000` (com `header_up X-Forwarded-Proto https`) e validar a configuração antes de recarregar.
   - No painel do túnel, apontar `<dominio-publico>` (`HTTP`) para `<alias-caddy-origin>:80`.

---

## 3. Procedimento Padrão de Upgrade (Day-2)

### 3.1 Publicação da nova versão (máquina local / GitHub Actions)

1. Garantir que os quality gates locais passaram e `master` está enviada ao `origin`.
2. Criar e enviar a tag semântica (`vX.Y.Z`):
   ```bash
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin vX.Y.Z
   ```
3. Aguardar o workflow `.github/workflows/release.yml` concluir e copiar o `Digest: sha256:<digest>` impresso no passo final (`digest`).

### 3.2 Aplicação em produção (`<servidor-producao>`)

```bash
cd /srv/apps/atomed

# 1. Backup do .env e snapshot lógico pré-upgrade do banco app_atomed
cp .env ".env.bak-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p /srv/backups/atomed
docker exec <container-postgres> pg_dump -U postgres_admin -Fc -d app_atomed \
  > "/srv/backups/atomed/app_atomed-$(date -u +%Y%m%dT%H%M%SZ).dump"

# 2. Atualizar ATOMED_IMAGE no .env com a nova tag@digest
#    Ex.: ATOMED_IMAGE=ghcr.io/<owner>/atomed:vX.Y.Z@sha256:<digest>
sed -i 's|^ATOMED_IMAGE=.*|ATOMED_IMAGE=ghcr.io/<owner>/atomed:vX.Y.Z@sha256:<digest>|' .env

# 3. Se houve alteração em docker-compose.prod.yml na release, atualizar o arquivo local antes do pull.

# 4. Pull da nova imagem (requer docker login ghcr.io prévio no host)
docker compose --env-file .env -f docker-compose.prod.yml pull

# 5. Migrações e cachetable (idempotente)
docker compose --env-file .env -f docker-compose.prod.yml --profile migrate run --rm migrate

# 6. Recriar serviço web sem build local
docker compose --env-file .env -f docker-compose.prod.yml up -d --no-build web
```

### 3.3 Pós-checks e Housekeeping

```bash
docker inspect --format '{{.State.Health.Status}}' atomed-prod-web-1   # esperado: healthy
docker logs --tail 20 atomed-prod-web-1
docker exec <container-proxy> wget -qO- --header="Host: <dominio-publico>" http://atomed:8000/healthz
# esperado: {"status": "ok"}

# Limpar apenas imagens dangling após validar a release (manter N-1 para rollback)
docker image prune -f
```

---

## 4. Rollback

1. Restaurar o `ATOMED_IMAGE` da versão `N-1` no `/srv/apps/atomed/.env` (ou copiar o `.env.bak-*` correspondente).
2. Subir o container anterior:
   ```bash
   cd /srv/apps/atomed
   docker compose --env-file .env -f docker-compose.prod.yml pull
   docker compose --env-file .env -f docker-compose.prod.yml up -d --no-build web
   ```
3. **Atenção a schema:** se a release revertida aplicou migrations destrutivas/incompatíveis com `N-1`, restaurar o backup lógico pré-upgrade gerado no passo 3.2:
   ```bash
   docker compose --env-file .env -f docker-compose.prod.yml stop web
   docker exec -i <container-postgres> pg_restore -U postgres_admin -d app_atomed --clean --if-exists \
     < /srv/backups/atomed/app_atomed-<timestamp>.dump
   docker compose --env-file .env -f docker-compose.prod.yml up -d --no-build web
   ```

---

## 5. Operação Recorrente e Troubleshooting

- **Promover médico a Chefe de Equipe (`is_team_lead`):** acessar `https://<dominio-publico>/admin/` com `admin.atomed` (senha em `/srv/apps/atomed/secrets/superuser_password.txt`), abrir o cadastro do usuário e marcar `is_team_lead` (mantendo `is_staff=False` para acesso apenas no PWA).
- **Testar alcance TCP aos DCs Kerberos (porta 88):**
  ```bash
  docker exec atomed-prod-web-1 python -c "import socket; [print(ip, socket.create_connection((ip, 88), 3).close() or 'OK') for ip in ('<ip-dc-1>', '<ip-dc-2>')]"
  ```
- **Mensagem benigna do Gunicorn em `read_only: true`:** `[ERROR] Control server error: [Errno 30] Read-only file system: '/home/atomed'` no boot do master é esperada (o control socket do Gunicorn 27 tenta gravar em `$HOME`, sem impacto nos workers HTTP nem no `/healthz`).
- **Erro `400 Bad Request` ao testar `http://atomed:8000/healthz` diretamente:** o Django valida `ALLOWED_HOSTS` (`<dominio-publico>`). Sempre enviar `--header="Host: <dominio-publico>"` em testes internos pelo proxy.
