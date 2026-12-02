import { isLocalMode } from "@/lib/env";
import { localAccounts } from "@/lib/local-dev";
import { localSignIn } from "@/app/actions";
import { ROLE_LABEL } from "@/lib/format";
import type { StaffRole } from "@/lib/types";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const local = isLocalMode();
  const accounts = local ? await localAccounts() : [];
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-cream to-baby-50 px-4">
      <div className="w-full max-w-md">
        <div className="eyebrow mb-2">Martin Jewelry / Internal operations</div>
        <h1 className="h-display mb-6 text-5xl">The service desk</h1>
        <div className="card p-6">
          {local ? (
            <>
              <p className="mb-4 text-sm text-ink-muted">
                Local prototype: choose a fictional account. In the deployed app staff sign in with email and password.
              </p>
              <div className="space-y-2">
                {accounts.map((a) => (
                  <form key={a.id} action={localSignIn}>
                    <input type="hidden" name="user_id" value={a.id} />
                    <button className="flex w-full items-center justify-between rounded-lg border border-ink-line px-4 py-3 text-left hover:bg-baby-50">
                      <span>
                        <span className="block font-semibold">{a.full_name ?? a.email}</span>
                        <span className="block text-xs text-ink-muted">{a.email}</span>
                      </span>
                      <span className="text-xs font-semibold text-ink-muted">
                        {a.role ? ROLE_LABEL[a.role as StaffRole] : "Not staff (should be blocked)"}
                      </span>
                    </button>
                  </form>
                ))}
              </div>
            </>
          ) : (
            <LoginForm />
          )}
        </div>
        <p className="mt-4 text-center text-xs text-ink-muted">Private staff workspace. Access is limited to Martin Jewelry staff.</p>
      </div>
    </div>
  );
}
