// LOCAL MODE ONLY: lists the fictional accounts for the sign-in picker.
import "server-only";
import { env, isLocalMode } from "./env";
import { makeClient } from "./db-core";

export async function localAccounts() {
  if (!isLocalMode()) return [];
  const sql = makeClient(env.databaseUrl, 1);
  try {
    return await sql<{ id: string; email: string; full_name: string | null; role: string | null }[]>`
      select u.id, u.email, s.full_name, s.role::text as role
      from auth.users u left join public.staff s on s.id = u.id
      order by s.role nulls last, s.full_name`;
  } finally {
    await sql.end();
  }
}
