#!/bin/sh
set -eu

# Migrations are serialised with a PostgreSQL advisory lock, so several API
# replicas can start simultaneously without racing.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Applying database migrations..."
  node dist/db/migrate.js
fi

if [ "${RUN_SEED:-false}" = "true" ]; then
  echo "Seeding development data..."
  node dist/db/seed.js
fi

exec "$@"
