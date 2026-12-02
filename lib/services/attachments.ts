import type { Tx } from "../db-core";
import type { Attachment, AttachmentKind } from "../types";

export const ALLOWED_MIME = ["image/jpeg", "image/png", "image/heic", "image/heif", "image/webp", "application/pdf"];
export const MAX_BYTES = 25 * 1024 * 1024;

function safeName(name: string): string {
  const cleaned = name.normalize("NFKD").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").slice(-80);
  return cleaned || "file";
}

/**
 * Register a file before upload. The row (and its storage path) is created once;
 * a failed upload is retried against the same row, so the file is never duplicated.
 */
export async function registerAttachment(
  tx: Tx,
  input: { work_order_id: string; file_name: string; mime_type: string; size_bytes: number; kind?: AttachmentKind },
): Promise<Attachment> {
  if (!ALLOWED_MIME.includes(input.mime_type)) throw new Error("Only photos (JPG, PNG, HEIC, WebP) and PDFs can be uploaded");
  if (input.size_bytes <= 0 || input.size_bytes > MAX_BYTES) throw new Error("Files must be under 25 MB");
  const [wo] = await tx<{ id: string; customer_id: string }[]>`
    select id, customer_id from public.work_orders where id = ${input.work_order_id}`;
  if (!wo) throw new Error("Work order not found");
  const kind: AttachmentKind = input.kind ?? (input.mime_type === "application/pdf" ? "appraisal_pdf" : "photo");
  const [id] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
  const path = `customers/${wo.customer_id}/work-orders/${wo.id}/${id.id}-${safeName(input.file_name)}`;
  const [row] = await tx<Attachment[]>`
    insert into public.attachments (id, customer_id, work_order_id, kind, file_name, mime_type, size_bytes, storage_path)
    values (${id.id}, ${wo.customer_id}, ${wo.id}, ${kind}, ${input.file_name}, ${input.mime_type}, ${input.size_bytes}, ${path})
    returning *`;
  return row;
}

export async function getAttachment(tx: Tx, id: string): Promise<Attachment | null> {
  const [row] = await tx<Attachment[]>`select * from public.attachments where id = ${id}`;
  return row ?? null;
}

export async function markUploaded(tx: Tx, id: string) {
  await tx`update public.attachments set upload_status = 'uploaded', last_error = null where id = ${id}`;
}

export async function markFailed(tx: Tx, id: string, error: string) {
  await tx`update public.attachments set upload_status = 'failed', last_error = ${error.slice(0, 500)}
           where id = ${id} and upload_status <> 'uploaded'`;
}

export async function markRetrying(tx: Tx, id: string): Promise<Attachment | null> {
  const [row] = await tx<Attachment[]>`
    update public.attachments set upload_status = 'pending', upload_attempts = upload_attempts + 1
    where id = ${id} and upload_status <> 'uploaded' returning *`;
  return row ?? null;
}
