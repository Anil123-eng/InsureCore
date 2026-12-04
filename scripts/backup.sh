#!/usr/bin/env bash
set -euo pipefail

# Logical PostgreSQL backup. Run from the repository root.
# Usage: ./scripts/backup.sh [output-directory]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/infra/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT/insurecore-$STAMP.dump"

mkdir -p "$OUT"

docker compose -f "$ROOT/infra/docker-compose.yml" exec -T postgres \
  pg_dump --username "${POSTGRES_USER:-insurecore}" --dbname "${POSTGRES_DB:-insurecore}" \
  --format=custom --no-owner --no-privileges > "$FILE"

gzip -9 "$FILE"
sha256sum "$FILE.gz" > "$FILE.gz.sha256"

# Verify the archive can be listed before considering the backup successful.
gunzip -c "$FILE.gz" | docker compose -f "$ROOT/infra/docker-compose.yml" exec -T postgres \
  pg_restore --list > /dev/null

find "$OUT" -name 'insurecore-*.dump.gz' -type f -mtime "+$RETENTION_DAYS" -delete
echo "Backup written and verified: $FILE.gz"
