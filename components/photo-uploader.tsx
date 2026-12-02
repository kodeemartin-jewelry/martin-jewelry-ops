"use client";
// Take or choose several photos (or appraisal PDFs) on a phone or computer.
// Each file is registered once, uploaded straight to private storage, then confirmed.
// If a file fails (weak signal at the counter), it stays listed with a Retry button that
// re-uploads to the SAME record, so nothing is duplicated.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { finishUploadAction, retryUploadAction, startUploadAction } from "@/app/actions";

type Item = { key: string; file?: File; name: string; attachmentId?: string; state: "uploading" | "failed" | "done"; error?: string };

const ACCEPT = "image/jpeg,image/png,image/heic,image/heif,image/webp,application/pdf";

async function put(url: string, file: File) {
  const res = await fetch(url, { method: "PUT", body: file, headers: { "content-type": file.type, "x-upsert": "true" } });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}

export function PhotoUploader({ workOrderId, failed = [], variant = "tile" }: {
  workOrderId: string;
  failed?: { id: string; file_name: string; last_error: string | null }[];
  variant?: "tile" | "button";
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const retryInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>(
    failed.map((f) => ({ key: f.id, name: f.file_name, attachmentId: f.id, state: "failed", error: f.last_error ?? undefined })),
  );
  const [retryTarget, setRetryTarget] = useState<string | null>(null);
  const simulateFailure = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("simulateUploadFailure") === "1";

  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function upload(file: File, key: string, existingId?: string) {
    patch(key, { state: "uploading", error: undefined });
    let attachmentId = existingId;
    try {
      const start = existingId
        ? await retryUploadAction(existingId)
        : await startUploadAction({ workOrderId, fileName: file.name, mimeType: file.type || "application/octet-stream", size: file.size });
      if (!start.ok) throw new Error(start.error);
      attachmentId = start.data!.attachmentId;
      patch(key, { attachmentId });
      const url = simulateFailure && !existingId ? `${start.data!.uploadUrl}?fail=1` : start.data!.uploadUrl;
      await put(url, file);
      const done = await finishUploadAction(attachmentId, true);
      if (!done.ok) throw new Error(done.error);
      patch(key, { state: "done" });
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Upload failed";
      if (attachmentId) await finishUploadAction(attachmentId, false, msg);
      patch(key, { state: "failed", error: msg });
    }
  }

  function onPick(files: FileList | null) {
    if (!files) return;
    const list = Array.from(files);
    const fresh = list.map((f, i) => ({ key: `${Date.now()}-${i}`, file: f, name: f.name, state: "uploading" as const }));
    setItems((xs) => [...xs, ...fresh]);
    fresh.forEach((it) => upload(it.file!, it.key));
    if (input.current) input.current.value = "";
  }

  function retry(item: Item) {
    if (item.file) return upload(item.file, item.key, item.attachmentId);
    // After a page reload the browser no longer has the file: ask for it again.
    setRetryTarget(item.key);
    retryInput.current?.click();
  }

  const visible = items.filter((i) => i.state !== "done");

  return (
    <div>
      <input ref={input} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => onPick(e.target.files)} />
      <input ref={retryInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => {
        const f = e.target.files?.[0];
        const item = items.find((i) => i.key === retryTarget);
        if (f && item) { patch(item.key, { file: f }); upload(f, item.key, item.attachmentId); }
        e.target.value = "";
      }} />
      {variant === "tile" ? (
        <button type="button" onClick={() => input.current?.click()}
          className="flex aspect-square w-full flex-col items-center justify-center rounded-lg border-2 border-dashed border-navy-300 bg-baby-50 text-sm font-semibold text-navy hover:bg-baby">
          <span className="text-lg leading-none">+</span>Add photo
        </button>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => input.current?.click()}>+ Upload photos or PDF</button>
      )}
      {visible.length > 0 && (
        <ul className="col-span-full mt-2 space-y-1.5">
          {visible.map((i) => (
            <li key={i.key} className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs ${i.state === "failed" ? "bg-rose text-rose-text" : "bg-baby-50"}`}>
              <span className="truncate">{i.name} · {i.state === "uploading" ? "Uploading…" : `Failed${i.error ? `: ${i.error}` : ""}`}</span>
              {i.state === "failed" && (
                <button type="button" onClick={() => retry(i)} className="shrink-0 rounded bg-white px-2 py-0.5 font-semibold text-navy">Retry</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
