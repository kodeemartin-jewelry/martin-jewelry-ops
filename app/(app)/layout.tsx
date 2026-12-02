import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/format";
import { quickLinks } from "@/lib/links";
import { MobileNav, SideNav } from "@/components/nav";
import { SearchBox } from "@/components/search-box";
import { signOut } from "@/app/actions";
import { isLocalMode } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaffPage();
  const links = quickLinks();
  return (
    <div className="min-h-screen lg:flex">
      <div className="hidden w-[250px] shrink-0 bg-navy lg:block">
      <aside className="flex flex-col px-4 py-7 text-white lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto">
        <Link href="/" className="px-3">
          <div className="font-serif text-[28px] leading-none">Martin Jewelry</div>
          <div className="mt-2 text-[11px] font-semibold uppercase tracking-[0.25em] text-white/70">Operations</div>
        </Link>
        <div className="my-6 border-t border-white/10" />
        <div className="mb-2 px-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60">Workspace</div>
        <SideNav />
        <div className="mb-2 mt-8 px-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60">Tools</div>
        <div className="space-y-1">
          {links.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer"
              className="flex items-center gap-3 rounded-lg px-4 py-2.5 text-[15px] text-white/85 hover:bg-white/5 hover:text-white">
              <span className="w-4 text-center text-xs" aria-hidden>›</span>{l.label}
            </a>
          ))}
        </div>
        <div className="mt-auto border-t border-white/10 px-3 pt-4 text-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60">Signed in</div>
          <div className="mt-1">{staff.full_name}</div>
          <div className="text-xs text-white/60">{ROLE_LABEL[staff.role]} · Elkhorn showroom · CT</div>
          <form action={signOut} className="mt-3">
            <button className="text-xs font-semibold text-white/70 underline-offset-2 hover:underline">Sign out</button>
          </form>
        </div>
      </aside>
      </div>

      <MobileNav links={links} staffLabel={`${staff.full_name} · ${ROLE_LABEL[staff.role]}`} />

      <main className="min-w-0 flex-1">
        {isLocalMode() && (
          <div className="bg-sand px-4 py-1.5 text-center text-xs font-semibold text-sand-text">
            Prototype · fictional sample data · local mode
          </div>
        )}
        <div className="mx-auto max-w-[1180px] px-4 pb-16 pt-5 sm:px-6 lg:px-8 lg:pt-7">
          <div className="mb-6 flex items-center gap-3 border-b border-ink-line pb-5">
            <SearchBox />
            <Link href="/work-orders/new" className="btn-primary ml-auto shrink-0 px-4 sm:px-5">
              <span aria-hidden>+</span> <span className="hidden sm:inline">New work order</span><span className="sm:hidden">New</span>
            </Link>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
