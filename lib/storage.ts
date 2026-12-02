// Private file storage. Production: a private Supabase Storage bucket, accessed with the
// signed-in user's session so storage policies apply. Local mode: a folder on disk.
// Files are never served from a public URL; the app hands out short-lived signed links
// only after the database confirms the viewer is staff.
import "server-only";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { env, isLocalMode } from "./env";
import { supabaseServer } from "./supabase/server";

function localFile(storagePath: string): string {
  const root = path.resolve(env.localStorageDir);
  const full = path.resolve(root, storagePath);
  if (!full.startsWith(root + path.sep)) throw new Error("Bad path");
  return full;
}

/** Where the browser should PUT the file bytes. */
export async function createUploadUrl(attachmentId: string, storagePath: string): Promise<string> {
  if (isLocalMode()) return `/api/local-upload/${attachmentId}`;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.storage.from(env.storageBucket).createSignedUploadUrl(storagePath, { upsert: true });
  if (error || !data) throw new Error(error?.message ?? "Could not prepare upload");
  return data.signedUrl;
}

/** Confirm the bytes actually landed before the attachment is marked uploaded. */
export async function fileExists(storagePath: string): Promise<boolean> {
  if (isLocalMode()) {
    try {
      return (await stat(localFile(storagePath))).size > 0;
    } catch {
      return false;
    }
  }
  const supabase = await supabaseServer();
  const dir = storagePath.split("/").slice(0, -1).join("/");
  const name = storagePath.split("/").pop()!;
  const { data } = await supabase.storage.from(env.storageBucket).list(dir, { search: name, limit: 1 });
  return Boolean(data?.some((f) => f.name === name));
}

export async function writeLocalFile(storagePath: string, body: Buffer) {
  const full = localFile(storagePath);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, body);
}

export async function readLocalFile(storagePath: string): Promise<Buffer> {
  return readFile(localFile(storagePath));
}

/** A 60-second signed link for viewing one private file. */
export async function signedViewUrl(storagePath: string, download?: string): Promise<string> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.storage.from(env.storageBucket).createSignedUrl(storagePath, 60, download ? { download } : undefined);
  if (error || !data) throw new Error(error?.message ?? "Could not open file");
  return data.signedUrl;
}
