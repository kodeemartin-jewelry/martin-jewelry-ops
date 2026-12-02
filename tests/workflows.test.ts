// End-to-end workflow tests against a local Postgres with the real migrations.
// Every step runs as the staff member who would do it, through row level security.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { as, people, rejects, sql, uniq } from "./helpers";
import { createCustomer, findCustomerMatches, getCustomerHistory, searchAll } from "../lib/services/customers";
import { createWorkOrder, getWorkOrderDetail, markPickedUp, markReadyForPickup, setStatus, startWithoutQuote } from "../lib/services/work-orders";
import { createQuoteVersion, markQuoteSent, recordDecision } from "../lib/services/quotes";
import { markFailed, markRetrying, markUploaded, registerAttachment } from "../lib/services/attachments";
import { createLead, enqueueSubmission, importSubmission, listIntakeQueue } from "../lib/services/leads";
import { clientbookQuoteText } from "../lib/quote-text";
import { formatPrice, parsePriceInput } from "../lib/format";

let P: Awaited<ReturnType<typeof people>>;
before(async () => { P = await people(); });
after(async () => { await sql.end(); });

describe("smallest working flow: repair from intake to pickup", () => {
  test("find or add customer → repair → 2 photos → exact quote → copy → approval → finish → picked up", async () => {
    const tag = uniq();
    // 1. Find the customer; not there, so add them.
    const found = await as(P.cr, (tx) => searchAll(tx, `Jordan Test${tag}`));
    assert.equal(found.length, 0);
    const customer = await as(P.cr, (tx) => createCustomer(tx, {
      first_name: "Jordan", last_name: `Test${tag}`, phone: "(402) 555-0199", email: `jordan.${tag}@example.com`,
    }));
    const byEmail = await as(P.cr, (tx) => searchAll(tx, `jordan.${tag}@example`));
    assert.ok(byEmail.some((r) => r.id === customer.id), "search by email finds the customer");

    // 2. Repair order. Starts at Intake, goes to Needs Quote, gets a unique MJ- number.
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, {
      customer_id: customer.id, job_type: "repair", title: "Prong repair", requires_quote: true,
      item_description: "14K yellow gold solitaire", intake_condition: "Worn prong at 2 o'clock",
      assigned_to: P.jeweler, target_date: "2026-12-09",
    }));
    assert.match(wo.number, /^MJ-\d+$/);
    assert.equal(wo.status, "needs_quote");
    const byJob = await as(P.cr, (tx) => searchAll(tx, wo.number.replace("MJ-", "")));
    assert.ok(byJob.some((r) => r.id === wo.id), "search by job number finds the work order");

    // 3. Two intake photos, each registered once and linked to the job + customer.
    for (const n of [1, 2]) {
      const a = await as(P.cr, (tx) => registerAttachment(tx, { work_order_id: wo.id, file_name: `intake-${n}.jpg`, mime_type: "image/jpeg", size_bytes: 120_000 }));
      assert.equal(a.customer_id, customer.id);
      assert.ok(a.storage_path.startsWith(`customers/${customer.id}/work-orders/${wo.id}/`));
      await as(P.cr, (tx) => markUploaded(tx, a.id));
    }

    // 4. Customer relations can't set the price. The jeweler enters it exactly.
    await rejects(as(P.cr, (tx) => createQuoteVersion(tx, { work_order_id: wo.id, price: "145.00", scope: "x", turnaround: "1 week" })), /row-level security/);
    const q = await as(P.jeweler, (tx) => createQuoteVersion(tx, {
      work_order_id: wo.id, price: "145.00", scope: "Retip one prong and check stone security.", turnaround: "1 week",
    }));
    assert.equal(q.version, 1);
    assert.equal(q.price, "145.00");

    // 5. Copy text carries the jeweler's price exactly.
    const text = clientbookQuoteText({ firstName: "Jordan", workOrderNumber: wo.number, title: "Prong repair", price: q.price, scope: q.scope, turnaround: q.turnaround, version: 1 });
    assert.match(text, /Price: \$145\.00\n/);
    assert.ok(!/\$1[0-9]{2}\.[0-9]{2}/.test(text.replace("$145.00", "")), "no other price in the text");

    // 6. The jeweler can't mark it sent; customer relations can.
    await as(P.jeweler, (tx) => markQuoteSent(tx, q.id, "2026-12-04")); // RLS: update silently affects 0 rows
    let d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.quotes[0].status, "ready_to_send", "jeweler could not mark sent");
    await as(P.cr, (tx) => markQuoteSent(tx, q.id, "2026-12-04"));
    d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.workOrder.status, "awaiting_approval");
    assert.equal(d!.quotes[0].sent_by, P.cr, "sent_by stamped from the session");

    // 7. Approval → In progress → Ready for pickup → Closed (picked up)
    await as(P.cr, (tx) => recordDecision(tx, q.id, "approved", { note: "Approved by text" }));
    d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.workOrder.status, "in_progress");
    assert.equal(d!.quotes[0].decided_by, P.cr);
    await as(P.jeweler, (tx) => markReadyForPickup(tx, wo.id));
    await as(P.cr, (tx) => markPickedUp(tx, wo.id));
    d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.workOrder.status, "closed");
    assert.equal(d!.workOrder.closed_reason, "picked_up");
    assert.ok(d!.workOrder.picked_up_at);

    // 8. Who did what and when
    const actions = d!.activity.map((a) => `${a.action}:${a.actor_name}`).reverse();
    for (const expected of ["work_order.opened:Alex", "attachment.uploaded:Alex", "quote.created:Sam", "quote.sent:Alex", "quote.approved:Alex", "work_order.status:Sam", "work_order.status:Alex"]) {
      assert.ok(actions.includes(expected), `history has ${expected}`);
    }
    assert.equal(d!.attachments.filter((a) => a.upload_status === "uploaded").length, 2);

    // Customer history shows the job's photos without a second copy.
    const h = await as(P.cr, (tx) => getCustomerHistory(tx, customer.id));
    assert.equal(h!.attachments.length, 2);
  });

  test("status rules: can't skip to approval or start a quoted job without approval", async () => {
    const c = await as(P.cr, (tx) => createCustomer(tx, { first_name: "Rule", last_name: uniq(), phone: "4025550100" }));
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, { customer_id: c.id, job_type: "repair", title: "Sizing", requires_quote: true, item_description: "Band", intake_condition: "ok" }));
    await rejects(as(P.cr, (tx) => setStatus(tx, wo.id, "in_progress")), /cannot move/);
    await rejects(as(P.cr, (tx) => setStatus(tx, wo.id, "ready_to_send")), /cannot move|jeweler must enter/);
    await rejects(as(P.cr, (tx) => tx`update public.work_orders set number = 'MJ-1' where id = ${wo.id}`), /cannot be changed/);
  });
});

describe("revised quote", () => {
  test("price change creates v2; v1 stays exactly as sent and can't be edited", async () => {
    const c = await as(P.cr, (tx) => createCustomer(tx, { first_name: "Rev", last_name: uniq(), email: `rev.${uniq()}@example.com` }));
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, { customer_id: c.id, job_type: "custom_design", title: "Custom band", requires_quote: true, item_description: "Band", intake_condition: "New" }));
    const v1 = await as(P.jeweler, (tx) => createQuoteVersion(tx, { work_order_id: wo.id, price: "2150.00", scope: "18K band", turnaround: "3 weeks" }));
    await as(P.cr, (tx) => markQuoteSent(tx, v1.id, null));

    // Nobody can overwrite a quote, not even an admin.
    await rejects(as(P.admin, (tx) => tx`update public.quote_versions set price = 1999 where id = ${v1.id}`), /cannot be edited/);
    await as(P.jeweler, (tx) => tx`update public.quote_versions set scope = 'changed' where id = ${v1.id}`); // no update policy for jewelers: 0 rows
    const [still] = await sql<{ scope: string }[]>`select scope from public.quote_versions where id = ${v1.id}`;
    assert.equal(still.scope, "18K band");
    await rejects(as(P.admin, (tx) => tx`delete from public.quote_versions where id = ${v1.id}`), /permission denied/);

    await as(P.cr, (tx) => recordDecision(tx, v1.id, "declined", { note: "Wants 14K", afterDecline: "revise" }));
    const v2 = await as(P.jeweler, (tx) => createQuoteVersion(tx, { work_order_id: wo.id, price: "1850.00", scope: "14K band", turnaround: "3 weeks" }));
    assert.equal(v2.version, 2);
    const d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.workOrder.status, "ready_to_send");
    const old = d!.quotes.find((q) => q.version === 1)!;
    assert.equal(old.price, "2150.00");
    assert.equal(old.scope, "18K band");
    assert.equal(old.status, "declined");
    assert.ok(old.sent_at);
  });

  test("a scope change while in progress also makes a new version and supersedes the approved one", async () => {
    const c = await as(P.cr, (tx) => createCustomer(tx, { first_name: "Mid", last_name: uniq(), phone: "4025550101" }));
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, { customer_id: c.id, job_type: "repair", title: "Repair", requires_quote: true, item_description: "Ring", intake_condition: "ok" }));
    const v1 = await as(P.jeweler, (tx) => createQuoteVersion(tx, { work_order_id: wo.id, price: "60.00", scope: "Solder", turnaround: "1 week" }));
    await as(P.cr, (tx) => markQuoteSent(tx, v1.id, null));
    await as(P.cr, (tx) => recordDecision(tx, v1.id, "approved"));
    await as(P.jeweler, (tx) => createQuoteVersion(tx, { work_order_id: wo.id, price: "95.00", scope: "Solder + replace jump ring", turnaround: "1 week" }));
    const d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.workOrder.status, "ready_to_send");
    assert.equal(d!.quotes.find((q) => q.version === 1)!.status, "superseded");
    assert.equal(d!.quotes.find((q) => q.version === 1)!.price, "60.00");
  });
});

describe("no-quote cleaning", () => {
  test("skips the quote steps", async () => {
    const c = await as(P.cr, (tx) => createCustomer(tx, { first_name: "Clean", last_name: uniq(), phone: "4025550102" }));
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, { customer_id: c.id, job_type: "cleaning", title: "Clean and inspect", requires_quote: false, item_description: "Ring", intake_condition: "Buildup" }));
    assert.equal(wo.status, "intake");
    await as(P.jeweler2, (tx) => startWithoutQuote(tx, wo.id));
    await as(P.jeweler2, (tx) => markReadyForPickup(tx, wo.id));
    await as(P.cr, (tx) => markPickedUp(tx, wo.id));
    const d = await as(P.cr, (tx) => getWorkOrderDetail(tx, wo.id));
    assert.equal(d!.workOrder.status, "closed");
    assert.equal(d!.quotes.length, 0);
  });
});

describe("appraisal with PDF", () => {
  test("PDF is linked to the job and shows in customer history", async () => {
    const c = await as(P.cr, (tx) => createCustomer(tx, { first_name: "Appr", last_name: uniq(), phone: "4025550103" }));
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, { customer_id: c.id, job_type: "appraisal", title: "Appraisal", requires_quote: true, item_description: "Three-stone ring", intake_condition: "Good" }));
    const a = await as(P.jeweler, (tx) => registerAttachment(tx, { work_order_id: wo.id, file_name: "appraisal.pdf", mime_type: "application/pdf", size_bytes: 52_000 }));
    assert.equal(a.kind, "appraisal_pdf");
    await as(P.jeweler, (tx) => markUploaded(tx, a.id));
    const h = await as(P.cr, (tx) => getCustomerHistory(tx, c.id));
    assert.equal(h!.attachments.length, 1);
    assert.equal(h!.attachments[0].work_order_number, wo.number);
    assert.ok(h!.activity.some((x) => x.summary === "Appraisal PDF uploaded: appraisal.pdf"));
    // Unsupported types are refused (app and database).
    await rejects(as(P.jeweler, (tx) => registerAttachment(tx, { work_order_id: wo.id, file_name: "x.exe", mime_type: "application/x-msdownload", size_bytes: 10 })));
    await rejects(as(P.jeweler, (tx) => tx`insert into public.attachments (customer_id, work_order_id, kind, file_name, mime_type, size_bytes, storage_path)
      values (${c.id}, ${wo.id}, 'document', 'x.svg', 'image/svg+xml', 10, ${"bad/" + uniq()})`), /check constraint/);
  });

  test("a failed upload is retried on the same record (no duplicates)", async () => {
    const c = await as(P.cr, (tx) => createCustomer(tx, { first_name: "Retry", last_name: uniq(), phone: "4025550104" }));
    const wo = await as(P.cr, (tx) => createWorkOrder(tx, { customer_id: c.id, job_type: "repair", title: "Repair", requires_quote: true, item_description: "Ring", intake_condition: "ok" }));
    const a = await as(P.cr, (tx) => registerAttachment(tx, { work_order_id: wo.id, file_name: "photo.jpg", mime_type: "image/jpeg", size_bytes: 1000 }));
    await as(P.cr, (tx) => markFailed(tx, a.id, "Network error"));
    const again = await as(P.cr, (tx) => markRetrying(tx, a.id));
    assert.equal(again!.id, a.id);
    assert.equal(again!.storage_path, a.storage_path);
    assert.equal(again!.upload_attempts, 2);
    await as(P.cr, (tx) => markUploaded(tx, a.id));
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int n from public.attachments where work_order_id = ${wo.id}`;
    assert.equal(n, 1);
    await rejects(as(P.cr, (tx) => tx`update public.attachments set storage_path = 'elsewhere' where id = ${a.id}`), /cannot be changed/);
  });
});

describe("website intake (Ring Facet / PowerfulForm)", () => {
  test("dedupes by submission ID or Message-ID, never by Gmail thread", async () => {
    const t = uniq();
    const base = {
      source: "ring_facet" as const, gmail_thread_id: `thread-${t}`, submitted_at: new Date().toISOString(),
      contact_name: "Avery Collins", contact_email: "avery.collins@example.com", contact_phone: "(402) 555-0141",
      interest: "Oval halo engagement ring", payload: { shape: "Oval", carat: "1.8", metal: "Platinum" },
    };
    const first = await as(P.admin, (tx) => enqueueSubmission(tx, { ...base, external_submission_id: `RF-${t}-1`, email_message_id: `<m1-${t}@ringfacet.example>` }));
    assert.ok(first);
    const dupe = await as(P.admin, (tx) => enqueueSubmission(tx, { ...base, external_submission_id: `RF-${t}-1`, email_message_id: `<m1-${t}@ringfacet.example>` }));
    assert.equal(dupe, null, "same submission ID is skipped");
    const dupeByMessage = await as(P.admin, (tx) => enqueueSubmission(tx, { ...base, external_submission_id: null, email_message_id: `<m1-${t}@ringfacet.example>` }));
    assert.equal(dupeByMessage, null, "same email Message-ID is skipped");
    const sameThreadNewRequest = await as(P.admin, (tx) => enqueueSubmission(tx, {
      ...base, interest: "Matching wedding band", external_submission_id: `RF-${t}-2`, email_message_id: `<m2-${t}@ringfacet.example>`,
    }));
    assert.ok(sameThreadNewRequest, "a new request in the same Gmail thread is kept");

    // Review: returning customer is matched by email, lead gets owner + next step + due date.
    const queue = await as(P.cr, (tx) => listIntakeQueue(tx));
    const item = queue.find((q) => q.id === sameThreadNewRequest!.id)!;
    assert.ok(item.matches.length >= 1, "matched existing customer");
    const lead = await as(P.cr, (tx) => importSubmission(tx, item.id, {
      customer_id: item.matches[0].id, owner_id: P.jeweler, next_step: "Send band options", due_date: "2026-12-05",
    }));
    assert.equal(lead.customer_id, item.matches[0].id);
    assert.equal(lead.source, "ring_facet");
    await rejects(as(P.cr, (tx) => importSubmission(tx, item.id, { customer_id: "new", owner_id: P.cr, next_step: "x", due_date: "2026-12-05" })), /already reviewed/);
    await rejects(as(P.admin, (tx) => tx`update public.intake_submissions set external_submission_id = 'changed' where id = ${first!.id}`), /read-only/);
  });

  test("an active lead must have an owner, next step and due date", async () => {
    const [c] = await as(P.cr, (tx) => findCustomerMatches(tx, "avery.collins@example.com", null));
    await rejects(as(P.cr, (tx) => tx`insert into public.leads (customer_id, source, interest) values (${c.id}, 'phone', 'Watch battery')`), /leads_active_requirements/);
    const ok = await as(P.cr, (tx) => createLead(tx, { customer_id: c.id, source: "phone", interest: "Watch battery", owner_id: P.cr, next_step: "Call back", due_date: "2026-12-03" }));
    assert.ok(ok.id);
  });

  test("jewelers can't open the raw intake queue", async () => {
    const rows = await as(P.jeweler, (tx) => tx`select * from public.intake_submissions`);
    assert.equal(rows.length, 0);
  });
});

describe("prices are never recalculated", () => {
  test("parsing and formatting are exact", () => {
    assert.equal(parsePriceInput("145"), "145.00");
    assert.equal(parsePriceInput("$1,250.5"), "1250.50");
    assert.equal(parsePriceInput("145.999"), null);
    assert.equal(parsePriceInput("abc"), null);
    assert.equal(formatPrice("1250.50"), "$1,250.50");
    assert.equal(formatPrice("0.10"), "$0.10");
  });
});
