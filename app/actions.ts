"use server";
// Every mutation in the app. Each one: (1) checks the signed-in user is active staff on the
// server, (2) validates input, (3) runs as that user so Postgres row level security and the
// workflow triggers have the final say.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireStaff, LOCAL_USER_COOKIE } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { isLocalMode } from "@/lib/env";
import { attempt, friendlyError, optStr, str, type ActionResult } from "@/lib/action-utils";
import { parsePriceInput, storeLocalToUtc } from "@/lib/format";
import { supabaseServer } from "@/lib/supabase/server";
import { createUploadUrl, fileExists } from "@/lib/storage";
import * as customers from "@/lib/services/customers";
import * as workOrders from "@/lib/services/work-orders";
import * as quotes from "@/lib/services/quotes";
import * as attachments from "@/lib/services/attachments";
import * as leads from "@/lib/services/leads";
import * as appts from "@/lib/services/appointments";
import type { AppointmentKind, JobType, LeadStatus } from "@/lib/types";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ------------------------------------------------------------------ auth

export async function signIn(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email: str(form, "email"), password: String(form.get("password") ?? "") });
  if (error) return { ok: false, error: "That email and password didn't match." };
  redirect("/");
}

export async function signOut() {
  if (isLocalMode()) {
    (await cookies()).delete(LOCAL_USER_COOKIE);
  } else {
    const supabase = await supabaseServer();
    await supabase.auth.signOut();
  }
  redirect("/login");
}

/** Local prototype only: pick which fictional staff member (or non-staff account) to be. */
export async function localSignIn(form: FormData) {
  if (!isLocalMode()) throw new Error("Not available");
  const id = uuid.parse(str(form, "user_id"));
  (await cookies()).set(LOCAL_USER_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/");
}

// ------------------------------------------------------------------ search

export async function searchAction(q: string) {
  const me = await requireStaff();
  return withStaff(me.id, (tx) => customers.searchAll(tx, q.slice(0, 80)));
}

// ------------------------------------------------------------------ customers

export async function createCustomerAction(_prev: ActionResult<{ id: string }> | null, form: FormData): Promise<ActionResult<{ id: string }>> {
  const result = await attempt(async () => {
    const me = await requireStaff();
    if (!str(form, "first_name")) throw Object.assign(new Error("First name is required."), { code: "P0001" });
    const c = await withStaff(me.id, (tx) => customers.createCustomer(tx, {
      first_name: str(form, "first_name"), last_name: str(form, "last_name"),
      email: optStr(form, "email"), phone: optStr(form, "phone"), notes: str(form, "notes"),
    }));
    return { id: c.id };
  });
  if (result.ok && form.get("then") === "work-order") redirect(`/work-orders/new?customer=${result.data!.id}`);
  if (result.ok) redirect(`/customers/${result.data!.id}`);
  return result;
}

export async function updateCustomerAction(id: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    await withStaff(me.id, (tx) => customers.updateCustomer(tx, uuid.parse(id), {
      first_name: str(form, "first_name"), last_name: str(form, "last_name"),
      email: optStr(form, "email"), phone: optStr(form, "phone"), notes: str(form, "notes"),
      clientbook_url: optStr(form, "clientbook_url"),
    }));
  });
  revalidatePath(`/customers/${id}`);
  return r.ok ? { ok: true } : r;
}

// ------------------------------------------------------------------ work orders

const jobTypes = ["repair", "appraisal", "cleaning", "custom_design"] as const;

export async function createWorkOrderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let newId = "";
  const r = await attempt(async () => {
    const me = await requireStaff();
    const jobType = z.enum(jobTypes).parse(str(form, "job_type")) as JobType;
    const fields = {
      customer_id: uuid.parse(str(form, "customer_id")),
      title: str(form, "title"),
      item_description: str(form, "item_description"),
      intake_condition: str(form, "intake_condition"),
    };
    if (!fields.title || !fields.item_description || !fields.intake_condition) {
      throw Object.assign(new Error("Add a title, item description, and intake condition."), { code: "P0001" });
    }
    const wo = await withStaff(me.id, (tx) => workOrders.createWorkOrder(tx, {
      ...fields,
      lead_id: optStr(form, "lead_id"),
      job_type: jobType,
      requires_quote: form.get("requires_quote") === "on",
      assigned_to: optStr(form, "assigned_to"),
      target_date: optStr(form, "target_date"),
      notes: str(form, "notes"),
      shopify_order_ref: optStr(form, "shopify_order_ref"),
    }));
    newId = wo.id;
  });
  if (!r.ok) return r;
  redirect(`/work-orders/${newId}?created=1`);
}

export async function updateWorkOrderAction(id: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    const target = optStr(form, "target_date");
    if (target) isoDate.parse(target);
    await withStaff(me.id, (tx) => workOrders.updateWorkOrderDetails(tx, uuid.parse(id), {
      assigned_to: optStr(form, "assigned_to"),
      target_date: target,
      notes: str(form, "notes"),
      shopify_order_ref: optStr(form, "shopify_order_ref"),
    }));
  });
  revalidatePath(`/work-orders/${id}`);
  return r.ok ? { ok: true } : r;
}

type WorkOrderStep = "start_no_quote" | "send_to_jeweler" | "ready_for_pickup" | "picked_up" | "cancel" | "reopen";

export async function workOrderStepAction(id: string, step: WorkOrderStep): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    await withStaff(me.id, async (tx) => {
      const woId = uuid.parse(id);
      if (step === "start_no_quote") return workOrders.startWithoutQuote(tx, woId);
      if (step === "send_to_jeweler") return workOrders.setStatus(tx, woId, "needs_quote");
      if (step === "ready_for_pickup") return workOrders.markReadyForPickup(tx, woId);
      if (step === "picked_up") return workOrders.markPickedUp(tx, woId);
      if (step === "cancel") return workOrders.setStatus(tx, woId, "closed", "canceled");
      if (step === "reopen") return workOrders.setStatus(tx, woId, "in_progress");
    });
  });
  revalidatePath(`/work-orders/${id}`);
  revalidatePath("/");
  return r.ok ? { ok: true } : r;
}

export async function addEmailLinkAction(id: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    const url = str(form, "url");
    if (!/^https:\/\/mail\.google\.com\//.test(url)) {
      throw Object.assign(new Error("Paste a Gmail link (starts with https://mail.google.com/)."), { code: "P0001" });
    }
    await withStaff(me.id, (tx) => workOrders.addEmailLink(tx, uuid.parse(id), url, str(form, "subject") || "Vendor email", optStr(form, "vendor")));
  });
  revalidatePath(`/work-orders/${id}`);
  return r.ok ? { ok: true } : r;
}

// ------------------------------------------------------------------ quotes

export async function createQuoteAction(workOrderId: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff(["jeweler", "admin"]);
    const price = parsePriceInput(str(form, "price"));
    if (!price) throw Object.assign(new Error("Enter the price like 145 or 145.00."), { code: "P0001" });
    const scope = str(form, "scope");
    const turnaround = str(form, "turnaround");
    if (!scope || !turnaround) throw Object.assign(new Error("Scope and turnaround are required."), { code: "P0001" });
    await withStaff(me.id, (tx) => quotes.createQuoteVersion(tx, { work_order_id: uuid.parse(workOrderId), price, scope, turnaround }));
  });
  revalidatePath(`/work-orders/${workOrderId}`);
  return r.ok ? { ok: true } : r;
}

export async function markQuoteSentAction(workOrderId: string, quoteId: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff(["customer_relations", "admin"]);
    const follow = optStr(form, "follow_up_date");
    if (follow) isoDate.parse(follow);
    await withStaff(me.id, (tx) => quotes.markQuoteSent(tx, uuid.parse(quoteId), follow, str(form, "via") || "clientbook"));
  });
  revalidatePath(`/work-orders/${workOrderId}`);
  return r.ok ? { ok: true } : r;
}

export async function recordDecisionAction(workOrderId: string, quoteId: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff(["customer_relations", "admin"]);
    const decision = z.enum(["approved", "declined"]).parse(str(form, "decision"));
    const after = z.enum(["revise", "close", "wait"]).catch("wait").parse(str(form, "after_decline"));
    const follow = optStr(form, "follow_up_date");
    if (follow) isoDate.parse(follow);
    await withStaff(me.id, (tx) => quotes.recordDecision(tx, uuid.parse(quoteId), decision, {
      note: optStr(form, "note") ?? undefined, afterDecline: after, followUpDate: follow,
    }));
  });
  revalidatePath(`/work-orders/${workOrderId}`);
  return r.ok ? { ok: true } : r;
}

export async function setFollowUpAction(workOrderId: string, quoteId: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff(["customer_relations", "admin"]);
    const follow = optStr(form, "follow_up_date");
    if (follow) isoDate.parse(follow);
    await withStaff(me.id, (tx) => quotes.setFollowUp(tx, uuid.parse(quoteId), follow));
  });
  revalidatePath(`/work-orders/${workOrderId}`);
  return r.ok ? { ok: true } : r;
}

// ------------------------------------------------------------------ uploads

export async function startUploadAction(input: { workOrderId: string; fileName: string; mimeType: string; size: number }):
  Promise<ActionResult<{ attachmentId: string; uploadUrl: string }>> {
  return attempt(async () => {
    const me = await requireStaff();
    const a = await withStaff(me.id, (tx) => attachments.registerAttachment(tx, {
      work_order_id: uuid.parse(input.workOrderId),
      file_name: input.fileName.slice(0, 200),
      mime_type: input.mimeType,
      size_bytes: input.size,
    }));
    return { attachmentId: a.id, uploadUrl: await createUploadUrl(a.id, a.storage_path) };
  });
}

export async function retryUploadAction(attachmentId: string): Promise<ActionResult<{ attachmentId: string; uploadUrl: string }>> {
  return attempt(async () => {
    const me = await requireStaff();
    const a = await withStaff(me.id, (tx) => attachments.markRetrying(tx, uuid.parse(attachmentId)));
    if (!a) throw Object.assign(new Error("This file is already uploaded."), { code: "P0001" });
    return { attachmentId: a.id, uploadUrl: await createUploadUrl(a.id, a.storage_path) };
  });
}

export async function finishUploadAction(attachmentId: string, success: boolean, error?: string): Promise<ActionResult> {
  try {
    const me = await requireStaff();
    const a = await withStaff(me.id, (tx) => attachments.getAttachment(tx, uuid.parse(attachmentId)));
    if (!a) return { ok: false, error: "File not found" };
    if (success && (await fileExists(a.storage_path))) {
      await withStaff(me.id, (tx) => attachments.markUploaded(tx, a.id));
    } else {
      await withStaff(me.id, (tx) => attachments.markFailed(tx, a.id, error ?? "Upload did not complete"));
      if (success) return { ok: false, error: "The upload didn't reach storage. Tap Retry." };
    }
    if (a.work_order_id) revalidatePath(`/work-orders/${a.work_order_id}`);
    revalidatePath(`/customers/${a.customer_id}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

// ------------------------------------------------------------------ leads + intake

const leadStatuses = ["new", "contacted", "quoted", "appointment_set", "won", "lost"] as const;
const leadSources = ["powerfulform", "ring_facet", "clientbook", "walk_in", "phone", "email", "other"] as const;

export async function createLeadAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    await withStaff(me.id, (tx) => leads.createLead(tx, {
      customer_id: uuid.parse(str(form, "customer_id")),
      source: z.enum(leadSources).parse(str(form, "source")),
      interest: str(form, "interest"),
      details: str(form, "details"),
      owner_id: uuid.parse(str(form, "owner_id")),
      next_step: str(form, "next_step"),
      due_date: isoDate.parse(str(form, "due_date")),
    }));
  });
  revalidatePath("/leads");
  return r.ok ? { ok: true } : r;
}

export async function updateLeadAction(id: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    await withStaff(me.id, (tx) => leads.updateLead(tx, uuid.parse(id), {
      status: z.enum(leadStatuses).parse(str(form, "status")) as LeadStatus,
      owner_id: optStr(form, "owner_id"),
      next_step: optStr(form, "next_step"),
      due_date: optStr(form, "due_date"),
    }));
  });
  revalidatePath("/leads");
  revalidatePath("/");
  return r.ok ? { ok: true } : r;
}

export async function importSubmissionAction(submissionId: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff(["customer_relations", "admin"]);
    const customerChoice = str(form, "customer_id");
    await withStaff(me.id, (tx) => leads.importSubmission(tx, uuid.parse(submissionId), {
      customer_id: customerChoice === "new" ? "new" : uuid.parse(customerChoice),
      owner_id: uuid.parse(str(form, "owner_id")),
      next_step: str(form, "next_step"),
      due_date: isoDate.parse(str(form, "due_date")),
    }));
  });
  revalidatePath("/leads");
  revalidatePath("/");
  return r.ok ? { ok: true } : r;
}

export async function dismissSubmissionAction(submissionId: string): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff(["customer_relations", "admin"]);
    await withStaff(me.id, (tx) => leads.dismissSubmission(tx, uuid.parse(submissionId)));
  });
  revalidatePath("/leads");
  return r.ok ? { ok: true } : r;
}

// ------------------------------------------------------------------ appointments

const apptKinds = ["ring_consult", "custom_consult", "appraisal", "repair_drop_off", "pickup", "design_review", "other"] as const;

export async function createAppointmentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    const date = isoDate.parse(str(form, "date"));
    const time = z.string().regex(/^\d{2}:\d{2}$/).parse(str(form, "time"));
    const minutes = z.coerce.number().int().min(5).max(480).parse(str(form, "minutes") || "30");
    const start = storeLocalToUtc(date, time);
    await withStaff(me.id, (tx) => appts.createAppointment(tx, {
      customer_id: uuid.parse(str(form, "customer_id")),
      lead_id: optStr(form, "lead_id"),
      work_order_id: optStr(form, "work_order_id"),
      kind: z.enum(apptKinds).parse(str(form, "kind")) as AppointmentKind,
      starts_at: start,
      ends_at: new Date(start.getTime() + minutes * 60000),
      staff_id: optStr(form, "staff_id"),
      notes: str(form, "notes"),
      booked_via: str(form, "booked_via") === "clientbook" ? "clientbook" : "manual",
    }));
  });
  revalidatePath("/appointments");
  revalidatePath("/");
  return r.ok ? { ok: true } : r;
}

export async function cancelAppointmentAction(id: string): Promise<ActionResult> {
  const r = await attempt(async () => {
    const me = await requireStaff();
    await withStaff(me.id, (tx) => appts.cancelAppointment(tx, uuid.parse(id)));
  });
  revalidatePath("/appointments");
  revalidatePath("/");
  return r.ok ? { ok: true } : r;
}
