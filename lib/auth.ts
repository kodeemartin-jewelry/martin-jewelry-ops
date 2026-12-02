// Who is signed in, and are they active staff?
// Every page and every server action calls requireStaff(). The staff lookup itself runs
// under row level security, so a signed-in account that is not on the staff list gets nothing.
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLocalMode } from "./env";
import { withStaff } from "./db";
import { supabaseServer } from "./supabase/server";
import type { Staff, StaffRole } from "./types";

export const LOCAL_USER_COOKIE = "mj_local_user";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The authenticated user id (not yet checked against the staff list), or null. */
export const getUserId = cache(async (): Promise<string | null> => {
  if (isLocalMode()) {
    const v = (await cookies()).get(LOCAL_USER_COOKIE)?.value ?? "";
    return UUID.test(v) ? v : null;
  }
  const supabase = await supabaseServer();
  // getUser() verifies the token with Supabase Auth (getSession() alone would trust the cookie).
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
});

export const getStaff = cache(async (): Promise<Staff | null> => {
  const userId = await getUserId();
  if (!userId) return null;
  const rows = await withStaff(userId, (tx) => tx<Staff[]>`select * from public.staff where id = auth.uid() and active`);
  return rows[0] ?? null;
});

export class NotAuthorizedError extends Error {
  constructor(message = "You don't have access to that.") {
    super(message);
  }
}

/** For pages: redirect to sign-in, or to the no-access page for non-staff accounts. */
export async function requireStaffPage(): Promise<Staff> {
  const userId = await getUserId();
  if (!userId) redirect("/login");
  const staff = await getStaff();
  if (!staff) redirect("/no-access");
  return staff;
}

/** For server actions and route handlers: throw instead of redirecting. */
export async function requireStaff(roles?: StaffRole[]): Promise<Staff> {
  const staff = await getStaff();
  if (!staff) throw new NotAuthorizedError("Please sign in with a staff account.");
  if (roles && !roles.includes(staff.role)) throw new NotAuthorizedError();
  return staff;
}
