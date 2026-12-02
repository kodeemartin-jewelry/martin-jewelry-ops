import type { Tx } from "../db-core";
import type { Customer, IntakeSubmission, Lead, LeadSource, LeadStatus } from "../types";
import { createCustomer, findCustomerMatches } from "./customers";

export type LeadRow = Lead & {
  first_name: string | null;
  last_name: string | null;
  owner_name: string | null;
};

export async function listLeads(tx: Tx, filter: "active" | "all" = "active") {
  return tx<LeadRow[]>`
    select l.*, c.first_name, c.last_name, s.short_name as owner_name
    from public.leads l
    left join public.customers c on c.id = l.customer_id
    left join public.staff s on s.id = l.owner_id
    where ${filter} = 'all' or l.status not in ('won', 'lost')
    order by l.due_date nulls last, l.created_at desc limit 300`;
}

export interface LeadInput {
  customer_id: string;
  source: LeadSource;
  interest: string;
  details?: string;
  owner_id: string;
  next_step: string;
  due_date: string;
  intake_submission_id?: string | null;
}

export async function createLead(tx: Tx, input: LeadInput): Promise<Lead> {
  const [row] = await tx<Lead[]>`
    insert into public.leads (customer_id, source, interest, details, owner_id, next_step, due_date, intake_submission_id)
    values (${input.customer_id}, ${input.source}, ${input.interest.trim()}, ${input.details ?? ""},
            ${input.owner_id}, ${input.next_step.trim()}, ${input.due_date}, ${input.intake_submission_id ?? null})
    returning *`;
  return row;
}

export async function updateLead(
  tx: Tx,
  id: string,
  input: { status: LeadStatus; owner_id: string | null; next_step: string | null; due_date: string | null },
) {
  await tx`
    update public.leads set status = ${input.status}, owner_id = ${input.owner_id},
      next_step = ${input.next_step?.trim() || null}, due_date = ${input.due_date || null}
    where id = ${id}`;
}

// --------------------------------------------------------------------------
// Website intake (PowerfulForm / Ring Facet) review queue
// --------------------------------------------------------------------------

export interface IncomingSubmission {
  source: "powerfulform" | "ring_facet";
  external_submission_id?: string | null;
  email_message_id?: string | null;
  gmail_thread_id?: string | null;
  submitted_at: string;
  contact_name: string;
  contact_email?: string | null;
  contact_phone?: string | null;
  interest: string;
  message?: string;
  payload?: Record<string, unknown>;
}

/**
 * Add a submission to the review queue. Deduplicates on the form's submission ID or the
 * email Message-ID only. Two submissions in the same Gmail thread are still two requests.
 * Returns null when it was already queued.
 */
export async function enqueueSubmission(tx: Tx, s: IncomingSubmission): Promise<IntakeSubmission | null> {
  if (!s.external_submission_id && !s.email_message_id) {
    throw new Error("A submission needs its form submission ID or email Message-ID");
  }
  const rows = await tx<IntakeSubmission[]>`
    insert into public.intake_submissions
      (source, external_submission_id, email_message_id, gmail_thread_id, submitted_at,
       contact_name, contact_email, contact_phone, interest, message, payload)
    values (${s.source}, ${s.external_submission_id ?? null}, ${s.email_message_id ?? null}, ${s.gmail_thread_id ?? null},
            ${s.submitted_at}, ${s.contact_name}, ${s.contact_email ?? null}, ${s.contact_phone ?? null},
            ${s.interest}, ${s.message ?? ""}, ${tx.json((s.payload ?? {}) as never)})
    on conflict do nothing
    returning *`;
  return rows[0] ?? null;
}

export type QueueRow = IntakeSubmission & { matches: Pick<Customer, "id" | "first_name" | "last_name" | "email" | "phone">[] };

export async function listIntakeQueue(tx: Tx): Promise<QueueRow[]> {
  const rows = await tx<IntakeSubmission[]>`
    select * from public.intake_submissions where review_status = 'pending' order by submitted_at`;
  const out: QueueRow[] = [];
  for (const r of rows) {
    const matches = await findCustomerMatches(tx, r.contact_email, r.contact_phone);
    out.push({ ...r, matches });
  }
  return out;
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/);
  return { first: parts[0] ?? full, last: parts.slice(1).join(" ") };
}

/** Turn a reviewed submission into a lead, for an existing or a new customer. */
export async function importSubmission(
  tx: Tx,
  submissionId: string,
  input: { customer_id: string | "new"; owner_id: string; next_step: string; due_date: string },
): Promise<Lead> {
  const [s] = await tx<IntakeSubmission[]>`
    select * from public.intake_submissions where id = ${submissionId} and review_status = 'pending' for update`;
  if (!s) throw new Error("This submission was already reviewed");
  let customerId = input.customer_id;
  if (customerId === "new") {
    const { first, last } = splitName(s.contact_name);
    const c = await createCustomer(tx, { first_name: first, last_name: last, email: s.contact_email, phone: s.contact_phone });
    customerId = c.id;
  }
  const lead = await createLead(tx, {
    customer_id: customerId,
    source: s.source,
    interest: s.interest,
    details: s.message,
    owner_id: input.owner_id,
    next_step: input.next_step,
    due_date: input.due_date,
    intake_submission_id: s.id,
  });
  await tx`update public.intake_submissions set review_status = 'imported', lead_id = ${lead.id} where id = ${s.id}`;
  return lead;
}

export async function dismissSubmission(tx: Tx, submissionId: string) {
  await tx`update public.intake_submissions set review_status = 'dismissed' where id = ${submissionId} and review_status = 'pending'`;
}
