"use client";
import { useState, useTransition } from "react";
import { workOrderStepAction, cancelAppointmentAction, dismissSubmissionAction } from "@/app/actions";

export function CopyQuoteButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }
  return (
    <button type="button" onClick={copy} className="btn-primary w-full py-3">
      {copied ? "Copied. Paste it into Clientbook" : "Copy quote for Clientbook"}
    </button>
  );
}

type Step = Parameters<typeof workOrderStepAction>[1];

export function StepButton({ workOrderId, step, children, className = "btn-primary", confirmText }: {
  workOrderId: string; step: Step; children: React.ReactNode; className?: string; confirmText?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const run = () => start(async () => {
    const r = await workOrderStepAction(workOrderId, step);
    setConfirming(false);
    if (!r.ok) setError(r.error);
  });
  return (
    <div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{confirmText}</span>
          <button type="button" className="btn-danger py-1.5" onClick={run} disabled={pending}>Yes</button>
          <button type="button" className="btn-secondary py-1.5" onClick={() => setConfirming(false)}>No</button>
        </div>
      ) : (
        <button type="button" className={className} disabled={pending} onClick={() => (confirmText ? setConfirming(true) : run())}>
          {pending ? "Saving…" : children}
        </button>
      )}
      {error && <p className="mt-2 rounded-lg bg-rose px-3 py-2 text-sm text-rose-text">{error}</p>}
    </div>
  );
}

export function SmallAction({ kind, id, children }: { kind: "cancel_appt" | "dismiss_submission"; id: string; children: React.ReactNode }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className="text-xs font-semibold text-ink-muted underline hover:text-navy"
      onClick={() => start(async () => { kind === "cancel_appt" ? await cancelAppointmentAction(id) : await dismissSubmissionAction(id); })}>
      {pending ? "…" : children}
    </button>
  );
}
