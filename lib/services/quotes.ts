import type { Tx } from "../db-core";
import type { QuoteVersion } from "../types";
import { setStatus } from "./work-orders";

/**
 * The jeweler enters the exact customer-facing price, scope and turnaround.
 * Every call creates a new version; the database refuses edits to an existing one.
 */
export async function createQuoteVersion(
  tx: Tx,
  input: { work_order_id: string; price: string; scope: string; turnaround: string },
): Promise<QuoteVersion> {
  const [row] = await tx<QuoteVersion[]>`
    insert into public.quote_versions (work_order_id, version, price, scope, turnaround, created_by)
    values (${input.work_order_id}, 0, ${input.price}::numeric, ${input.scope.trim()}, ${input.turnaround.trim()}, auth.uid())
    returning *`;
  return row;
}

export async function markQuoteSent(tx: Tx, quoteId: string, followUpDate: string | null, via = "clientbook") {
  await tx`
    update public.quote_versions set status = 'sent', sent_via = ${via}, follow_up_date = ${followUpDate}
    where id = ${quoteId}`;
}

export async function recordDecision(
  tx: Tx,
  quoteId: string,
  decision: "approved" | "declined",
  opts: { note?: string; afterDecline?: "revise" | "close" | "wait"; followUpDate?: string | null } = {},
) {
  const [q] = await tx<QuoteVersion[]>`
    update public.quote_versions set status = ${decision}, decision_note = ${opts.note ?? null},
      follow_up_date = coalesce(${opts.followUpDate ?? null}::date, follow_up_date)
    where id = ${quoteId} returning *`;
  if (!q) throw new Error("Quote not found");
  if (decision === "declined") {
    if (opts.afterDecline === "revise") await setStatus(tx, q.work_order_id, "needs_quote");
    if (opts.afterDecline === "close") await setStatus(tx, q.work_order_id, "closed", "quote_declined");
  }
}

export async function setFollowUp(tx: Tx, quoteId: string, date: string | null) {
  await tx`update public.quote_versions set follow_up_date = ${date} where id = ${quoteId}`;
}

export type QuoteRow = QuoteVersion & {
  number: string;
  title: string;
  wo_status: string;
  first_name: string;
  last_name: string;
  customer_id: string;
  created_name: string | null;
  sent_name: string | null;
};

export async function listQuotes(tx: Tx, filter: "open" | "all" = "open") {
  return tx<QuoteRow[]>`
    select q.*, w.number, w.title, w.status as wo_status, c.first_name, c.last_name, c.id as customer_id,
      cs.short_name as created_name, ss.short_name as sent_name
    from public.quote_versions q
    join public.work_orders w on w.id = q.work_order_id
    join public.customers c on c.id = w.customer_id
    left join public.staff cs on cs.id = q.created_by
    left join public.staff ss on ss.id = q.sent_by
    where ${filter} = 'all' or q.status in ('ready_to_send', 'sent')
    order by case q.status when 'ready_to_send' then 1 when 'sent' then 2 else 3 end,
             q.follow_up_date nulls last, q.created_at desc
    limit 300`;
}
