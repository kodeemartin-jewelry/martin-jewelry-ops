import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { listIntakeQueue, listLeads, type QueueRow } from "@/lib/services/leads";
import { listStaff } from "@/lib/services/work-orders";
import { addDays, customerName, formatDate, formatDateTime, LEAD_STATUS_LABEL, SOURCE_LABEL, todayInStore } from "@/lib/format";
import { Card, Empty, Field, LeadPill, PageHeader, Pill } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SmallAction } from "@/components/client-buttons";
import { importSubmissionAction, updateLeadAction } from "@/app/actions";
import type { Staff } from "@/lib/types";

export const metadata = { title: "Leads & follow-ups" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const staff = await requireStaffPage();
  const { view } = await searchParams;
  const canReview = staff.role !== "jeweler";
  const [leads, queue, staffList] = await withStaff(staff.id, (tx) => Promise.all([
    listLeads(tx, view === "all" ? "all" : "active"),
    canReview ? listIntakeQueue(tx) : Promise.resolve([] as QueueRow[]),
    listStaff(tx),
  ]));
  const today = todayInStore();
  const shown = view === "due" ? leads.filter((l) => l.due_date && l.due_date <= today) : leads;

  return (
    <div>
      <PageHeader eyebrow="Sales pipeline" title="Leads & follow-ups"
        subtitle="Every active lead has an owner, a next step, and a due date." />

      {canReview && (
        <section id="queue" className="mb-6">
          <Card title="Website intake to review" action={<Pill tone="baby">{queue.length} waiting</Pill>}>
            <p className="mb-3 text-xs text-ink-muted">
              Sample PowerfulForm and Ring Facet submissions. Each one is kept once by its submission ID or email Message-ID
              (never by Gmail thread), so a returning customer&apos;s new request shows up as its own item.
            </p>
            {queue.length === 0 ? <Empty>All caught up.</Empty> : (
              <ul className="space-y-3">
                {queue.map((s) => <QueueItem key={s.id} s={s} staffList={staffList} me={staff} today={today} />)}
              </ul>
            )}
          </Card>
        </section>
      )}

      <div className="mb-3 flex gap-1.5">
        {[["active", "Active"], ["due", "Due today or overdue"], ["all", "All incl. won/lost"]].map(([k, label]) => (
          <Link key={k} href={`/leads?view=${k}`}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${(view ?? "active") === k ? "bg-navy text-white" : "bg-white ring-1 ring-ink-line"}`}>
            {label}
          </Link>
        ))}
      </div>

      <div className="card divide-y divide-ink-line">
        {shown.length === 0 && <Empty>No leads here.</Empty>}
        {shown.map((l) => {
          const overdue = !!l.due_date && l.due_date < today && !["won", "lost"].includes(l.status);
          return (
            <details key={l.id} className="group px-4 py-3">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold">{l.interest}</div>
                  <div className="text-sm text-ink-muted">
                    {l.first_name ? `${l.first_name} ${l.last_name ?? ""}` : "No customer"} · {SOURCE_LABEL[l.source]} · {l.owner_name ?? "No owner"}
                  </div>
                  {l.next_step && (
                    <div className={`text-sm ${overdue ? "font-semibold text-rose-text" : ""}`}>
                      Next: {l.next_step} · due {l.due_date === today ? "today" : formatDate(l.due_date)}
                    </div>
                  )}
                </div>
                <LeadPill status={l.status} overdue={overdue} dueToday={l.due_date === today && !["won", "lost"].includes(l.status)} />
              </summary>
              <ActionForm action={updateLeadAction.bind(null, l.id)} successText="Saved." className="mt-3 grid gap-2 rounded-lg bg-cream p-3 sm:grid-cols-4">
                <Field label="Status">
                  <select name="status" defaultValue={l.status} className="input">
                    {Object.entries(LEAD_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Owner">
                  <select name="owner_id" defaultValue={l.owner_id ?? ""} className="input">
                    <option value="">—</option>
                    {staffList.map((s) => <option key={s.id} value={s.id}>{s.short_name}</option>)}
                  </select>
                </Field>
                <Field label="Next step"><input name="next_step" defaultValue={l.next_step ?? ""} className="input" /></Field>
                <Field label="Due"><input type="date" name="due_date" defaultValue={l.due_date ?? ""} className="input" /></Field>
                <div className="flex flex-wrap items-center gap-3 sm:col-span-4">
                  <SubmitButton className="btn-secondary">Save</SubmitButton>
                  {l.customer_id && (
                    <>
                      <Link href={`/customers/${l.customer_id}`} className="text-sm font-semibold underline">Customer</Link>
                      <Link href={`/work-orders/new?customer=${l.customer_id}&lead=${l.id}`} className="text-sm font-semibold underline">Start work order</Link>
                      <Link href={`/appointments?customer=${l.customer_id}&lead=${l.id}`} className="text-sm font-semibold underline">Log appointment</Link>
                    </>
                  )}
                </div>
              </ActionForm>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function QueueItem({ s, staffList, me, today }: { s: QueueRow; staffList: Staff[]; me: Staff; today: string }) {
  const payload = Object.entries(s.payload ?? {});
  return (
    <li className="rounded-lg border border-ink-line p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-semibold">{s.interest}</div>
          <div className="text-sm text-ink-muted">
            {s.contact_name} · {[s.contact_phone, s.contact_email].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div className="text-right text-xs text-ink-muted">
          <Pill tone={s.source === "ring_facet" ? "baby" : "sand"}>{SOURCE_LABEL[s.source]}</Pill>
          <div className="mt-1">{formatDateTime(s.submitted_at)} · {s.external_submission_id}</div>
        </div>
      </div>
      {s.message && <p className="mt-2 text-sm">“{s.message}”</p>}
      {payload.length > 0 && (
        <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {payload.map(([k, v]) => <div key={k}><dt className="inline text-ink-muted">{k}: </dt><dd className="inline font-semibold">{String(v)}</dd></div>)}
        </dl>
      )}
      <ActionForm action={importSubmissionAction.bind(null, s.id)} className="mt-3 grid gap-2 rounded-lg bg-cream p-3 sm:grid-cols-2">
        <Field label="Customer" className="sm:col-span-2">
          <select name="customer_id" className="input" defaultValue={s.matches[0]?.id ?? "new"}>
            {s.matches.map((m) => (
              <option key={m.id} value={m.id}>Existing: {customerName(m)} ({m.email ?? m.phone})</option>
            ))}
            <option value="new">New customer: {s.contact_name}</option>
          </select>
          {s.matches.length > 0 && <span className="mt-1 block text-xs font-semibold text-navy">Returning customer: matched by email/phone.</span>}
        </Field>
        <Field label="Owner">
          <select name="owner_id" className="input" defaultValue={me.id}>
            {staffList.map((st) => <option key={st.id} value={st.id}>{st.short_name}</option>)}
          </select>
        </Field>
        <Field label="Due"><input type="date" name="due_date" defaultValue={addDays(today, 1)} className="input" required /></Field>
        <Field label="Next step" className="sm:col-span-2"><input name="next_step" defaultValue="Reply in Clientbook and offer a consult" className="input" required /></Field>
        <div className="flex items-center gap-4 sm:col-span-2">
          <SubmitButton>Create lead</SubmitButton>
          <SmallAction kind="dismiss_submission" id={s.id}>Dismiss (spam or duplicate)</SmallAction>
        </div>
      </ActionForm>
    </li>
  );
}
