#!/usr/bin/env bash
set -euo pipefail

# Restores a custom-format PostgreSQL dump into the running Postgres container.
# Usage: CONFIRM_RESTORE=yes ./scripts/restore.sh infra/backups/insurecore-....dump.gz
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FILE="${1:-}"

if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Usage: CONFIRM_RESTORE=yes $0 path/to/backup.dump.gz" >&2
  exit 1
fi
if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
  echo "Refusing to overwrite the database. Re-run with CONFIRM_RESTORE=yes." >&2
  exit 1
fi

if [ -f "$FILE.sha256" ]; then
  (cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256")
fi

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
gunzip -c "$FILE" > "$TMP"

COMPOSE=(docker compose -f "$ROOT/infra/docker-compose.yml")

# Stop application writers first: docker compose ... stop api worker
DB="${POSTGRES_DB:-insurecore}"
"${COMPOSE[@]}" exec -T postgres psql -U "${POSTGRES_USER:-insurecore}" -d postgres -v ON_ERROR_STOP=1 \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid();"

"${COMPOSE[@]}" exec -T postgres psql -U "${POSTGRES_USER:-insurecore}" -d "$DB" \
  -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'

"${COMPOSE[@]}" exec -T postgres pg_restore --username "${POSTGRES_USER:-insurecore}" \
  --dbname "${POSTGRES_DB:-insurecore}" --no-owner --no-privileges --clean --if-exists < "$TMP"

echo "Restore complete. Run the smoke test before admitting traffic."
