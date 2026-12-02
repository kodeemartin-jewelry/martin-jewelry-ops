import type { Tx } from "../db-core";
import type { Appointment, AppointmentKind } from "../types";

export type AppointmentRow = Appointment & {
  first_name: string;
  last_name: string;
  staff_name: string | null;
  work_order_number: string | null;
};

export async function listAppointments(tx: Tx, from: Date, to: Date) {
  return tx<AppointmentRow[]>`
    select a.*, c.first_name, c.last_name, s.short_name as staff_name, w.number as work_order_number
    from public.appointments a
    join public.customers c on c.id = a.customer_id
    left join public.staff s on s.id = a.staff_id
    left join public.work_orders w on w.id = a.work_order_id
    where a.starts_at >= ${from} and a.starts_at < ${to} and a.canceled_at is null
    order by a.starts_at`;
}

export interface AppointmentInput {
  customer_id: string;
  lead_id?: string | null;
  work_order_id?: string | null;
  kind: AppointmentKind;
  starts_at: Date;
  ends_at: Date;
  staff_id?: string | null;
  notes?: string;
  booked_via?: "manual" | "clientbook";
}

export async function createAppointment(tx: Tx, input: AppointmentInput): Promise<Appointment> {
  const [row] = await tx<Appointment[]>`
    insert into public.appointments (customer_id, lead_id, work_order_id, kind, starts_at, ends_at, staff_id, notes, booked_via)
    values (${input.customer_id}, ${input.lead_id ?? null}, ${input.work_order_id ?? null}, ${input.kind},
            ${input.starts_at}, ${input.ends_at}, ${input.staff_id ?? null}, ${input.notes ?? ""}, ${input.booked_via ?? "manual"})
    returning *`;
  if (input.lead_id) {
    await tx`update public.leads set status = 'appointment_set' where id = ${input.lead_id} and status in ('new', 'contacted', 'quoted')`;
  }
  return row;
}

export async function cancelAppointment(tx: Tx, id: string) {
  await tx`update public.appointments set canceled_at = now() where id = ${id} and canceled_at is null`;
}

export async function moveAppointment(tx: Tx, id: string, starts: Date, ends: Date) {
  await tx`update public.appointments set starts_at = ${starts}, ends_at = ${ends} where id = ${id}`;
}
