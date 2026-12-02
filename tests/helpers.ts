import "dotenv/config";
import { makeClient, runAs, type Tx } from "../lib/db-core";

export const sql = makeClient(process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/mj_ops", 3);

if (/supabase\.(co|com)|pooler/.test(process.env.DATABASE_URL ?? "")) {
  throw new Error("Tests write data. Point DATABASE_URL at a LOCAL database.");
}

export async function userId(email: string): Promise<string> {
  const [row] = await sql<{ id: string }[]>`select id from auth.users where email = ${email}`;
  if (!row) throw new Error(`No user ${email}. Run npm run db:local-setup first.`);
  return row.id;
}

export async function people() {
  return {
    admin: await userId("pat.admin@example.com"),
    cr: await userId("alex.cr@example.com"),
    jeweler: await userId("sam.jeweler@example.com"),
    jeweler2: await userId("dana.jeweler@example.com"),
    outsider: await userId("not.staff@example.com"),
  };
}

export const as = <T>(user: string | null, fn: (tx: Tx) => Promise<T>) => runAs(sql, user, fn);

/** Expect a promise to be rejected (by RLS, a trigger, or a constraint). Returns the error. */
export async function rejects(p: Promise<unknown>, pattern?: RegExp): Promise<Error> {
  try {
    await p;
  } catch (e) {
    const err = e as Error;
    if (pattern && !pattern.test(err.message)) throw new Error(`Rejected with unexpected message: ${err.message}`);
    return err;
  }
  throw new Error("Expected the operation to be rejected, but it succeeded");
}

export const uniq = () => Math.random().toString(36).slice(2, 8);
