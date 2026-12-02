/**
 * Back up or restore the uploaded files (photos, appraisal PDFs) in the private bucket.
 *
 *   npx tsx scripts/storage-sync.ts backup  <dir>   # download every file + write manifest.json
 *   npx tsx scripts/storage-sync.ts restore <dir>   # upload files from a backup into the bucket
 *   npx tsx scripts/storage-sync.ts verify  <dir>   # check a backup against the attachments table
 *
 * Uses SUPABASE_SERVICE_ROLE_KEY (server-side only: run from a trusted computer, never the browser).
 * The list of files comes from public.attachments, so the backup matches the records exactly.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { makeClient } from "../lib/db-core";

const [mode, dir] = process.argv.slice(2);
if (!["backup", "restore", "verify"].includes(mode ?? "") || !dir) {
  console.error("Usage: storage-sync.ts backup|restore|verify <dir>");
  process.exit(1);
}
const bucket = process.env.STORAGE_BUCKET ?? "ops-files";
const local = process.env.AUTH_MODE === "local";
const sql = makeClient(process.env.DATABASE_URL!, 1);
const supa = local ? null : createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

type Entry = { id: string; storage_path: string; mime_type: string; size_bytes: number; sha256: string };

async function download(p: string): Promise<Buffer> {
  if (local) return readFile(path.join(process.env.LOCAL_STORAGE_DIR ?? ".local-storage", p));
  const { data, error } = await supa!.storage.from(bucket).download(p);
  if (error || !data) throw new Error(`${p}: ${error?.message}`);
  return Buffer.from(await data.arrayBuffer());
}

async function upload(p: string, body: Buffer, mime: string) {
  if (local) {
    const full = path.join(process.env.LOCAL_STORAGE_DIR ?? ".local-storage", p);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
    return;
  }
  const { error } = await supa!.storage.from(bucket).upload(p, body, { contentType: mime, upsert: true });
  if (error) throw new Error(`${p}: ${error.message}`);
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function main() {
  const filesDir = path.join(dir, "files");
  if (mode === "backup") {
    const rows = await sql<{ id: string; storage_path: string; mime_type: string }[]>`
      select id, storage_path, mime_type from public.attachments where upload_status = 'uploaded' order by created_at`;
    const manifest: Entry[] = [];
    let failed = 0;
    for (const r of rows) {
      try {
        const body = await download(r.storage_path);
        const out = path.join(filesDir, r.storage_path);
        await mkdir(path.dirname(out), { recursive: true });
        await writeFile(out, body);
        manifest.push({ ...r, size_bytes: body.length, sha256: sha(body) });
      } catch (e) {
        failed++;
        console.error("MISSING", (e as Error).message);
      }
    }
    await writeFile(path.join(dir, "manifest.json"), JSON.stringify({ createdAt: new Date().toISOString(), bucket, files: manifest }, null, 2));
    console.log(`Backed up ${manifest.length} of ${rows.length} files${failed ? `, ${failed} missing` : ""}.`);
    if (failed) process.exitCode = 2;
  } else {
    const { files } = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as { files: Entry[] };
    let bad = 0;
    for (const f of files) {
      const body = await readFile(path.join(filesDir, f.storage_path));
      if (sha(body) !== f.sha256) { bad++; console.error("CHECKSUM MISMATCH", f.storage_path); continue; }
      if (mode === "restore") await upload(f.storage_path, body, f.mime_type);
    }
    const rows = await sql<{ storage_path: string }[]>`select storage_path from public.attachments where upload_status = 'uploaded'`;
    const inBackup = new Set(files.map((f) => f.storage_path));
    const notCovered = rows.filter((r) => !inBackup.has(r.storage_path));
    console.log(`${mode === "restore" ? "Restored" : "Verified"} ${files.length - bad} files. ${bad} bad checksums. ${notCovered.length} attachment records have no file in this backup.`);
    if (bad || (mode === "verify" && notCovered.length)) process.exitCode = 2;
  }
  await sql.end();
}

main().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
