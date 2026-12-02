#!/usr/bin/env bash
# Creates a throwaway local Postgres database with the Supabase stand-ins,
# applies every migration, and loads the fictional seed data.
# Usage: DATABASE_URL=postgres://postgres:postgres@localhost:5432/mj_ops npm run db:local-setup
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to a LOCAL Postgres database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*|*pooler*) echo "Refusing: this script is for a local database only." >&2; exit 1 ;;
esac

admin_url="${DATABASE_URL%/*}/postgres"
db_name="${DATABASE_URL##*/}"
db_name="${db_name%%\?*}"

psql "$admin_url" -v ON_ERROR_STOP=1 -q -c "drop database if exists \"$db_name\" with (force);" -c "create database \"$db_name\";"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/local/00_supabase_shim.sql
for f in supabase/migrations/*.sql; do
  echo "applying $f"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
AUTH_MODE=local npx tsx scripts/seed.ts
