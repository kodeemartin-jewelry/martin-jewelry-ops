import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { getCustomerHistory } from "@/lib/services/customers";
import { listStaff } from "@/lib/services/work-orders";
import {
  addDays, APPT_LABEL, customerName, formatDate, formatDateTime, formatPrice, JOB_TYPE_LABEL, relativeDay, SOURCE_LABEL, todayInStore,
} from "@/lib/format";
import { Card, Empty, Field, LeadPill, PageHeader, QuotePill, StatusPill } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createLeadAction, updateCustomerAction } from "@/app/actions";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [h, staffList] = await withStaff(staff.id, (tx) => Promise.all([getCustomerHistory(tx, id), listStaff(tx)]));
  if (!h) notFound();
  const { customer: c } = h;
  const today = todayInStore();

  return (
    <div>
      <PageHeader eyebrow="Customer" title={customerName(c)}
        subtitle={[c.phone, c.email].filter(Boolean).join(" · ")}
        action={<Link href={`/work-orders/new?customer=${c.id}`} className="btn-primary">+ Work order for {c.first_name}</Link>} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-4">
          <Card title="Work orders">
            {h.workOrders.length === 0 ? <Empty>No jobs yet.</Empty> : (
              <ul className="divide-y divide-ink-line">
                {h.workOrders.map((w) => (
                  <li key={w.id}>
                    <Link href={`/work-orders/${w.id}`} className="row-link flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <div className="font-semibold">#{w.number} · {w.title}</div>
                        <div className="text-xs text-ink-muted">{JOB_TYPE_LABEL[w.job_type]} · opened {formatDateTime(w.created_at)}</div>
                      </div>
                      <StatusPill status={w.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Photos & documents">
            {h.attachments.length === 0 ? <Empty>No files yet. Photos added to a job show here too.</Empty> : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {h.attachments.map((a) => (
                  <a key={a.id} href={`/api/files/${a.id}`} target="_blank" rel="noreferrer" className="group block">
                    <div className="aspect-square overflow-hidden rounded-lg bg-cream-200">
                      {a.mime_type.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/files/${a.id}`} alt={a.file_name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center p-2 text-center text-xs font-semibold">📄 {a.file_name}</div>
                      )}
                    </div>
                    <div className="mt-1 truncate text-[11px] text-ink-muted">#{a.work_order_number} · {relativeDay(a.uploaded_at ?? a.created_at)}</div>
                  </a>
                ))}
              </div>
            )}
          </Card>

          <Card title="Quotes">
            {h.quotes.length === 0 ? <Empty>No quotes yet.</Empty> : (
              <ul className="divide-y divide-ink-line">
                {h.quotes.map((q) => (
                  <li key={q.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link href={`/work-orders/${q.work_order_id}`} className="min-w-0">
                      <div className="font-semibold">{formatPrice(q.price)} · #{q.work_order_number} v{q.version}</div>
                      <div className="truncate text-xs text-ink-muted">{q.scope}</div>
                    </Link>
                    <QuotePill status={q.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="History">
            <ol className="ml-1 space-y-2.5 border-l border-ink-line pl-4">
              {h.activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <div>{a.work_order_number && <span className="font-semibold">#{a.work_order_number} · </span>}{a.summary}</div>
                  <div className="text-xs text-ink-muted">{a.actor_name ?? "System"} · {relativeDay(a.occurred_at)}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Leads">
            {h.leads.length === 0 ? <p className="mb-3 text-sm text-ink-muted">No leads yet.</p> : (
              <ul className="mb-3 divide-y divide-ink-line">
                {h.leads.map((l) => (
                  <li key={l.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{l.interest}</span>
                      <LeadPill status={l.status} overdue={!!l.due_date && l.due_date < today && !["won", "lost"].includes(l.status)} dueToday={l.due_date === today} />
                    </div>
                    <div className="text-xs text-ink-muted">
                      {SOURCE_LABEL[l.source]} · {l.owner_name ?? "No owner"}{l.next_step ? ` · ${l.next_step} by ${formatDate(l.due_date)}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <details className="rounded-lg border border-ink-line p-3">
              <summary className="cursor-pointer text-sm font-semibold">+ New lead for {c.first_name}</summary>
              <ActionForm action={createLeadAction} resetOnSuccess successText="Lead added." className="mt-3 space-y-2">
                <input type="hidden" name="customer_id" value={c.id} />
                <Field label="Interested in"><input name="interest" required className="input" /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Source">
                    <select name="source" className="input" defaultValue="walk_in">
                      {Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </Field>
                  <Field label="Owner">
                    <select name="owner_id" className="input" defaultValue={staff.id}>
                      {staffList.map((s) => <option key={s.id} value={s.id}>{s.short_name}</option>)}
                    </select>
                  </Field>
                </div>
                <Field label="Next step"><input name="next_step" required className="input" /></Field>
                <Field label="Due"><input type="date" name="due_date" required defaultValue={addDays(today, 2)} className="input" /></Field>
                <SubmitButton>Add lead</SubmitButton>
              </ActionForm>
            </details>
          </Card>

          <Card title="Appointments">
            {h.appointments.length === 0 ? <Empty>None logged.</Empty> : (
              <ul className="space-y-1.5 text-sm">
                {h.appointments.map((a) => (
                  <li key={a.id} className={a.canceled_at ? "text-ink-muted line-through" : ""}>
                    {formatDateTime(a.starts_at)} · {APPT_LABEL[a.kind]}{a.booked_via === "clientbook" ? " · Clientbook" : ""}
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/appointments?customer=${c.id}`} className="mt-3 inline-block text-sm font-semibold underline">Log an appointment</Link>
          </Card>

          <Card title="Contact details">
            <ActionForm action={updateCustomerAction.bind(null, c.id)} successText="Saved." className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Field label="First name"><input name="first_name" defaultValue={c.first_name} required className="input" /></Field>
                <Field label="Last name"><input name="last_name" defaultValue={c.last_name} className="input" /></Field>
              </div>
              <Field label="Phone"><input name="phone" defaultValue={c.phone ?? ""} className="input" /></Field>
              <Field label="Email"><input name="email" defaultValue={c.email ?? ""} className="input" /></Field>
              <Field label="Clientbook profile link"><input name="clientbook_url" defaultValue={c.clientbook_url ?? ""} className="input" /></Field>
              <Field label="Notes"><textarea name="notes" defaultValue={c.notes} rows={2} className="input" /></Field>
              <SubmitButton className="btn-secondary">Save</SubmitButton>
            </ActionForm>
          </Card>
        </div>
      </div>
    </div>
  );
}
