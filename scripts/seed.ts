/**
 * Loads FICTIONAL demo data: staff accounts, customers, leads, work orders, quotes,
 * appointments, website intake samples, and sample photos/PDFs.
 *
 * Data is created through the same service functions the app uses, signed in as the
 * staff member who would do each step, so every row goes through row level security,
 * the status rules, and the activity history triggers. Timestamps are then backdated so
 * the dashboard looks like a normal week at the store.
 *
 * Local:    AUTH_MODE=local DATABASE_URL=... npx tsx scripts/seed.ts
 * Supabase: ALLOW_DEMO_SEED=1 DEMO_STAFF_PASSWORD=... (plus .env values) npx tsx scripts/seed.ts
 */
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { makeClient, runAs, type Tx } from "../lib/db-core";
import { addDays, storeLocalToUtc, todayInStore, weekday } from "../lib/format";
import { createCustomer } from "../lib/services/customers";
import { createWorkOrder, markPickedUp, markReadyForPickup, startWithoutQuote, addEmailLink } from "../lib/services/work-orders";
import { createQuoteVersion, markQuoteSent, recordDecision } from "../lib/services/quotes";
import { registerAttachment, markUploaded } from "../lib/services/attachments";
import { createLead, enqueueSubmission, importSubmission, updateLead } from "../lib/services/leads";
import { createAppointment } from "../lib/services/appointments";
import { appraisalPdf, ringPhotoPng } from "./sample-files";
import type { StaffRole } from "../lib/types";

const local = process.env.AUTH_MODE === "local";
const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) throw new Error("DATABASE_URL is required");
if (!local && process.env.ALLOW_DEMO_SEED !== "1") {
  throw new Error("Refusing to seed a hosted database without ALLOW_DEMO_SEED=1 (demo data only, never production).");
}

export const DEMO_STAFF: { key: string; full_name: string; short_name: string; email: string; role: StaffRole }[] = [
  { key: "pat", full_name: "Pat Larson", short_name: "Pat", email: "pat.admin@example.com", role: "admin" },
  { key: "alex", full_name: "Alex Moreno", short_name: "Alex", email: "alex.cr@example.com", role: "customer_relations" },
  { key: "sam", full_name: "Sam Whitaker", short_name: "Sam", email: "sam.jeweler@example.com", role: "jeweler" },
  { key: "dana", full_name: "Dana Kim", short_name: "Dana", email: "dana.jeweler@example.com", role: "jeweler" },
];
// Signed-in account that is NOT on the staff list. Used to prove access is denied.
export const OUTSIDER = { email: "not.staff@example.com" };

const sql = makeClient(dbUrl, 2);
const today = todayInStore();
const now = new Date();

function at(daysAgo: number, hhmm: string): Date {
  const d = storeLocalToUtc(addDays(today, -daysAgo), hhmm);
  return d > now ? new Date(now.getTime() - 60_000 * (daysAgo + 1)) : d;
}

/** Tuesday of the store week shown on the dashboard (Tue–Sat). */
function weekTuesday(): string {
  const wd = weekday(today);
  if (wd === 0) return addDays(today, 2); // Sunday -> upcoming week
  if (wd === 1) return addDays(today, 1); // Monday -> upcoming week
  return addDays(today, -(wd - 2));
}

async function ensureAuthUsers(): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const all = [...DEMO_STAFF.map((s) => ({ key: s.key, email: s.email })), { key: "outsider", email: OUTSIDER.email }];
  if (local) {
    for (const u of all) {
      const [row] = await sql<{ id: string }[]>`
        insert into auth.users (id, email) values (gen_random_uuid(), ${u.email})
        on conflict (email) do update set email = excluded.email returning id`;
      ids[u.key] = row.id;
    }
    return ids;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.DEMO_STAFF_PASSWORD;
  if (!url || !serviceKey || !password) throw new Error("NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and DEMO_STAFF_PASSWORD are required");
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: existing } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const u of all) {
    const found = existing?.users.find((x) => x.email === u.email);
    if (found) { ids[u.key] = found.id; continue; }
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    if (error || !data.user) throw error ?? new Error("createUser failed");
    ids[u.key] = data.user.id;
  }
  return ids;
}

async function storeFile(storagePath: string, body: Buffer, mime: string) {
  if (local) {
    const full = path.join(process.env.LOCAL_STORAGE_DIR ?? ".local-storage", storagePath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
    return;
  }
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { error } = await admin.storage.from(process.env.STORAGE_BUCKET ?? "ops-files").upload(storagePath, body, { contentType: mime, upsert: true });
  if (error) throw error;
}

async function main() {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from public.customers`;
  if (n > 0) {
    console.log("Database already has customers; skipping seed.");
    await sql.end();
    return;
  }

  const ids = await ensureAuthUsers();
  for (const s of DEMO_STAFF) {
    await sql`insert into public.staff (id, full_name, short_name, email, role)
              values (${ids[s.key]}, ${s.full_name}, ${s.short_name}, ${s.email}, ${s.role})
              on conflict (id) do nothing`;
  }
  const S = { pat: ids.pat, alex: ids.alex, sam: ids.sam, dana: ids.dana };

  let lastActivity = 0;
  const [{ m }] = await sql<{ m: string | null }[]>`select max(id)::text as m from public.activity_log`;
  lastActivity = Number(m ?? 0);

  /** Run a step as a staff member, then backdate the history it wrote. */
  async function step<T>(who: string, when: Date, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const result = await runAs(sql, who, fn);
    await sql`update public.activity_log set occurred_at = ${when} where id > ${lastActivity}`;
    const [{ m: max }] = await sql<{ m: string | null }[]>`select max(id)::text as m from public.activity_log`;
    lastActivity = Number(max ?? 0);
    return result;
  }

  // ---------------------------------------------------------------- customers
  const C: Record<string, string> = {};
  const people: [string, string, string, string, string, number][] = [
    ["avery", "Avery", "Collins", "avery.collins@example.com", "(402) 555-0141", 60],
    ["jamie", "Jamie", "Nguyen", "jamie.nguyen@example.com", "(402) 555-0118", 45],
    ["quinn", "Quinn", "Harper", "quinn.harper@example.com", "(402) 555-0177", 30],
    ["drew", "Drew", "Patel", "drew.patel@example.com", "(531) 555-0102", 21],
    ["elena", "Elena", "Ruiz", "elena.ruiz@example.com", "(402) 555-0163", 18],
    ["marcus", "Marcus", "Bell", "marcus.bell@example.com", "(402) 555-0129", 14],
    ["morgan", "Morgan", "Lee", "morgan.lee@example.com", "(531) 555-0190", 12],
    ["devin", "Devin", "Park", "devin.park@example.com", "(402) 555-0155", 26],
    ["riley", "Riley", "Dunn", "riley.dunn@example.com", "(402) 555-0136", 9],
    ["casey", "Casey", "Morgan", "casey.morgan@example.com", "(402) 555-0184", 0],
  ];
  for (const [key, first, last, email, phone, daysAgo] of people) {
    const c = await step(S.alex, at(daysAgo, "10:05"), (tx) =>
      createCustomer(tx, { first_name: first, last_name: last, email, phone }));
    C[key] = c.id;
  }

  // Website intake that was already reviewed (Taylor via Ring Facet, Jordan via PowerfulForm)
  const rfTaylor = await step(S.pat, at(1, "21:14"), (tx) => enqueueSubmission(tx, {
    source: "ring_facet", external_submission_id: "RF-20391", email_message_id: "<rf-20391@ringfacet.example>",
    gmail_thread_id: "thread-rf-taylor", submitted_at: at(1, "21:14").toISOString(),
    contact_name: "Taylor Adams", contact_email: "taylor.adams@example.com", contact_phone: "(402) 555-0107",
    interest: "Custom oval engagement ring", message: "Looking for a 2ct oval, hidden halo, platinum. Budget around $9k.",
    payload: { shape: "Oval", carat: "2.0", metal: "Platinum", style: "Hidden halo", budget: "$8,000–$10,000" },
  }));
  const pfJordan = await step(S.pat, at(4, "08:40"), (tx) => enqueueSubmission(tx, {
    source: "powerfulform", external_submission_id: "PF-88102", email_message_id: "<pf-88102@powerfulform.example>",
    gmail_thread_id: "thread-pf-jordan", submitted_at: at(4, "08:40").toISOString(),
    contact_name: "Jordan Brooks", contact_email: "jordan.brooks@example.com", contact_phone: "(402) 555-0122",
    interest: "Heirloom pendant redesign", message: "My grandmother's pendant. Would like to reset the stones into something I can wear daily.",
  }));
  const taylorLead = await step(S.alex, at(0, "08:55"), (tx) => importSubmission(tx, rfTaylor!.id, {
    customer_id: "new", owner_id: S.sam, next_step: "Send oval options and book a ring consult", due_date: addDays(today, 1),
  }));
  const jordanLead = await step(S.alex, at(3, "09:30"), (tx) => importSubmission(tx, pfJordan!.id, {
    customer_id: "new", owner_id: S.alex, next_step: "Follow up on reset sketches", due_date: addDays(today, 2),
  }));
  await step(S.alex, at(2, "15:10"), (tx) => updateLead(tx, jordanLead.id, {
    status: "contacted", owner_id: S.alex, next_step: "Call to review pendant sketch ideas", due_date: today,
  }));
  const [{ customer_id: jordanId }] = await sql<{ customer_id: string }[]>`select customer_id from public.leads where id = ${jordanLead.id}`;
  C.jordan = jordanId;
  const [{ customer_id: taylorId }] = await sql<{ customer_id: string }[]>`select customer_id from public.leads where id = ${taylorLead.id}`;
  C.taylor = taylorId;

  const morganLead = await step(S.alex, at(5, "13:20"), (tx) => createLead(tx, {
    customer_id: C.morgan, source: "clientbook", interest: "Appraisal consultation",
    details: "Estate pieces from her mother, wants insurance values.", owner_id: S.alex,
    next_step: "Meet for appraisal consult", due_date: addDays(weekTuesday(), 1),
  }));
  await step(S.alex, at(1, "16:00"), (tx) => createLead(tx, {
    customer_id: C.elena, source: "phone", interest: "Anniversary band", details: "Wants something to stack with her 2019 engagement ring.",
    owner_id: S.alex, next_step: "Send three band options", due_date: addDays(today, 2),
  }));
  await step(S.alex, at(0, "09:05"), (tx) => createLead(tx, {
    customer_id: C.marcus, source: "walk_in", interest: "Diamond stud upgrade", details: "Asked about trading up from 0.5ctw studs.",
    owner_id: S.dana, next_step: "Price 1ctw studs in 14K white", due_date: addDays(today, 3),
  }));

  // Pending submissions in the import review queue
  await step(S.pat, at(0, "06:52"), (tx) => enqueueSubmission(tx, {
    source: "ring_facet", external_submission_id: "RF-20417", email_message_id: "<rf-20417@ringfacet.example>",
    gmail_thread_id: "thread-rf-sydney", submitted_at: at(0, "06:52").toISOString(),
    contact_name: "Sydney Clark", contact_email: "sydney.clark@example.com", contact_phone: "(402) 555-0171",
    interest: "Round halo engagement ring", message: "Saw your halo designs on Instagram. Can I come in Saturday?",
    payload: { shape: "Round", carat: "1.5", metal: "14K White Gold", style: "Halo", budget: "$5,000–$7,000" },
  }));
  // Jordan again: same Gmail thread as the first request, but a NEW submission (new ID and Message-ID).
  await step(S.pat, at(0, "07:31"), (tx) => enqueueSubmission(tx, {
    source: "powerfulform", external_submission_id: "PF-88213", email_message_id: "<pf-88213@powerfulform.example>",
    gmail_thread_id: "thread-pf-jordan", submitted_at: at(0, "07:31").toISOString(),
    contact_name: "Jordan Brooks", contact_email: "jordan.brooks@example.com", contact_phone: "(402) 555-0122",
    interest: "Chain repair", message: "Separate from the pendant: my husband's chain snapped near the clasp.",
  }));
  await step(S.pat, at(1, "19:03"), (tx) => enqueueSubmission(tx, {
    source: "ring_facet", external_submission_id: "RF-20422", email_message_id: "<rf-20422@ringfacet.example>",
    gmail_thread_id: "thread-rf-noah", submitted_at: at(1, "19:03").toISOString(),
    contact_name: "Noah Bennett", contact_email: "noah.bennett@example.com", contact_phone: null,
    interest: "Emerald cut solitaire", message: "Proposing in March. Would like to see emerald cuts around 1.5ct.",
    payload: { shape: "Emerald", carat: "1.5", metal: "Yellow Gold", style: "Solitaire", budget: "$6,000–$8,000" },
  }));

  // ---------------------------------------------------------------- work orders
  await sql`select setval('public.work_order_number_seq', 1029)`;

  // MJ-1030 cleaning, no quote, picked up
  const wo1030 = await step(S.alex, at(8, "11:10"), (tx) => createWorkOrder(tx, {
    customer_id: C.avery, job_type: "cleaning", title: "Clean and inspect", requires_quote: false,
    item_description: "Platinum engagement ring and matching band", intake_condition: "Light buildup under the center stone. Prongs look secure.",
    assigned_to: S.dana, target_date: addDays(today, -8),
  }));
  await step(S.dana, at(8, "11:25"), (tx) => startWithoutQuote(tx, wo1030.id));
  await step(S.dana, at(8, "11:50"), (tx) => markReadyForPickup(tx, wo1030.id));
  await step(S.alex, at(6, "14:20"), (tx) => markPickedUp(tx, wo1030.id));

  // MJ-1031 sizing, approved, picked up
  const wo1031 = await step(S.alex, at(15, "10:30"), (tx) => createWorkOrder(tx, {
    customer_id: C.jamie, job_type: "repair", title: "Ring sizing", requires_quote: true,
    item_description: "14K yellow gold band, size 7", intake_condition: "Minor surface scratches. Wants size 7.5.",
    assigned_to: S.sam, target_date: addDays(today, -7),
  }));
  const q1031 = await step(S.sam, at(15, "13:00"), (tx) => createQuoteVersion(tx, { work_order_id: wo1031.id, price: "65.00", scope: "Size up one half size and polish.", turnaround: "5 business days" }));
  await step(S.alex, at(15, "13:20"), (tx) => markQuoteSent(tx, q1031.id, addDays(today, -13)));
  await step(S.alex, at(14, "09:45"), (tx) => recordDecision(tx, q1031.id, "approved", { note: "Approved by text" }));
  await step(S.sam, at(9, "16:00"), (tx) => markReadyForPickup(tx, wo1031.id));
  await step(S.alex, at(7, "12:15"), (tx) => markPickedUp(tx, wo1031.id));

  // MJ-1032 chain solder, in progress
  const wo1032 = await step(S.alex, at(6, "10:00"), (tx) => createWorkOrder(tx, {
    customer_id: C.quinn, job_type: "repair", title: "Chain solder", requires_quote: true,
    item_description: "18in sterling rope chain", intake_condition: "Broken link 2in from clasp. Some tarnish.",
    assigned_to: S.dana, target_date: addDays(today, 2),
  }));
  const q1032 = await step(S.dana, at(6, "12:30"), (tx) => createQuoteVersion(tx, { work_order_id: wo1032.id, price: "45.00", scope: "Solder broken link and clean chain.", turnaround: "1 week" }));
  await step(S.alex, at(6, "13:00"), (tx) => markQuoteSent(tx, q1032.id, addDays(today, -4)));
  await step(S.alex, at(5, "10:20"), (tx) => recordDecision(tx, q1032.id, "approved"));

  // MJ-1033 custom band with a revised quote, awaiting approval, follow-up due today
  const wo1033 = await step(S.alex, at(10, "15:00"), (tx) => createWorkOrder(tx, {
    customer_id: C.drew, job_type: "custom_design", title: "Custom wedding band", requires_quote: true,
    item_description: "Men's comfort-fit band, 6mm, hand-engraved edge", intake_condition: "New piece. Customer brought reference photos.",
    assigned_to: S.sam, target_date: addDays(today, 21),
  }));
  const q1033a = await step(S.sam, at(9, "11:00"), (tx) => createQuoteVersion(tx, { work_order_id: wo1033.id, price: "2150.00", scope: "6mm 18K yellow gold comfort-fit band with hand-engraved milgrain edge.", turnaround: "3 weeks" }));
  await step(S.alex, at(9, "11:30"), (tx) => markQuoteSent(tx, q1033a.id, addDays(today, -6)));
  await step(S.alex, at(5, "17:10"), (tx) => recordDecision(tx, q1033a.id, "declined", { note: "Asked for 14K to bring the price down", afterDecline: "revise" }));
  const q1033b = await step(S.sam, at(4, "10:05"), (tx) => createQuoteVersion(tx, { work_order_id: wo1033.id, price: "1850.00", scope: "6mm 14K yellow gold comfort-fit band with hand-engraved milgrain edge.", turnaround: "3 weeks" }));
  await step(S.alex, at(4, "10:40"), (tx) => markQuoteSent(tx, q1033b.id, today));

  // MJ-1034 watch band pin repair, ready for pickup
  const wo1034 = await step(S.alex, at(7, "09:40"), (tx) => createWorkOrder(tx, {
    customer_id: C.elena, job_type: "repair", title: "Bracelet clasp repair", requires_quote: true,
    item_description: "14K white gold tennis bracelet", intake_condition: "Box clasp won't stay closed. All stones present.",
    assigned_to: S.dana, target_date: addDays(today, -1),
  }));
  const q1034 = await step(S.dana, at(7, "11:00"), (tx) => createQuoteVersion(tx, { work_order_id: wo1034.id, price: "85.00", scope: "Tighten box clasp, add safety latch tension, clean.", turnaround: "1 week" }));
  await step(S.alex, at(7, "11:15"), (tx) => markQuoteSent(tx, q1034.id, null));
  await step(S.alex, at(6, "09:00"), (tx) => recordDecision(tx, q1034.id, "approved"));
  await step(S.dana, at(1, "15:30"), (tx) => markReadyForPickup(tx, wo1034.id));

  // MJ-1035 insurance appraisal, needs quote
  await step(S.alex, at(2, "11:00"), (tx) => createWorkOrder(tx, {
    customer_id: C.marcus, job_type: "appraisal", title: "Insurance appraisal", requires_quote: true,
    item_description: "Men's diamond ring, ~1ct center", intake_condition: "Good condition. Light wear on shank.",
    assigned_to: S.sam, target_date: addDays(today, 5),
  }));
  // MJ-1036 returning customer, needs quote
  await step(S.alex, at(1, "12:10"), (tx) => createWorkOrder(tx, {
    customer_id: C.avery, job_type: "repair", title: "Earring post replacement", requires_quote: true,
    item_description: "Pair of 14K yellow gold pearl studs", intake_condition: "Left post bent and loose at the base.",
    assigned_to: S.dana, target_date: addDays(today, 6),
  }));
  // MJ-1037 cleaning, no quote, in progress
  const wo1037 = await step(S.alex, at(0, "09:40"), (tx) => createWorkOrder(tx, {
    customer_id: C.morgan, job_type: "cleaning", title: "Clean and inspect", requires_quote: false,
    item_description: "Yellow gold cocktail ring with sapphire", intake_condition: "Heavy buildup. Customer waiting in store.",
    assigned_to: S.dana, target_date: today,
  }));
  await step(S.dana, at(0, "09:45"), (tx) => startWithoutQuote(tx, wo1037.id));

  // MJ-1038 custom setting, in progress, waiting on vendor
  const wo1038 = await step(S.alex, at(20, "14:00"), (tx) => createWorkOrder(tx, {
    customer_id: C.devin, job_type: "custom_design", title: "Custom setting", requires_quote: true,
    item_description: "Customer's 1.2ct cushion sapphire, new bezel setting", intake_condition: "Loose stone in a padded case. Small chip on one corner (noted with customer).",
    assigned_to: S.sam, target_date: addDays(today, 10), shopify_order_ref: "#MJ-S1187",
  }));
  const q1038 = await step(S.sam, at(19, "10:00"), (tx) => createQuoteVersion(tx, { work_order_id: wo1038.id, price: "1425.00", scope: "Cast 14K white gold bezel setting with knife-edge band, set customer's sapphire.", turnaround: "3–4 weeks (casting vendor)" }));
  await step(S.alex, at(19, "10:30"), (tx) => markQuoteSent(tx, q1038.id, null));
  await step(S.alex, at(18, "12:00"), (tx) => recordDecision(tx, q1038.id, "approved", { note: "Deposit taken in Shopify" }));
  await step(S.sam, at(1, "16:45"), async (tx) => {
    await addEmailLink(tx, wo1038.id, "https://mail.google.com/mail/u/0/#inbox/FMfcgzExampleVendorThread", "Casting quote: bezel CAD v2", "Sample Casting Co.");
    await tx`update public.work_orders set notes = 'Waiting on casting vendor to confirm CAD v2. Vendor reply pending.' where id = ${wo1038.id}`;
  });

  // MJ-1039 appraisal, needs quote
  await step(S.alex, at(0, "10:15"), (tx) => createWorkOrder(tx, {
    customer_id: C.quinn, job_type: "appraisal", title: "Estate appraisal", requires_quote: true,
    item_description: "Vintage filigree brooch with seed pearls", intake_condition: "Two pearls missing. Pin catch works.",
    assigned_to: S.sam, target_date: addDays(today, 7),
  }));
  // MJ-1040 rhodium plating, needs quote
  await step(S.alex, at(0, "10:30"), (tx) => createWorkOrder(tx, {
    customer_id: C.jamie, job_type: "repair", title: "Rhodium plating", requires_quote: true,
    item_description: "14K white gold engagement ring", intake_condition: "Yellowing showing through on the shank.",
    assigned_to: S.dana, target_date: addDays(today, 5),
  }));

  // MJ-1041 appraisal with PDF, ready for pickup
  const wo1041 = await step(S.alex, at(6, "10:00"), (tx) => createWorkOrder(tx, {
    customer_id: C.riley, job_type: "appraisal", title: "Appraisal", requires_quote: true,
    item_description: "Ladies' three-stone diamond ring, 14K white gold", intake_condition: "Good condition. Center stone slightly loose (customer informed).",
    assigned_to: S.sam, target_date: addDays(today, -1),
  }));
  const q1041 = await step(S.sam, at(6, "10:20"), (tx) => createQuoteVersion(tx, { work_order_id: wo1041.id, price: "95.00", scope: "Written insurance appraisal with photos.", turnaround: "5 business days" }));
  await step(S.alex, at(6, "10:25"), (tx) => markQuoteSent(tx, q1041.id, null, "in_store"));
  await step(S.alex, at(6, "10:26"), (tx) => recordDecision(tx, q1041.id, "approved", { note: "Approved at the counter" }));
  const pdf = appraisalPdf([
    "Martin's Jewelry - Insurance Appraisal (SAMPLE)",
    "FICTIONAL DOCUMENT FOR PROTOTYPE TESTING ONLY",
    "Client: Riley Dunn        Work order: MJ-1041",
    "Item: Ladies' three-stone diamond ring, 14K white gold",
    "Center: round brilliant, approx. 0.75ct, G color, SI1",
    "Sides: two round brilliants, approx. 0.50ctw",
    "Replacement value: $6,400.00 (sample)",
    "Appraiser: Sam Whitaker (fictional)",
  ]);
  const a1041 = await step(S.sam, at(0, "09:10"), (tx) => registerAttachment(tx, {
    work_order_id: wo1041.id, file_name: "MJ-1041-appraisal.pdf", mime_type: "application/pdf", size_bytes: pdf.length,
  }));
  await storeFile(a1041.storage_path, pdf, "application/pdf");
  await step(S.sam, at(0, "09:12"), (tx) => markUploaded(tx, a1041.id));
  await step(S.sam, at(0, "09:15"), (tx) => markReadyForPickup(tx, wo1041.id));

  // MJ-1042 prong repair: two intake photos, quote ready to send ($145)
  const wo1042 = await step(S.alex, at(0, "09:20"), (tx) => createWorkOrder(tx, {
    customer_id: C.casey, job_type: "repair", title: "Prong repair", requires_quote: true,
    item_description: "14K yellow gold solitaire. Loose center stone; worn prong at 2 o'clock.",
    intake_condition: "Center stone moves slightly. Prong at 2 o'clock worn thin. Light scratches on band.",
    assigned_to: S.sam, target_date: addDays(today, 7),
  }));
  for (const [i, v] of [[1, 0], [2, 1]] as const) {
    const img = ringPhotoPng(v);
    const a = await step(S.alex, at(0, "09:24"), (tx) => registerAttachment(tx, {
      work_order_id: wo1042.id, file_name: `intake-${i}.png`, mime_type: "image/png", size_bytes: img.length,
    }));
    await storeFile(a.storage_path, img, "image/png");
    await step(S.alex, at(0, "09:24"), (tx) => markUploaded(tx, a.id));
  }
  await step(S.sam, at(0, "10:42"), (tx) => createQuoteVersion(tx, {
    work_order_id: wo1042.id, price: "145.00", scope: "Retip one prong and check stone security.", turnaround: "1 week",
  }));

  // Intake photos for a couple of other jobs
  for (const [wo, v, who, d] of [[wo1032.id, 2, S.alex, 6], [wo1038.id, 1, S.alex, 20]] as const) {
    const img = ringPhotoPng(v);
    const a = await step(who, at(d, "10:05"), (tx) => registerAttachment(tx, { work_order_id: wo, file_name: "intake-1.png", mime_type: "image/png", size_bytes: img.length }));
    await storeFile(a.storage_path, img, "image/png");
    await step(who, at(d, "10:05"), (tx) => markUploaded(tx, a.id));
  }

  // ---------------------------------------------------------------- appointments (Tue–Sat strip)
  const tue = weekTuesday();
  const appt = async (dayOffset: number, hhmm: string, mins: number, customer: string, kind: Parameters<typeof createAppointment>[1]["kind"], extra: Partial<Parameters<typeof createAppointment>[1]> = {}) => {
    const start = storeLocalToUtc(addDays(tue, dayOffset), hhmm);
    await step(S.alex, at(0, "09:30"), (tx) => createAppointment(tx, {
      customer_id: customer, kind, starts_at: start, ends_at: new Date(start.getTime() + mins * 60000),
      staff_id: kind.includes("consult") ? S.sam : S.alex, booked_via: "clientbook", ...extra,
    }));
  };
  await appt(0, "11:00", 45, C.taylor, "ring_consult", { lead_id: taylorLead.id });
  await appt(1, "10:30", 30, C.morgan, "appraisal", { lead_id: morganLead.id });
  await appt(1, "14:00", 15, C.casey, "repair_drop_off", { work_order_id: wo1042.id, booked_via: "manual" });
  await appt(2, "13:00", 60, C.jordan, "custom_consult", { lead_id: jordanLead.id });
  await appt(3, "11:30", 15, C.riley, "pickup", { work_order_id: wo1041.id });
  await appt(4, "10:00", 45, C.drew, "ring_consult", { work_order_id: wo1033.id });

  // ---------------------------------------------------------------- make created_at match the story
  await sql.begin(async (tx) => {
    for (const t of ["customers", "work_orders", "quote_versions", "attachments", "leads", "intake_submissions"]) {
      await tx.unsafe(`alter table public.${t} disable trigger user`);
    }
    await tx`update public.customers c set created_at = a.t from (
      select customer_id, min(occurred_at) t from public.activity_log where action = 'customer.created' group by 1) a
      where a.customer_id = c.id`;
    await tx`update public.work_orders w set created_at = a.t, updated_at = a.u from (
      select work_order_id, min(occurred_at) t, max(occurred_at) u from public.activity_log where work_order_id is not null group by 1) a
      where a.work_order_id = w.id`;
    await tx`update public.quote_versions q set created_at = a.occurred_at from public.activity_log a
      where a.action = 'quote.created' and (a.details->>'quote_id')::uuid = q.id`;
    await tx`update public.quote_versions q set sent_at = a.occurred_at from public.activity_log a
      where a.action = 'quote.sent' and (a.details->>'quote_id')::uuid = q.id`;
    await tx`update public.quote_versions q set decided_at = a.occurred_at from public.activity_log a
      where a.action in ('quote.approved', 'quote.declined') and (a.details->>'quote_id')::uuid = q.id`;
    await tx`update public.attachments t set created_at = a.occurred_at, uploaded_at = a.occurred_at from public.activity_log a
      where a.action = 'attachment.uploaded' and (a.details->>'attachment_id')::uuid = t.id`;
    await tx`update public.leads l set created_at = a.t from (
      select lead_id, min(occurred_at) t from public.activity_log where lead_id is not null group by 1) a where a.lead_id = l.id`;
    await tx`update public.work_orders set picked_up_at = updated_at where closed_reason = 'picked_up'`;
    for (const t of ["customers", "work_orders", "quote_versions", "attachments", "leads", "intake_submissions"]) {
      await tx.unsafe(`alter table public.${t} enable trigger user`);
    }
  });

  console.log("Seeded fictional demo data.");
  console.log("Staff:", DEMO_STAFF.map((s) => `${s.full_name} <${s.email}> (${s.role})`).join(", "));
  await sql.end();
}

main().catch(async (e) => {
  console.error(e);
  await sql.end();
  process.exit(1);
});
