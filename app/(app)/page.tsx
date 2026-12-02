import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { getDashboard } from "@/lib/services/dashboard";
import { addDays, customerShortName, formatDate, SOURCE_LABEL, storeLocalToUtc, todayInStore } from "@/lib/format";
import { Card, LeadPill, MoreLink, Pill, StatusPill } from "@/components/ui";
import { storeWeekStart, WeekStrip } from "@/components/week-strip";
import type { WorkOrderStatus } from "@/lib/types";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const staff = await requireStaffPage();
  const sp = await searchParams;
  const today = todayInStore();
  const weekStart = storeWeekStart(/^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? "") ? sp.week! : today);
  const data = await withStaff(staff.id, (tx) =>
    getDashboard(tx, today, storeLocalToUtc(weekStart, "00:00"), storeLocalToUtc(addDays(weekStart, 5), "00:00")));

  const stats = [
    { n: data.counts.newLeads, label: "New leads", href: "/leads" },
    { n: data.counts.followUpsDue, label: "Follow-ups due", href: "/leads?view=due" },
    { n: data.counts.estimatesNeeded, label: "Estimates needed", href: "/work-orders?status=needs_quote" },
    { n: data.counts.readyForPickup, label: "Ready for pickup", href: "/work-orders?status=ready_for_pickup" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="h-display text-4xl sm:text-[46px]">Today at the store</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {formatDate(today, { weekday: "long", month: "long", day: "numeric" })} · Lead follow-ups, active jobs, and bookings
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="card px-4 py-3 transition hover:border-navy-300">
            <div className="font-serif text-4xl">{String(s.n).padStart(2, "0")}</div>
            <div className="text-sm">{s.label}</div>
          </Link>
        ))}
      </div>

      {data.counts.intakeQueue > 0 && staff.role !== "jeweler" && (
        <Link href="/leads#queue" className="flex items-center justify-between rounded-xl bg-baby px-4 py-3 text-sm font-semibold">
          <span>{data.counts.intakeQueue} website submission{data.counts.intakeQueue > 1 ? "s" : ""} waiting for review (PowerfulForm / Ring Facet)</span>
          <span>Review ›</span>
        </Link>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="New leads & follow-ups" action={<MoreLink href="/leads">View queue</MoreLink>}>
          <ul className="divide-y divide-ink-line">
            {data.leads.map((l) => (
              <li key={l.id}>
                <Link href={l.customer_id ? `/customers/${l.customer_id}` : "/leads"} className="row-link flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{l.interest}</div>
                    <div className="truncate text-sm text-ink-muted">
                      {l.first_name ? customerShortName({ first_name: l.first_name, last_name: l.last_name ?? "" }) : "New contact"} · {SOURCE_LABEL[l.source]}
                      {l.status === "appointment_set" ? " · Appointment booked" : ` · Assigned to ${l.owner_name ?? "nobody"}`}
                    </div>
                  </div>
                  <LeadPill status={l.status} overdue={!!l.due_date && l.due_date < today} dueToday={l.due_date === today} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Active job updates" action={<MoreLink href="/work-orders">All jobs</MoreLink>}>
          <ul className="divide-y divide-ink-line">
            {data.jobUpdates.map((u) => (
              <li key={u.id}>
                <Link href={`/work-orders/${u.work_order_id}`} className="row-link flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">#{u.number} · {u.title}</div>
                    <div className="truncate text-sm text-ink-muted">
                      {customerShortName(u)} · {u.summary}{u.actor_name ? ` (${u.actor_name})` : ""}
                    </div>
                  </div>
                  {u.action.startsWith("work_order.notes") && u.status === "in_progress"
                    ? <Pill tone="sand">Waiting</Pill>
                    : <StatusPill status={u.status as WorkOrderStatus} />}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Appointments">
        <WeekStrip start={weekStart} appointments={data.appointments} basePath="/" />
        <p className="mt-3 text-xs text-ink-muted">
          Booking and texting stay in Clientbook for now. Log appointments here so they show on the customer&apos;s history.{" "}
          <Link href="/appointments" className="font-semibold text-navy underline">Log an appointment</Link>
        </p>
      </Card>
    </div>
  );
}
