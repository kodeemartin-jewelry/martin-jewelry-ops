import type { Tx } from "../db-core";
import type { Activity, Appointment, Attachment, Customer, Lead, QuoteVersion, WorkOrder } from "../types";

export interface NewCustomerInput {
  first_name: string;
  last_name: string;
  email?: string | null;
  phone?: string | null;
  notes?: string;
}

export async function createCustomer(tx: Tx, input: NewCustomerInput): Promise<Customer> {
  const [row] = await tx<Customer[]>`
    insert into public.customers (first_name, last_name, email, phone, notes)
    values (${input.first_name.trim()}, ${input.last_name.trim()}, ${input.email?.trim() || null},
            ${input.phone?.trim() || null}, ${input.notes ?? ""})
    returning *`;
  return row;
}

export async function updateCustomer(tx: Tx, id: string, input: NewCustomerInput & { clientbook_url?: string | null }) {
  await tx`
    update public.customers set
      first_name = ${input.first_name.trim()}, last_name = ${input.last_name.trim()},
      email = ${input.email?.trim() || null}, phone = ${input.phone?.trim() || null},
      notes = ${input.notes ?? ""}, clientbook_url = ${input.clientbook_url?.trim() || null}
    where id = ${id}`;
}

export async function getCustomer(tx: Tx, id: string): Promise<Customer | null> {
  const [row] = await tx<Customer[]>`select * from public.customers where id = ${id}`;
  return row ?? null;
}

/** Possible existing matches for a new contact, by email or phone digits. */
export async function findCustomerMatches(tx: Tx, email: string | null, phone: string | null): Promise<Customer[]> {
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);
  return tx<Customer[]>`
    select * from public.customers
    where (${email}::text is not null and email = ${email}::citext)
       or (${digits} <> '' and right(phone_digits, 10) = ${digits})
    order by created_at limit 5`;
}

export interface SearchResult {
  kind: "customer" | "work_order";
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

/** Search by customer name, phone, email, or job number. */
export async function searchAll(tx: Tx, rawQuery: string): Promise<SearchResult[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const digits = q.replace(/\D/g, "");
  const jobNumber = q.toUpperCase().replace(/^#/, "").replace(/^(MJ)?-?(\d+)$/, "MJ-$2");

  const customers = await tx<(Customer & { open_jobs: number })[]>`
    select c.*, (select count(*)::int from public.work_orders w where w.customer_id = c.id and w.status <> 'closed') as open_jobs
    from public.customers c
    where (c.first_name || ' ' || c.last_name) ilike ${like}
       or c.email::text ilike ${like}
       or (${digits.length >= 3} and c.phone_digits like ${"%" + digits + "%"})
    order by c.last_name, c.first_name limit 8`;

  const orders = await tx<(WorkOrder & { first_name: string; last_name: string })[]>`
    select w.*, c.first_name, c.last_name from public.work_orders w
    join public.customers c on c.id = w.customer_id
    where w.number = ${jobNumber} or w.number ilike ${like} or w.title ilike ${like}
    order by w.created_at desc limit 8`;

  return [
    ...orders.map((w) => ({
      kind: "work_order" as const,
      id: w.id,
      title: `#${w.number} · ${w.title}`,
      subtitle: `${w.first_name} ${w.last_name}`,
      href: `/work-orders/${w.id}`,
    })),
    ...customers.map((c) => ({
      kind: "customer" as const,
      id: c.id,
      title: `${c.first_name} ${c.last_name}`,
      subtitle: [c.phone, c.email, c.open_jobs ? `${c.open_jobs} open job${c.open_jobs > 1 ? "s" : ""}` : null].filter(Boolean).join(" · "),
      href: `/customers/${c.id}`,
    })),
  ];
}

export async function listCustomers(tx: Tx, q?: string) {
  const like = q ? `%${q.trim()}%` : null;
  const digits = (q ?? "").replace(/\D/g, "");
  return tx<(Customer & { open_jobs: number; last_activity: Date | null })[]>`
    select c.*,
      (select count(*)::int from public.work_orders w where w.customer_id = c.id and w.status <> 'closed') as open_jobs,
      (select max(occurred_at) from public.activity_log a where a.customer_id = c.id) as last_activity
    from public.customers c
    where ${like}::text is null
       or (c.first_name || ' ' || c.last_name) ilike ${like}
       or c.email::text ilike ${like}
       or (${digits.length >= 3} and c.phone_digits like ${"%" + digits + "%"})
    order by last_activity desc nulls last limit 200`;
}

export interface CustomerHistory {
  customer: Customer;
  workOrders: WorkOrder[];
  leads: (Lead & { owner_name: string | null })[];
  appointments: Appointment[];
  quotes: (QuoteVersion & { work_order_number: string; title: string })[];
  attachments: (Attachment & { work_order_number: string | null })[];
  activity: Activity[];
}

export async function getCustomerHistory(tx: Tx, id: string): Promise<CustomerHistory | null> {
  const customer = await getCustomer(tx, id);
  if (!customer) return null;
  const [workOrders, leads, appointments, quotes, attachments, activity] = await Promise.all([
    tx<WorkOrder[]>`select * from public.work_orders where customer_id = ${id} order by created_at desc`,
    tx<(Lead & { owner_name: string | null })[]>`
      select l.*, s.short_name as owner_name from public.leads l left join public.staff s on s.id = l.owner_id
      where l.customer_id = ${id} order by l.created_at desc`,
    tx<Appointment[]>`select * from public.appointments where customer_id = ${id} order by starts_at desc`,
    tx<(QuoteVersion & { work_order_number: string; title: string })[]>`
      select q.*, w.number as work_order_number, w.title from public.quote_versions q
      join public.work_orders w on w.id = q.work_order_id
      where w.customer_id = ${id} order by q.created_at desc`,
    tx<(Attachment & { work_order_number: string | null })[]>`
      select a.*, w.number as work_order_number from public.attachments a
      left join public.work_orders w on w.id = a.work_order_id
      where a.customer_id = ${id} and a.upload_status = 'uploaded' order by a.created_at desc`,
    tx<Activity[]>`
      select a.*, s.short_name as actor_name, w.number as work_order_number from public.activity_log a
      left join public.staff s on s.id = a.actor_id
      left join public.work_orders w on w.id = a.work_order_id
      where a.customer_id = ${id} order by a.occurred_at desc limit 100`,
  ]);
  return { customer, workOrders, leads, appointments, quotes, attachments, activity };
}
