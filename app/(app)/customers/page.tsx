import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { listCustomers } from "@/lib/services/customers";
import { customerName, relativeDay } from "@/lib/format";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Customers" };

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const staff = await requireStaffPage();
  const { q } = await searchParams;
  const rows = await withStaff(staff.id, (tx) => listCustomers(tx, q?.slice(0, 80)));
  return (
    <div>
      <PageHeader eyebrow="Clients" title="Customers" action={<Link href="/customers/new" className="btn-secondary">+ New customer</Link>} />
      <form className="mb-4 flex max-w-lg gap-2">
        <input name="q" defaultValue={q ?? ""} placeholder="Filter by name, phone, or email" className="input" />
        <button className="btn-secondary">Filter</button>
      </form>
      <div className="card divide-y divide-ink-line">
        {rows.length === 0 && <Empty>No customers match.</Empty>}
        {rows.map((c) => (
          <Link key={c.id} href={`/customers/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-baby-50">
            <div>
              <div className="font-semibold">{customerName(c)}</div>
              <div className="text-sm text-ink-muted">{[c.phone, c.email].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="text-right text-xs text-ink-muted">
              {c.open_jobs > 0 && <div className="font-semibold text-navy">{c.open_jobs} open job{c.open_jobs > 1 ? "s" : ""}</div>}
              {c.last_activity && <div>Last activity {relativeDay(c.last_activity)}</div>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
