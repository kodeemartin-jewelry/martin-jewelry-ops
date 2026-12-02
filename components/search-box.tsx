"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { searchAction } from "@/app/actions";

type Result = Awaited<ReturnType<typeof searchAction>>[number];

export function SearchBox() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => start(async () => setResults(await searchAction(q))), 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={box} className="relative w-full max-w-md">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden>⌕</span>
      <input
        type="search"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="Search name, phone, email, or job #"
        aria-label="Search customers and work orders"
        className="input pl-8"
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute z-40 mt-1 w-full overflow-hidden rounded-lg border border-ink-line bg-white shadow-lg">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-muted">{pending ? "Searching…" : "No matches"}</p>
          ) : (
            <ul>
              {results.map((r) => (
                <li key={`${r.kind}-${r.id}`}>
                  <Link href={r.href} onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-baby-50">
                    <div className="text-sm font-semibold">{r.title}</div>
                    <div className="text-xs text-ink-muted">{r.kind === "work_order" ? "Work order · " : "Customer · "}{r.subtitle}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
