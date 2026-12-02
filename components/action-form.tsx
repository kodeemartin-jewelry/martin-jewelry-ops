"use client";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

type Result = { ok: true; data?: unknown } | { ok: false; error: string } | null;

export function SubmitButton({ children, className = "btn-primary", pendingText, name, value }: {
  children: React.ReactNode; className?: string; pendingText?: string; name?: string; value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}>
      {pending ? pendingText ?? "Saving…" : children}
    </button>
  );
}

/** A form bound to a server action, showing the error (or a short success note) inline. */
export function ActionForm<S extends Result>({ action, children, className = "", successText, resetOnSuccess = false, onSuccess }: {
  action: (prev: S | null, form: FormData) => Promise<S>;
  children: React.ReactNode;
  className?: string;
  successText?: string;
  resetOnSuccess?: boolean;
  onSuccess?: () => void;
}) {
  const [state, formAction] = useActionState<S | null, FormData>(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.();
    }
  }, [state, resetOnSuccess, onSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {state && !state.ok && (
        <p role="alert" className="mt-2 rounded-lg bg-rose px-3 py-2 text-sm text-rose-text">{state.error}</p>
      )}
      {state?.ok && successText && <p className="mt-2 text-sm text-[#24563A]">{successText}</p>}
    </form>
  );
}
