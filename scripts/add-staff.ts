/**
 * Invite a staff member and give them a role.
 *   npx tsx scripts/add-staff.ts "Full Name" email@martinjewelry.net jeweler|customer_relations|admin
 * Sends a Supabase invite email (they set their own password). Run from a trusted computer.
 * To remove access later, set staff.active = false (history keeps their name).
 */
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { makeClient } from "../lib/db-core";

const [fullName, email, role] = process.argv.slice(2);
if (!fullName || !email || !["admin", "customer_relations", "jeweler"].includes(role ?? "")) {
  console.error('Usage: add-staff.ts "Full Name" email role');
  process.exit(1);
}

async function main() {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const redirectTo = process.env.APP_URL ? `${process.env.APP_URL}/login` : undefined;
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (error || !data.user) throw error ?? new Error("Invite failed");
  const sql = makeClient(process.env.DATABASE_URL!, 1);
  await sql`insert into public.staff (id, full_name, short_name, email, role)
            values (${data.user.id}, ${fullName}, ${fullName.split(" ")[0]}, ${email}, ${role})
            on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, active = true`;
  await sql.end();
  console.log(`Invited ${fullName} <${email}> as ${role}.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
