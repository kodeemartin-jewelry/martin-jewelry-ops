import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { listQuotes, type QuoteRow } from "@/lib/services/quotes";
import { listWorkOrders } from "@/lib/services/work-orders";
import { customerShortName, formatDate, formatPrice, relativeDay, todayInStore } from "@/lib/format";
import { Card, Empty, PageHeader, QuotePill } from "@/components/ui";

export const metadata = { title: "Quotes" };

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const staff = await requireStaffPage();
  const { view } = await searchParams;
  const [quotes, needs] = await withStaff(staff.id, (tx) => Promise.all([
    listQuotes(tx, view === "all" ? "all" : "open"),
    listWorkOrders(tx, { status: "needs_quote" }),
  ]));
  const today = todayInStore();
  const ready = quotes.filter((q) => q.status === "ready_to_send");
  const sent = quotes.filter((q) => q.status === "sent");
  const rest = quotes.filter((q) => !["ready_to_send", "sent"].includes(q.status));

  const QuoteList = ({ items, empty }: { items: QuoteRow[]; empty: string }) => (
    items.length === 0 ? <Empty>{empty}</Empty> : (
      <ul className="divide-y divide-ink-line">
        {items.map((q) => (
          <li key={q.id}>
            <Link href={`/work-orders/${q.work_order_id}`} className="row-link flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <div className="font-semibold">#{q.number} · {q.title} · {formatPrice(q.price)} <span className="text-xs font-normal text-ink-muted">v{q.version}</span></div>
                <div className="text-sm text-ink-muted">
                  {customerShortName(q)} · by {q.created_name} {relativeDay(q.created_at)}
                  {q.sent_at && ` · sent by ${q.sent_name} ${relativeDay(q.sent_at)}`}
                </div>
                {q.status === "sent" && q.follow_up_date && (
                  <div className={`text-sm ${q.follow_up_date <= today ? "font-semibold text-rose-text" : ""}`}>
                    Follow up {q.follow_up_date === today ? "today" : formatDate(q.follow_up_date)}
                  </div>
                )}
              </div>
              <QuotePill status={q.status} />
            </Link>
          </li>
        ))}
      </ul>
    )
  );

  return (
    <div>
      <PageHeader eyebrow="Jeweler → customer relations" title="Quotes"
        subtitle="The jeweler sets the exact customer price. Customer relations sends it as-is."
        action={<Link href={view === "all" ? "/quotes" : "/quotes?view=all"} className="btn-secondary">{view === "all" ? "Open only" : "Show history"}</Link>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Needs a quote (jeweler)">
          {needs.length === 0 ? <Empty>No jobs waiting on a price.</Empty> : (
            <ul className="divide-y divide-ink-line">
              {needs.map((w) => (
                <li key={w.id}>
                  <Link href={`/work-orders/${w.id}`} className="row-link block py-3">
                    <div className="font-semibold">#{w.number} · {w.title}</div>
                    <div className="text-sm text-ink-muted">{customerShortName(w)} · {w.assigned_name ?? "Unassigned"} · due {formatDate(w.target_date)}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Ready to send (customer relations)"><QuoteList items={ready} empty="Nothing to send." /></Card>
        <Card title="Sent · awaiting customer"><QuoteList items={sent} empty="No quotes waiting on customers." /></Card>
        {view === "all" && <Card title="Decided & earlier versions"><QuoteList items={rest} empty="None yet." /></Card>}
      </div>
    </div>
  );
}
