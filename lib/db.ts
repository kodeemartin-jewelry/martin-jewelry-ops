// Database access for the app. Every query goes through withStaff(), which opens a
// transaction AS the signed-in user (Postgres role "authenticated" + their user id),
// so Postgres row level security decides what they can read and write.
// There is intentionally no exported "raw" connection here.
import "server-only";
import type postgres from "postgres";
import { env } from "./env";
import { makeClient, runAs, type Tx } from "./db-core";

export type { Tx };

const g = globalThis as unknown as { __mjSql?: postgres.Sql };

function client(): postgres.Sql {
  if (!g.__mjSql) g.__mjSql = makeClient(env.databaseUrl);
  return g.__mjSql;
}

export function withStaff<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runAs(client(), userId, fn);
}
