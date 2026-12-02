import type { Tx } from "../db-core";
import type {
  Activity, Appointment, Attachment, Customer, JobType, QuoteVersion, Staff, WorkOrder, WorkOrderStatus,
} from "../types";

export interface NewWorkOrderInput {
  customer_id: string;
  lead_id?: string | null;
  job_type: JobType;
  title: string;
  item_description: string;
  intake_condition: string;
  requires_quote: boolean;
  assigned_to?: string | null;
  target_date?: string | null;
  notes?: string;
  shopify_order_ref?: string | null;
}

export async function createWorkOrder(tx: Tx, input: NewWorkOrderInput): Promise<WorkOrder> {
  const [row] = await tx<WorkOrder[]>`
    insert into public.work_orders
      (customer_id, lead_id, job_type, title, item_description, intake_condition, requires_quote,
       assigned_to, target_date, notes, shopify_order_ref)
    values
      (${input.customer_id}, ${input.lead_id ?? null}, ${input.job_type}, ${input.title.trim()},
       ${input.item_description.trim()}, ${input.intake_condition.trim()}, ${input.requires_quote},
       ${input.assigned_to ?? null}, ${input.target_date ?? null}, ${input.notes ?? ""}, ${input.shopify_order_ref ?? null})
    returning *`;
  // Jobs that need a quote go straight to the jeweler's queue.
  if (input.requires_quote) {
    await setStatus(tx, row.id, "needs_quote");
    return { ...row, status: "needs_quote" };
  }
  return row;
}

export async function setStatus(tx: Tx, id: string, status: WorkOrderStatus, closedReason?: string) {
  await tx`
    update public.work_orders set status = ${status},
      closed_reason = case when ${status} = 'closed' then coalesce(${closedReason ?? null}, closed_reason) else null end
    where id = ${id}`;
}

/** Start a job that doesn't need a quote (e.g. a cleaning). */
export async function startWithoutQuote(tx: Tx, id: string) {
  await tx`update public.work_orders set requires_quote = false where id = ${id} and status = 'intake'`;
  await setStatus(tx, id, "in_progress");
}

export async function markReadyForPickup(tx: Tx, id: string) {
  await setStatus(tx, id, "ready_for_pickup");
}

export async function markPickedUp(tx: Tx, id: string) {
  await setStatus(tx, id, "closed", "picked_up");
}

export async function updateWorkOrderDetails(
  tx: Tx,
  id: string,
  input: Partial<Pick<WorkOrder, "assigned_to" | "target_date" | "notes" | "shopify_order_ref" | "title" | "item_description" | "intake_condition">>,
) {
  const [current] = await tx<WorkOrder[]>`select * from public.work_orders where id = ${id}`;
  if (!current) throw new Error("Work order not found");
  const next = { ...current, ...input };
  await tx`
    update public.work_orders set
      assigned_to = ${next.assigned_to}, target_date = ${next.target_date}, notes = ${next.notes},
      shopify_order_ref = ${next.shopify_order_ref || null}, title = ${next.title},
      item_description = ${next.item_description}, intake_condition = ${next.intake_condition}
    where id = ${id}`;
}

export type WorkOrderRow = WorkOrder & {
  first_name: string;
  last_name: string;
  assigned_name: string | null;
  latest_price: string | null;
  latest_version: number | null;
  photo_count: number;
};

export async function listWorkOrders(tx: Tx, opts: { status?: WorkOrderStatus | "open" | "all"; customerId?: string } = {}) {
  const status = opts.status ?? "open";
  return tx<WorkOrderRow[]>`
    select w.*, c.first_name, c.last_name, s.short_name as assigned_name,
      q.price as latest_price, q.version as latest_version,
      (select count(*)::int from public.attachments a where a.work_order_id = w.id and a.upload_status = 'uploaded') as photo_count
    from public.work_orders w
    join public.customers c on c.id = w.customer_id
    left join public.staff s on s.id = w.assigned_to
    left join lateral (
      select price, version from public.quote_versions where work_order_id = w.id order by version desc limit 1
    ) q on true
    where (${status} = 'all' or (${status} = 'open' and w.status <> 'closed') or w.status::text = ${status})
      and (${opts.customerId ?? null}::uuid is null or w.customer_id = ${opts.customerId ?? null})
    order by
      case w.status when 'ready_to_send' then 1 when 'needs_quote' then 2 when 'awaiting_approval' then 3
        when 'intake' then 4 when 'in_progress' then 5 when 'ready_for_pickup' then 6 else 7 end,
      w.target_date nulls last, w.created_at desc
    limit 300`;
}

export interface WorkOrderDetail {
  workOrder: WorkOrder;
  customer: Customer;
  assigned: Staff | null;
  quotes: (QuoteVersion & { created_name: string | null; sent_name: string | null; decided_name: string | null })[];
  attachments: (Attachment & { uploaded_name: string | null })[];
  activity: Activity[];
  appointments: Appointment[];
  emailLinks: { id: string; url: string; subject: string; vendor: string | null; created_at: Date }[];
}

export async function getWorkOrderDetail(tx: Tx, id: string): Promise<WorkOrderDetail | null> {
  const [workOrder] = await tx<WorkOrder[]>`select * from public.work_orders where id = ${id}`;
  if (!workOrder) return null;
  const [[customer], assignedRows, quotes, attachments, activity, appointments, emailLinks] = await Promise.all([
    tx<Customer[]>`select * from public.customers where id = ${workOrder.customer_id}`,
    tx<Staff[]>`select * from public.staff where id = ${workOrder.assigned_to}`,
    tx<WorkOrderDetail["quotes"]>`
      select q.*, c.short_name as created_name, s.short_name as sent_name, d.short_name as decided_name
      from public.quote_versions q
      left join public.staff c on c.id = q.created_by
      left join public.staff s on s.id = q.sent_by
      left join public.staff d on d.id = q.decided_by
      where q.work_order_id = ${id} order by q.version desc`,
    tx<WorkOrderDetail["attachments"]>`
      select a.*, s.short_name as uploaded_name from public.attachments a
      left join public.staff s on s.id = a.uploaded_by
      where a.work_order_id = ${id} order by a.created_at`,
    tx<Activity[]>`
      select a.*, s.short_name as actor_name from public.activity_log a
      left join public.staff s on s.id = a.actor_id
      where a.work_order_id = ${id} order by a.occurred_at desc, a.id desc`,
    tx<Appointment[]>`select * from public.appointments where work_order_id = ${id} order by starts_at`,
    tx<WorkOrderDetail["emailLinks"]>`select id, url, subject, vendor, created_at from public.email_links where work_order_id = ${id} order by created_at`,
  ]);
  return { workOrder, customer, assigned: assignedRows[0] ?? null, quotes, attachments, activity, appointments, emailLinks };
}

export async function addEmailLink(tx: Tx, workOrderId: string, url: string, subject: string, vendor: string | null) {
  await tx`insert into public.email_links (work_order_id, url, subject, vendor) values (${workOrderId}, ${url}, ${subject}, ${vendor})`;
}

export async function listStaff(tx: Tx): Promise<Staff[]> {
  return tx<Staff[]>`select * from public.staff where active order by role, full_name`;
}
