// Access control: proves that people who aren't active staff can't open customer records or files,
// even when they talk to the database directly (which is what the Supabase API allows).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { as, people, rejects, sql } from "./helpers";
import { getCustomerHistory, searchAll } from "../lib/services/customers";
import { getAttachment } from "../lib/services/attachments";

let P: Awaited<ReturnType<typeof people>>;
let customerId: string;
let attachmentId: string;
let storagePath: string;

before(async () => {
  P = await people();
  const [a] = await sql<{ id: string; customer_id: string; storage_path: string }[]>`
    select id, customer_id, storage_path from public.attachments where upload_status = 'uploaded' limit 1`;
  attachmentId = a.id;
  customerId = a.customer_id;
  storagePath = a.storage_path;
  await sql`insert into storage.objects (bucket_id, name) values ('ops-files', ${storagePath}) on conflict do nothing`;
});
after(async () => {
  await sql`update public.staff set active = true`;
  await sql.end();
});

const TABLES = ["customers", "work_orders", "quote_versions", "leads", "appointments", "attachments", "activity_log", "intake_submissions", "staff", "email_links"];

describe("signed-in account that is not staff", () => {
  test("sees no rows in any table", async () => {
    for (const t of TABLES) {
      const rows = await as(P.outsider, (tx) => tx.unsafe(`select * from public.${t}`));
      assert.equal(rows.length, 0, `${t} should be empty for non-staff`);
    }
  });

  test("can't open a customer record, search, or read a file record", async () => {
    assert.equal(await as(P.outsider, (tx) => getCustomerHistory(tx, customerId)), null);
    assert.deepEqual(await as(P.outsider, (tx) => searchAll(tx, "Casey")), []);
    assert.equal(await as(P.outsider, (tx) => getAttachment(tx, attachmentId)), null);
  });

  test("can't list or read files in storage", async () => {
    const objs = await as(P.outsider, (tx) => tx`select * from storage.objects where bucket_id = 'ops-files'`);
    assert.equal(objs.length, 0);
    const staffObjs = await as(P.cr, (tx) => tx`select * from storage.objects where bucket_id = 'ops-files'`);
    assert.ok(staffObjs.length > 0, "staff can see the same object");
  });

  test("can't upload into the bucket or write records", async () => {
    await rejects(as(P.outsider, (tx) => tx`insert into storage.objects (bucket_id, name) values ('ops-files', 'customers/x/evil.jpg')`), /row-level security/);
    await rejects(as(P.outsider, (tx) => tx`insert into public.customers (first_name, phone) values ('Mallory', '4025550000')`), /row-level security/);
    await rejects(as(P.outsider, (tx) => tx`insert into public.staff (id, full_name, short_name, email, role) values (auth.uid(), 'Me', 'Me', 'me@example.com', 'admin')`), /row-level security/);
  });
});

describe("anonymous (not signed in)", () => {
  test("has no access at all", async () => {
    await rejects(as(null, (tx) => tx`select * from public.customers`), /permission denied/);
    await rejects(as(null, (tx) => tx`select * from public.attachments`), /permission denied/);
  });
});

describe("staff roles", () => {
  test("a deactivated staff member loses access immediately", async () => {
    await sql`update public.staff set active = false where id = ${P.jeweler2}`;
    const rows = await as(P.jeweler2, (tx) => tx`select * from public.customers`);
    assert.equal(rows.length, 0);
    await sql`update public.staff set active = true where id = ${P.jeweler2}`;
    const back = await as(P.jeweler2, (tx) => tx`select * from public.customers`);
    assert.ok(back.length > 0);
  });

  test("only admins manage staff; nobody can rewrite history", async () => {
    await as(P.cr, (tx) => tx`update public.staff set role = 'admin' where id = ${P.cr}`);
    const [me] = await sql<{ role: string }[]>`select role from public.staff where id = ${P.cr}`;
    assert.equal(me.role, "customer_relations", "CR could not promote themselves");
    await rejects(as(P.admin, (tx) => tx`update public.activity_log set summary = 'edited'`), /permission denied/);
    await rejects(as(P.admin, (tx) => tx`delete from public.activity_log`), /permission denied/);
    await rejects(as(P.admin, (tx) => tx`insert into public.activity_log (action, summary) values ('fake', 'fake')`), /permission denied/);
  });

  test("work orders can't be deleted, only closed", async () => {
    const [wo] = await sql<{ id: string }[]>`select id from public.work_orders limit 1`;
    await rejects(as(P.admin, (tx) => tx`delete from public.work_orders where id = ${wo.id}`), /permission denied/);
  });
});
