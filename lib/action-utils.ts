import "server-only";
import { NotAuthorizedError } from "./auth";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

/** Turn database / permission errors into messages staff can act on. */
export function friendlyError(e: unknown): string {
  if (e instanceof NotAuthorizedError) return e.message;
  const err = e as { code?: string; message?: string };
  if (err?.code === "42501" || /row-level security|permission denied/i.test(err?.message ?? "")) {
    return "Your role doesn't allow that. Ask an admin if you need access.";
  }
  if (err?.code === "23514" || err?.code === "P0001") {
    if (/leads_active_requirements/.test(err.message ?? "")) return "Active leads need an owner, a next step, and a due date.";
    if (/customers_contact_required/.test(err.message ?? "")) return "Add an email or a phone number for the customer.";
    return err.message ?? "That change isn't allowed.";
  }
  if (err?.code === "23505") return "That record already exists.";
  if (err?.code === "22P02") return "Something in the form isn't in the right format.";
  console.error(e);
  return "Something went wrong. Please try again.";
}

export async function attempt<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function optStr(form: FormData, key: string): string | null {
  return str(form, key) || null;
}
