// View one private file. The database decides (row level security) whether the signed-in
// user may see the attachment; non-staff get a 404 whether or not the file exists.
import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { isLocalMode } from "@/lib/env";
import { getAttachment } from "@/lib/services/attachments";
import { readLocalFile, signedViewUrl } from "@/lib/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notFound = new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!UUID.test(id)) return notFound;
  const staff = await getStaff();
  if (!staff) return notFound;
  const a = await withStaff(staff.id, (tx) => getAttachment(tx, id));
  if (!a || a.upload_status !== "uploaded") return notFound;

  const download = new URL(req.url).searchParams.get("download") === "1";
  if (isLocalMode()) {
    const body = await readLocalFile(a.storage_path);
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": a.mime_type,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${a.file_name.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const url = await signedViewUrl(a.storage_path, download ? a.file_name : undefined);
  return NextResponse.redirect(url, { headers: { "Cache-Control": "private, no-store" } });
}
