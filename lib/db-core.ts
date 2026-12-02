// Shared by the app (lib/db.ts), scripts and tests. No Next.js imports here.
import postgres from "postgres";

export type Tx = postgres.TransactionSql;
export type Sql = postgres.Sql;

export function makeClient(url: string, max = 5): postgres.Sql {
  return postgres(url, {
    max,
    prepare: false, // required for the Supabase transaction pooler
    idle_timeout: 20,
    onnotice: () => {},
    types: {
      // keep DATE values as plain "YYYY-MM-DD" strings (no timezone shifting)
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
  });
}

/** Run fn in a transaction as this user, with row level security applied. */
export async function runAs<T>(sql: postgres.Sql, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const result = await sql.begin(async (tx) => {
    const claims = userId ? JSON.stringify({ sub: userId, role: "authenticated" }) : "";
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    if (userId) await tx`set local role authenticated`;
    else await tx`set local role anon`;
    return fn(tx);
  });
  return result as T;
}
