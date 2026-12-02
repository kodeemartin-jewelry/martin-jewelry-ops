// LOCAL MODE ONLY: stands in for a Supabase signed upload URL. Disabled everywhere else.
import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { isLocalMode } from "@/lib/env";
import { getAttachment, MAX_BYTES } from "@/lib/services/attachments";
import { writeLocalFile } from "@/lib/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalMode()) return new NextResponse("Not found", { status: 404 });
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });
  const staff = await getStaff();
  if (!staff) return new NextResponse("Not found", { status: 404 });
  const a = await withStaff(staff.id, (tx) => getAttachment(tx, id));
  if (!a || a.upload_status === "uploaded") return new NextResponse("Not found", { status: 404 });

  // Simulate a flaky connection so the retry flow can be tried: add ?fail=1
  if (new URL(req.url).searchParams.get("fail") === "1") {
    return new NextResponse("Simulated network failure", { status: 503 });
  }
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length === 0 || body.length > MAX_BYTES) return new NextResponse("Bad size", { status: 413 });
  await writeLocalFile(a.storage_path, body);
  return new NextResponse(null, { status: 200 });
}
