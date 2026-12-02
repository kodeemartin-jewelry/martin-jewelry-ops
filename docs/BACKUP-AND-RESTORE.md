# Backup and restore plan

The app has two kinds of data, and a backup only counts if it has **both**:

1. **Records** in Postgres: customers, leads, work orders, quote versions, appointments, attachment records,
   activity history, staff list (plus staff log-ins in Supabase Auth).
2. **Files** in Supabase Storage: intake photos and appraisal PDFs in the private `ops-files` bucket.

Supabase's own database backups do **not** include Storage files, which is why the nightly script below
copies both.

## Layers

| Layer | What | How often | Kept |
|---|---|---|---|
| 1. Supabase Pro daily backups | Database only | Daily, automatic | 7 days |
| 2. Point-in-time recovery (optional Supabase add-on) | Database to the minute | Continuous | 7+ days |
| 3. `npm run backup` (this repo) | Database **and** all files, with checksums | Nightly | 30 nightly + 12 monthly |
| 4. Off-site copy | The layer-3 folder, encrypted | Nightly | Same as layer 3 |

Layer 3 + 4 is the one that protects against losing the Supabase project or account entirely.

## Nightly backup

Run on a trusted computer or small server (not Vercel) with `pg_dump` 15+, Node 20+, and a `.env` containing
`DATABASE_DIRECT_URL` (direct connection, port 5432), `NEXT_PUBLIC_SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY`.

```bash
npm run backup
# → backups/2026-12-02T090000Z/
#     database.dump      records (public + app schemas)
#     auth-users.dump    staff log-ins, so staff IDs still match after a restore
#     files/…            every uploaded file, same paths as in the bucket
#     manifest.json      file list with SHA-256 checksums
```

The script fails (non-zero exit) if any attachment record has no file, or any checksum is wrong.

Then copy the folder off-site, encrypted (for example `restic` or `rclone crypt` to a private bucket or a
Google Shared Drive only owners can open). **It contains customer data.** Don't put it in GitHub, email,
or a shared folder. Schedule it with cron / Task Scheduler, e.g. 2:30 AM Central:

```
30 2 * * *  cd /opt/martin-jewelry-ops && npm run backup && restic backup backups/ && find backups -maxdepth 1 -mtime +30 -exec rm -rf {} +
```

## Restore

Restore into a **new, empty Supabase project** first, check it, then switch the app over. This avoids
overwriting good data with a bad backup.

```bash
# .env points at the NEW project (DATABASE_DIRECT_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
npm run restore -- backups/2026-12-02T090000Z
```

What it does, in order:

1. Restores staff log-ins (auth users) so every record's "who did it" still points at the right person.
2. Applies the migrations (tables, rules, security, bucket).
3. Loads all records in one transaction with the app's triggers paused, so history, timestamps and
   quote stamps come back exactly as they were. Foreign keys are deferrable and checked at commit;
   if anything doesn't line up, nothing is loaded.
4. Uploads every file back to the same path, checking each checksum.

Then: update `DATABASE_URL` and the Supabase keys in Vercel, redeploy, sign in, open a few customers and
photos, and run `npx tsx scripts/storage-sync.ts verify <backup folder>`.

**Single mistaken change** (e.g. a record edited wrongly an hour ago): use point-in-time recovery if
enabled, or restore last night's backup into a scratch project and copy the one record over. History
rows show exactly what changed and who changed it.

## Monthly restore drill (15 minutes)

1. Restore last night's backup into a scratch Supabase project.
2. Compare counts of customers, work orders, quote versions, attachments and history rows with production.
3. Open three random work orders and their photos.
4. Delete the scratch project. Write the date and result in the ops log.

This exact drill was run during the prototype build: back up a seeded database, restore into a new
database as a non-superuser owner (like Supabase), and compare. Counts, a hash of every history row,
work order statuses, the next job number, and all 5 files matched, and row level security still blocked a
non-staff account in the restored copy.

## Lightspeed history

Until Lightspeed is retired, keep its own export (jobs + attachments) as a separate archive. See
[LIGHTSPEED-TRANSITION.md](LIGHTSPEED-TRANSITION.md).
