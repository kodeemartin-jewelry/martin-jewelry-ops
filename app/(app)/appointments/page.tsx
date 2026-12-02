import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { listAppointments } from "@/lib/services/appointments";
import { listCustomers } from "@/lib/services/customers";
import { listLeads } from "@/lib/services/leads";
import { listStaff, listWorkOrders } from "@/lib/services/work-orders";
import { addDays, APPT_LABEL, customerName, formatDateTime, storeLocalToUtc, todayInStore } from "@/lib/format";
import { Card, Empty, Field, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SmallAction } from "@/components/client-buttons";
import { storeWeekStart, WeekStrip } from "@/components/week-strip";
import { createAppointmentAction } from "@/app/actions";

export const metadata = { title: "Appointments" };

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<{ week?: string; customer?: string; lead?: string }> }) {
  const staff = await requireStaffPage();
  const sp = await searchParams;
  const today = todayInStore();
  const start = storeWeekStart(/^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? "") ? sp.week! : today);
  const [appts, customers, leads, orders, staffList] = await withStaff(staff.id, (tx) => Promise.all([
    listAppointments(tx, storeLocalToUtc(start, "00:00"), storeLocalToUtc(addDays(start, 5), "00:00")),
    listCustomers(tx),
    listLeads(tx, "active"),
    listWorkOrders(tx, { status: "open" }),
    listStaff(tx),
  ]));
  const sorted = [...customers].sort((a, b) => customerName(a).localeCompare(customerName(b)));

  return (
    <div>
      <PageHeader eyebrow="Calendar" title="Appointments"
        subtitle="Clientbook stays the booking and texting tool in version one. Log appointments here so they link to the customer, lead, or job." />
      <Card className="mb-4"><WeekStrip start={start} appointments={appts} basePath="/appointments" detailed /></Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card title="This week">
          {appts.length === 0 ? <Empty>No appointments this week.</Empty> : (
            <ul className="divide-y divide-ink-line">
              {appts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <div className="font-semibold">{formatDateTime(a.starts_at)} · {APPT_LABEL[a.kind]}</div>
                    <div className="text-ink-muted">
                      {a.first_name} {a.last_name}{a.work_order_number ? ` · #${a.work_order_number}` : ""}{a.staff_name ? ` · with ${a.staff_name}` : ""}
                    </div>
                  </div>
                  <SmallAction kind="cancel_appt" id={a.id}>Cancel</SmallAction>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Log an appointment">
          <ActionForm action={createAppointmentAction} resetOnSuccess successText="Appointment logged." className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer" className="sm:col-span-2">
              <select name="customer_id" required className="input" defaultValue={sp.customer ?? ""}>
                <option value="" disabled>Choose a customer</option>
                {sorted.map((c) => <option key={c.id} value={c.id}>{customerName(c)}</option>)}
              </select>
            </Field>
            <Field label="Type">
              <select name="kind" className="input" defaultValue="ring_consult">
                {Object.entries(APPT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="With">
              <select name="staff_id" className="input" defaultValue={staff.id}>
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.short_name}</option>)}
              </select>
            </Field>
            <Field label="Date"><input type="date" name="date" required defaultValue={today} className="input" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Time"><input type="time" name="time" required defaultValue="11:00" step={900} className="input" /></Field>
              <Field label="Minutes"><input type="number" name="minutes" defaultValue={30} min={5} max={480} className="input" /></Field>
            </div>
            <Field label="Link to lead (optional)">
              <select name="lead_id" className="input" defaultValue={sp.lead ?? ""}>
                <option value="">None</option>
                {leads.map((l) => <option key={l.id} value={l.id}>{l.first_name} {l.last_name} · {l.interest}</option>)}
              </select>
            </Field>
            <Field label="Link to job (optional)">
              <select name="work_order_id" className="input" defaultValue="">
                <option value="">None</option>
                {orders.map((w) => <option key={w.id} value={w.id}>#{w.number} · {w.first_name} {w.last_name}</option>)}
              </select>
            </Field>
            <Field label="Booked in">
              <select name="booked_via" className="input" defaultValue="clientbook">
                <option value="clientbook">Clientbook</option>
                <option value="manual">Phone / walk-in</option>
              </select>
            </Field>
            <Field label="Notes"><input name="notes" className="input" /></Field>
            <div className="sm:col-span-2"><SubmitButton>Log appointment</SubmitButton></div>
          </ActionForm>
          <p className="mt-3 text-xs text-ink-muted">
            Later: a booking page that checks Google Calendar availability and keeps the app and Google Calendar in sync. Not connected in the prototype.
          </p>
        </Card>
      </div>
    </div>
  );
}
