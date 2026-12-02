#!/usr/bin/env bash
# Nightly backup of BOTH the records (Postgres) and the uploaded files (Storage).
# Run from a trusted computer or server with .env filled in (see docs/BACKUP-AND-RESTORE.md).
# Output: backups/<timestamp>/{database.dump, auth-users.dump, files/, manifest.json}
set -euo pipefail
set -a; [ -f .env ] && . ./.env; set +a

: "${DATABASE_DIRECT_URL:?Set DATABASE_DIRECT_URL (the direct, non-pooler connection string)}"
stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
out="${BACKUP_DIR:-backups}/$stamp"
mkdir -p "$out"

echo "1/3 Dumping records…"
pg_dump "$DATABASE_DIRECT_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=app --file="$out/database.dump"
# Staff log-ins live in Supabase Auth. Keep the user list so staff IDs still match after a restore.
pg_dump "$DATABASE_DIRECT_URL" --format=custom --no-owner --no-privileges --data-only \
  --table=auth.users --table=auth.identities --file="$out/auth-users.dump"

echo "2/3 Downloading files…"
DATABASE_URL="$DATABASE_DIRECT_URL" npx tsx scripts/storage-sync.ts backup "$out"

echo "3/3 Verifying…"
pg_restore --list "$out/database.dump" > /dev/null
DATABASE_URL="$DATABASE_DIRECT_URL" npx tsx scripts/storage-sync.ts verify "$out"

echo "Backup complete: $out"
echo "Copy this folder to your off-site backup location (it contains customer data: keep it encrypted and private)."
