import type { Tx } from "../db-core";
import type { Activity } from "../types";
import { listAppointments, type AppointmentRow } from "./appointments";
import type { LeadRow } from "./leads";

export interface DashboardData {
  counts: { newLeads: number; followUpsDue: number; estimatesNeeded: number; readyForPickup: number; intakeQueue: number };
  leads: LeadRow[];
  jobUpdates: (Activity & { number: string; title: string; status: string; first_name: string; last_name: string })[];
  appointments: AppointmentRow[];
}

/** today = store-local YYYY-MM-DD; week = [start, end) of the calendar strip */
export async function getDashboard(tx: Tx, today: string, weekStart: Date, weekEnd: Date): Promise<DashboardData> {
  const [[counts], leads, jobUpdates, appointments] = await Promise.all([
    tx<DashboardData["counts"][]>`
      select
        (select count(*)::int from public.leads where status = 'new') as "newLeads",
        ((select count(*)::int from public.leads where status not in ('won', 'lost') and due_date <= ${today})
          + (select count(*)::int from public.quote_versions where status = 'sent' and follow_up_date <= ${today})) as "followUpsDue",
        (select count(*)::int from public.work_orders where status = 'needs_quote') as "estimatesNeeded",
        (select count(*)::int from public.work_orders where status = 'ready_for_pickup') as "readyForPickup",
        (select count(*)::int from public.intake_submissions where review_status = 'pending') as "intakeQueue"`,
    tx<LeadRow[]>`
      select l.*, c.first_name, c.last_name, s.short_name as owner_name
      from public.leads l
      left join public.customers c on c.id = l.customer_id
      left join public.staff s on s.id = l.owner_id
      where l.status not in ('won', 'lost')
      order by (l.due_date <= ${today}) desc, (l.status = 'new') desc, l.due_date, l.created_at desc
      limit 5`,
    tx<DashboardData["jobUpdates"]>`
      select distinct on (a.work_order_id) a.*, w.number, w.title, w.status, c.first_name, c.last_name,
        s.short_name as actor_name
      from public.activity_log a
      join public.work_orders w on w.id = a.work_order_id
      join public.customers c on c.id = w.customer_id
      left join public.staff s on s.id = a.actor_id
      where w.status <> 'closed' or w.updated_at > now() - interval '2 days'
      order by a.work_order_id, a.occurred_at desc, a.id desc`,
    listAppointments(tx, weekStart, weekEnd),
  ]);
  jobUpdates.sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime());
  return { counts, leads, jobUpdates: jobUpdates.slice(0, 5), appointments };
}
