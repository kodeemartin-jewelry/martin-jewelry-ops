// Server-only configuration. Nothing here is exposed to the browser except the
// two NEXT_PUBLIC_ values, which Supabase designs to be public (RLS protects the data).
import "server-only";

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  storageBucket: process.env.STORAGE_BUCKET ?? "ops-files",
  localStorageDir: process.env.LOCAL_STORAGE_DIR ?? ".local-storage",
};

/**
 * Local mode swaps Supabase Auth/Storage for a staff picker and a folder on disk so the
 * prototype can be tried without any accounts. It can never turn on in a Vercel deployment.
 */
export function isLocalMode(): boolean {
  if (process.env.VERCEL) return false;
  return process.env.AUTH_MODE === "local";
}

export function assertConfigured() {
  if (!env.databaseUrl) throw new Error("DATABASE_URL is not set");
  if (!isLocalMode() && (!env.supabaseUrl || !env.supabaseAnonKey)) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set");
  }
}
