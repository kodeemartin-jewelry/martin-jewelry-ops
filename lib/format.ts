import type { AppointmentKind, JobType, LeadSource, LeadStatus, StaffRole, WorkOrderStatus } from "./types";

export const STORE_TZ = "America/Chicago";

/**
 * Format an exact price string such as "1250.00" as "$1,250.00".
 * Pure string handling: no floating point math, no rounding, no markup.
 */
export function formatPrice(price: string): string {
  const [whole, frac = "00"] = price.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${withCommas}.${(frac + "00").slice(0, 2)}`;
}

/** Validate what the jeweler typed. Returns "1250.00" style or null. Never rounds. */
export function parsePriceInput(input: string): string | null {
  const cleaned = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [w, f = ""] = cleaned.split(".");
  return `${String(Number(w))}.${(f + "00").slice(0, 2)}`;
}

export function todayInStore(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday for a YYYY-MM-DD date */
export function weekday(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay();
}

export function formatDate(isoDate: string | null, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  if (!isoDate) return "—";
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

export function formatDateTime(d: Date | string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-US", {
    timeZone: STORE_TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export function formatTime(d: Date | string): string {
  return new Date(d).toLocaleTimeString("en-US", { timeZone: STORE_TZ, hour: "numeric", minute: "2-digit" });
}

export function dateOf(d: Date | string): string {
  return todayInStore(new Date(d));
}

export function relativeDay(d: Date | string, now = new Date()): string {
  const day = dateOf(d);
  const today = todayInStore(now);
  const time = formatTime(d);
  if (day === today) return `Today, ${time}`;
  if (day === addDays(today, -1)) return `Yesterday, ${time}`;
  return formatDateTime(d);
}

/** Convert a store-local date + "HH:MM" to a UTC Date (handles CST/CDT). */
export function storeLocalToUtc(isoDate: string, hhmm: string): Date {
  const guess = new Date(`${isoDate}T${hhmm}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: STORE_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess.getTime() - (asLocal - guess.getTime()));
}

export const STATUS_LABEL: Record<WorkOrderStatus, string> = {
  intake: "Intake",
  needs_quote: "Needs quote",
  ready_to_send: "Ready to send",
  awaiting_approval: "Awaiting approval",
  in_progress: "In progress",
  ready_for_pickup: "Ready for pickup",
  closed: "Closed",
};

export const JOB_TYPE_LABEL: Record<JobType, string> = {
  repair: "Repair",
  appraisal: "Appraisal",
  cleaning: "Cleaning",
  custom_design: "Custom design",
};

export const SOURCE_LABEL: Record<LeadSource, string> = {
  powerfulform: "PowerfulForm",
  ring_facet: "Ring Facet",
  clientbook: "Clientbook",
  walk_in: "Walk-in",
  phone: "Phone",
  email: "Email",
  other: "Other",
};

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New lead",
  contacted: "Contacted",
  quoted: "Quoted",
  appointment_set: "Appointment set",
  won: "Won",
  lost: "Lost",
};

export const APPT_LABEL: Record<AppointmentKind, string> = {
  ring_consult: "Ring consult",
  custom_consult: "Custom consult",
  appraisal: "Appraisal",
  repair_drop_off: "Repair drop-off",
  pickup: "Pickup",
  design_review: "Design review",
  other: "Appointment",
};

export const ROLE_LABEL: Record<StaffRole, string> = {
  admin: "Admin",
  customer_relations: "Customer relations",
  jeweler: "Jeweler",
};

export function customerName(c: { first_name: string; last_name: string }): string {
  return `${c.first_name} ${c.last_name}`.trim();
}

export function customerShortName(c: { first_name: string; last_name: string }): string {
  return c.last_name ? `${c.first_name} ${c.last_name[0]}.` : c.first_name;
}
