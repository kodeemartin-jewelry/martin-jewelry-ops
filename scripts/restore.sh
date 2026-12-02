#!/usr/bin/env bash
# Restore records + files from a backup folder into a Supabase project.
# Recommended: restore into a NEW, empty project first, check it, then point the app at it.
# Usage: bash scripts/restore.sh backups/2026-12-02T090000Z
set -euo pipefail
set -a; [ -f .env ] && . ./.env; set +a

src="${1:?Usage: restore.sh <backup folder>}"
: "${DATABASE_DIRECT_URL:?Set DATABASE_DIRECT_URL for the project you are restoring INTO}"

read -r -p "Restore $src into $(echo "$DATABASE_DIRECT_URL" | sed -E 's#//[^@]+@#//***@#')? Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

echo "1/4 Staff log-ins (auth users)…"
pg_restore --dbname="$DATABASE_DIRECT_URL" --data-only --no-owner "$src/auth-users.dump" || \
  echo "  (Some auth rows already existed; that's fine if staff were re-invited.)"

echo "2/4 Schema (migrations)…"
for f in supabase/migrations/*.sql; do
  psql "$DATABASE_DIRECT_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done

echo "3/4 Records…"
# Data only. Our own triggers are paused so history, timestamps and quote stamps come back exactly
# as they were (the table owner can do this; no superuser needed). Foreign keys between leads,
# all tables are deferrable, so one transaction loads everything and checks every link at commit.
tables="customers staff work_orders quote_versions leads intake_submissions appointments attachments email_links"
for t in $tables; do psql "$DATABASE_DIRECT_URL" -q -c "alter table public.$t disable trigger user"; done
{ echo "begin; set constraints all deferred;"
  pg_restore --data-only --no-owner --schema=public --file=- "$src/database.dump"
  echo "commit;"; } | psql "$DATABASE_DIRECT_URL" -v ON_ERROR_STOP=1 -q || restore_failed=1
for t in $tables; do psql "$DATABASE_DIRECT_URL" -q -c "alter table public.$t enable trigger user"; done
[ -z "${restore_failed:-}" ] || { echo "Record restore failed (nothing was half-loaded: it ran in one transaction)."; exit 1; }
psql "$DATABASE_DIRECT_URL" -q -c "select setval('public.work_order_number_seq', greatest(1001, (select max(substring(number from 4)::int) from public.work_orders)))"

echo "4/4 Files…"
DATABASE_URL="$DATABASE_DIRECT_URL" npx tsx scripts/storage-sync.ts restore "$src"

echo "Restore finished. Sign in, open a few customers and photos, then run: npx tsx scripts/storage-sync.ts verify $src"
