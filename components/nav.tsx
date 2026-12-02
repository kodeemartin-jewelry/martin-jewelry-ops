"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export const NAV = [
  { href: "/", label: "Dashboard", icon: "▦" },
  { href: "/leads", label: "Leads & follow-ups", icon: "◉" },
  { href: "/customers", label: "Customers", icon: "○" },
  { href: "/work-orders", label: "Work orders", icon: "▤" },
  { href: "/quotes", label: "Quotes", icon: "◇" },
  { href: "/appointments", label: "Appointments", icon: "□" },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function SideNav() {
  const pathname = usePathname();
  return (
    <nav className="space-y-1">
      {NAV.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          className={`flex items-center gap-3 rounded-lg px-4 py-2.5 text-[15px] transition ${
            isActive(pathname, n.href) ? "bg-navy-600/60 text-white" : "text-white/85 hover:bg-white/5 hover:text-white"
          }`}
        >
          <span className="w-4 text-center text-xs opacity-80" aria-hidden>{n.icon}</span>
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

/** Phone/tablet: compact top bar with a slide-down menu. */
export function MobileNav({ links, staffLabel }: { links: { href: string; label: string }[]; staffLabel: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  return (
    <div className="sticky top-0 z-30 bg-navy text-white lg:hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <Link href="/" className="font-serif text-xl">MJ Ops</Link>
        <button className="rounded-md px-3 py-1.5 text-sm font-semibold ring-1 ring-white/30" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Close" : "Menu"}
        </button>
      </div>
      {open && (
        <div className="border-t border-white/10 px-3 pb-4 pt-2" onClick={() => setOpen(false)}>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`block rounded-lg px-3 py-2.5 ${isActive(pathname, n.href) ? "bg-navy-600/60" : ""}`}>
              {n.label}
            </Link>
          ))}
          <div className="mt-2 border-t border-white/10 pt-2 text-xs uppercase tracking-widest text-white/60">Tools</div>
          {links.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="block rounded-lg px-3 py-2.5 text-white/85">
              {l.label} ↗
            </a>
          ))}
          <div className="mt-2 px-3 text-xs text-white/60">{staffLabel}</div>
        </div>
      )}
    </div>
  );
}
