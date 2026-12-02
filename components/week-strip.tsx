import Link from "next/link";
import { addDays, APPT_LABEL, customerShortName, dateOf, formatDate, formatTime, todayInStore, weekday } from "@/lib/format";
import type { AppointmentRow } from "@/lib/services/appointments";

/** The store is open Tuesday to Saturday. Returns the Tuesday for the week containing `date`. */
export function storeWeekStart(date: string): string {
  const wd = weekday(date);
  if (wd === 0) return addDays(date, 2);
  if (wd === 1) return addDays(date, 1);
  return addDays(date, -(wd - 2));
}

const kindTone: Record<string, string> = {
  pickup: "bg-sand text-sand-text",
  repair_drop_off: "bg-sand text-sand-text",
  appraisal: "bg-baby-200 text-navy",
};

export function WeekStrip({ start, appointments, basePath, detailed = false }: {
  start: string; appointments: AppointmentRow[]; basePath: string; detailed?: boolean;
}) {
  const today = todayInStore();
  const days = [0, 1, 2, 3, 4].map((i) => addDays(start, i));
  const end = addDays(start, 4);
  return (
    <div>
      <div className="mb-3 flex items-center justify-end gap-3 text-sm font-semibold">
        <Link href={`${basePath}?week=${addDays(start, -7)}`} aria-label="Previous week" className="px-1">‹</Link>
        <span>{formatDate(start)}–{formatDate(end, { day: "numeric", month: formatDate(start, { month: "short" }) === formatDate(end, { month: "short" }) ? undefined : "short" })}</span>
        <Link href={`${basePath}?week=${addDays(start, 7)}`} aria-label="Next week" className="px-1">›</Link>
      </div>
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 sm:grid sm:grid-cols-5 sm:overflow-visible">
        {days.map((d) => {
          const isToday = d === today;
          const items = appointments.filter((a) => dateOf(a.starts_at) === d);
          return (
            <div key={d}
              className={`min-h-[110px] min-w-[150px] snap-start rounded-lg p-2.5 sm:min-w-0 ${
                isToday ? "bg-baby ring-1 ring-navy-300" : "bg-[#EEF2F6]"}`}>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-navy-700">
                {formatDate(d, { weekday: "short" })} {formatDate(d, { day: "numeric" })}{isToday && " · Today"}
              </div>
              <div className="space-y-1.5">
                {items.map((a) => (
                  <Link key={a.id} href={a.work_order_id ? `/work-orders/${a.work_order_id}` : `/customers/${a.customer_id}`}
                    className={`block rounded-md px-2 py-1.5 text-xs font-semibold ${kindTone[a.kind] ?? (isToday ? "bg-baby-200" : "bg-baby")}`}>
                    {formatTime(a.starts_at).replace(/ (AM|PM)/, "")} · {APPT_LABEL[a.kind]}
                    {detailed && (
                      <span className="block font-normal opacity-80">
                        {customerShortName(a)}{a.staff_name ? ` · with ${a.staff_name}` : ""}{a.booked_via === "clientbook" ? " · Clientbook" : ""}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
