import { signOut } from "@/app/actions";

export const metadata = { title: "No access" };

export default function NoAccess() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card max-w-md p-8 text-center">
        <h1 className="h-display mb-2 text-3xl">No staff access</h1>
        <p className="mb-6 text-sm text-ink-muted">
          You&apos;re signed in, but this account isn&apos;t on the Martin Jewelry staff list, so customer records and files
          are hidden. Ask an admin to add you.
        </p>
        <form action={signOut}>
          <button className="btn-secondary">Sign out</button>
        </form>
      </div>
    </div>
  );
}
