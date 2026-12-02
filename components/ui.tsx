import Link from "next/link";
import type { LeadStatus, QuoteStatus, WorkOrderStatus } from "@/lib/types";
import { LEAD_STATUS_LABEL, STATUS_LABEL } from "@/lib/format";

type Tone = "baby" | "sand" | "rose" | "slate" | "navy" | "green" | "muted";

const toneClass: Record<Tone, string> = {
  baby: "bg-baby text-navy",
  sand: "bg-sand text-sand-text",
  rose: "bg-rose text-rose-text",
  slate: "bg-[#E9EEF3] text-navy-700",
  navy: "bg-navy text-white",
  green: "bg-[#E3F0E6] text-[#24563A]",
  muted: "bg-cream-200 text-ink-muted",
};

export function Pill({ tone = "slate", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`pill ${toneClass[tone]}`}>{children}</span>;
}

const statusTone: Record<WorkOrderStatus, Tone> = {
  intake: "slate",
  needs_quote: "sand",
  ready_to_send: "baby",
  awaiting_approval: "sand",
  in_progress: "slate",
  ready_for_pickup: "green",
  closed: "muted",
};

export function StatusPill({ status }: { status: WorkOrderStatus }) {
  return <Pill tone={statusTone[status]}>{STATUS_LABEL[status]}</Pill>;
}

const quoteTone: Record<QuoteStatus, Tone> = {
  ready_to_send: "baby",
  sent: "sand",
  approved: "green",
  declined: "rose",
  superseded: "muted",
};
const quoteLabel: Record<QuoteStatus, string> = {
  ready_to_send: "Ready to send",
  sent: "Sent · awaiting reply",
  approved: "Approved",
  declined: "Declined",
  superseded: "Replaced by newer version",
};
export function QuotePill({ status }: { status: QuoteStatus }) {
  return <Pill tone={quoteTone[status]}>{quoteLabel[status]}</Pill>;
}

export function LeadPill({ status, overdue, dueToday }: { status: LeadStatus; overdue?: boolean; dueToday?: boolean }) {
  if (overdue) return <Pill tone="rose">Overdue</Pill>;
  if (dueToday) return <Pill tone="rose">Follow up today</Pill>;
  if (status === "new") return <Pill tone="sand">New lead</Pill>;
  if (status === "appointment_set") return <Pill tone="slate">Upcoming</Pill>;
  return <Pill tone="slate">{LEAD_STATUS_LABEL[status]}</Pill>;
}

export function Card({ title, action, children, className = "" }: {
  title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-ink-line pb-3">
          {typeof title === "string" ? <h2 className="h-display text-2xl">{title}</h2> : title}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="whitespace-nowrap text-sm font-semibold text-navy hover:underline">
      {children} ›
    </Link>
  );
}

export function PageHeader({ eyebrow, title, subtitle, action }: {
  eyebrow?: string; title: string; subtitle?: React.ReactNode; action?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
        <h1 className="h-display text-4xl leading-tight sm:text-[44px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-sm text-ink-muted">{children}</p>;
}

export function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}
