import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { listWorkOrders } from "@/lib/services/work-orders";
import { customerShortName, formatDate, formatPrice, JOB_TYPE_LABEL, STATUS_LABEL, todayInStore } from "@/lib/format";
import { STATUS_FLOW, type WorkOrderStatus } from "@/lib/types";
import { Empty, PageHeader, StatusPill } from "@/components/ui";

export const metadata = { title: "Work orders" };

export default async function WorkOrders({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const staff = await requireStaffPage();
  const sp = await searchParams;
  const status = (["open", "all", ...STATUS_FLOW] as string[]).includes(sp.status ?? "") ? (sp.status as WorkOrderStatus | "open" | "all") : "open";
  const rows = await withStaff(staff.id, (tx) => listWorkOrders(tx, { status }));
  const today = todayInStore();
  const tabs: { key: string; label: string }[] = [
    { key: "open", label: "All open" },
    ...STATUS_FLOW.filter((s) => s !== "closed").map((s) => ({ key: s, label: STATUS_LABEL[s] })),
    { key: "closed", label: "Closed" },
  ];

  return (
    <div>
      <PageHeader eyebrow="Service work" title="Work orders" subtitle="Repairs, appraisals, cleanings and custom design." />
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <Link key={t.key} href={`/work-orders?status=${t.key}`}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold ${status === t.key ? "bg-navy text-white" : "bg-white text-navy ring-1 ring-ink-line hover:bg-baby-50"}`}>
            {t.label}
          </Link>
        ))}
      </div>
      <div className="card divide-y divide-ink-line">
        {rows.length === 0 && <Empty>No work orders here.</Empty>}
        {rows.map((w) => (
          <Link key={w.id} href={`/work-orders/${w.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-baby-50">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">#{w.number} · {w.title}</div>
              <div className="text-sm text-ink-muted">
                {customerShortName(w)} · {JOB_TYPE_LABEL[w.job_type]} · {w.assigned_name ?? "Unassigned"}
                {w.photo_count > 0 && ` · ${w.photo_count} file${w.photo_count > 1 ? "s" : ""}`}
              </div>
            </div>
            <div className="text-right text-sm">
              {w.latest_price && <div className="font-semibold">{formatPrice(w.latest_price)} <span className="text-xs font-normal text-ink-muted">v{w.latest_version}</span></div>}
              <div className={`text-xs ${w.target_date && w.target_date < today && w.status !== "closed" ? "font-semibold text-rose-text" : "text-ink-muted"}`}>
                Due {formatDate(w.target_date)}
              </div>
            </div>
            <StatusPill status={w.status} />
          </Link>
        ))}
      </div>
    </div>
  );
}
