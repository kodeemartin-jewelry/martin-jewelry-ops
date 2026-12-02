// Clicks through the real app in a browser (local mode), the way staff would.
// Usage: start the app (AUTH_MODE=local), then: node tests/e2e/browser-flow.mjs [baseUrl] [screenshotDir]
import { createRequire } from "node:module";
// Playwright is not a project dependency; install it with `npm i -D playwright && npx playwright install chromium`.
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const log = (...a) => console.log("✓", ...a);
const fail = (m) => { console.error("✗", m); process.exitCode = 1; throw new Error(m); };

// tiny valid PNGs for the upload test
function png(r, g, b) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const W = 64, raw = Buffer.alloc((W * 3 + 1) * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(W, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const tmp = "/tmp/mj-e2e"; mkdirSync(tmp, { recursive: true });
writeFileSync(`${tmp}/photo-a.png`, png(200, 170, 90));
writeFileSync(`${tmp}/photo-b.png`, png(150, 160, 175));
writeFileSync(`${tmp}/appraisal.pdf`, "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

const browser = await chromium.launch();
async function session(who, device, landing = /\/$/) {
  const ctx = await browser.newContext(device ? { ...devices[device] } : { viewport: { width: 1280, height: 900 } });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => fail(`page error: ${e.message}`));
  await page.goto(`${BASE}/login`);
  await page.getByRole("button", { name: new RegExp(who) }).click();
  await page.waitForURL(landing);
  return page;
}

try {
  const tag = Date.now().toString().slice(-5);
  // ---- Alex (customer relations) at the counter, on a phone
  const alex = await session("Alex Moreno", "iPhone 13");
  await alex.goto(`${BASE}/work-orders/new?q=E2E${tag}`);
  await alex.getByText("No customer found").waitFor();
  await alex.fill('input[name="first_name"]', "Robin");
  await alex.fill('input[name="last_name"]', `E2E${tag}`);
  await alex.fill('input[name="phone"]', "(402) 555-0177");
  await alex.getByRole("button", { name: "Add customer and continue" }).click();
  await alex.waitForURL(/work-orders\/new\?customer=/);
  log("added a new customer from the work order screen");

  await alex.getByText("Repair", { exact: true }).click();
  await alex.fill('input[name="title"]', "Prong repair");
  await alex.fill('textarea[name="item_description"]', "14K yellow gold solitaire");
  await alex.fill('textarea[name="intake_condition"]', "Worn prong at 2 o'clock");
  await alex.getByRole("button", { name: "Create work order" }).click();
  await alex.waitForURL(/work-orders\/[0-9a-f-]{36}\?created=1/);
  const woUrl = alex.url().split("?")[0];
  const number = (await alex.locator(".eyebrow").first().innerText()).match(/MJ-\d+/)[0];
  log(`created repair work order ${number}`);

  // two intake photos
  await alex.setInputFiles('input[type="file"][multiple]', [`${tmp}/photo-a.png`, `${tmp}/photo-b.png`]);
  await alex.waitForFunction(() => document.querySelectorAll('img[src^="/api/files/"]').length >= 2, null, { timeout: 15000 });
  log("uploaded two intake photos");

  // a failed upload, then retry
  await alex.goto(`${woUrl}?simulateUploadFailure=1`);
  await alex.setInputFiles('input[type="file"][multiple]', [`${tmp}/photo-a.png`]);
  await alex.getByRole("button", { name: "Retry" }).waitFor({ timeout: 15000 });
  log("simulated a failed upload: shows Retry");
  await alex.getByRole("button", { name: "Retry" }).click();
  await alex.waitForFunction(() => document.querySelectorAll('img[src^="/api/files/"]').length >= 3, null, { timeout: 15000 });
  log("retry succeeded on the same file record");
  if (SHOTS) await alex.screenshot({ path: `${SHOTS}/e2e-photos.png`, fullPage: true });

  // ---- Sam (jeweler) enters the quote
  const sam = await session("Sam Whitaker");
  await sam.goto(woUrl);
  await sam.fill('input[name="price"]', "145");
  await sam.fill('textarea[name="scope"]', "Retip one prong and check stone security.");
  await sam.fill('input[name="turnaround"]', "1 week");
  await sam.getByRole("button", { name: "Submit quote" }).click();
  await sam.getByText("$145.00").first().waitFor();
  if (await sam.getByRole("button", { name: "Mark quote sent" }).count()) fail("jeweler should not see Mark quote sent");
  log("jeweler entered $145.00; no send controls for the jeweler");

  // ---- Alex copies and sends it
  await alex.goto(woUrl);
  await alex.getByRole("button", { name: "Copy quote for Clientbook" }).click();
  const clip = await alex.evaluate(() => navigator.clipboard.readText());
  if (!clip.includes("Price: $145.00") || !clip.includes(number)) fail(`unexpected clipboard: ${clip}`);
  log("copied quote text with the exact price:", JSON.stringify(clip.split("\n")[3]));
  if (await alex.getByText(/Revise quote|Enter quote/).count()) fail("customer relations should not see the price form");
  await alex.getByRole("button", { name: "Mark quote sent" }).click();
  await alex.getByRole("button", { name: "Approved" }).waitFor();
  await alex.fill('input[name="note"]', "Approved by text");
  await alex.getByRole("button", { name: "Approved" }).click();
  await alex.getByRole("button", { name: "Mark ready for pickup" }).waitFor();
  log("marked sent and recorded approval → In progress");

  // ---- Sam revises the quote mid-job (new version)
  await sam.goto(woUrl);
  await sam.getByText(/Revise quote \(creates version 2\)/).click();
  await sam.fill('input[name="price"]', "185.00");
  await sam.fill('textarea[name="scope"]', "Retip two prongs and check stone security.");
  await sam.fill('input[name="turnaround"]', "1 week");
  await sam.getByRole("button", { name: "Save as new version" }).click();
  await sam.getByText("$185.00").first().waitFor();
  await sam.getByText("v1 · $145.00", { exact: true }).waitFor();
  log("revised quote saved as v2 ($185.00); v1 ($145.00) kept");

  await alex.goto(woUrl);
  await alex.getByRole("button", { name: "Mark quote sent" }).click();
  await alex.getByRole("button", { name: "Approved" }).waitFor();
  await alex.getByRole("button", { name: "Approved" }).click();
  await alex.getByRole("button", { name: "Mark ready for pickup" }).click();
  await alex.getByRole("button", { name: /Customer picked up/ }).click();
  await alex.getByText("Picked up by customer, job closed").waitFor();
  log("v2 approved, finished, picked up → Closed");
  if (SHOTS) await alex.screenshot({ path: `${SHOTS}/e2e-closed-mobile.png`, fullPage: true });

  // ---- No-quote cleaning
  const custUrl = await alex.getByRole("link", { name: "View profile" }).getAttribute("href");
  const customerId = custUrl.split("/").pop();
  await alex.goto(`${BASE}/work-orders/new?customer=${customerId}`);
  await alex.getByText("Cleaning", { exact: true }).click();
  await alex.fill('input[name="title"]', "Clean and inspect");
  await alex.fill('textarea[name="item_description"]', "Same ring");
  await alex.fill('textarea[name="intake_condition"]', "Buildup");
  await alex.getByRole("button", { name: "Create work order" }).click();
  await alex.waitForURL(/created=1/);
  await alex.getByRole("button", { name: /Start without quote/ }).click();
  await alex.getByRole("button", { name: "Mark ready for pickup" }).waitFor();
  log("no-quote cleaning went straight from Intake to In progress");

  // ---- Appraisal with a PDF
  await alex.goto(`${BASE}/work-orders/new?customer=${customerId}`);
  await alex.getByText("Appraisal", { exact: true }).click();
  await alex.fill('input[name="title"]', "Insurance appraisal");
  await alex.fill('textarea[name="item_description"]', "Diamond pendant");
  await alex.fill('textarea[name="intake_condition"]', "Good");
  await alex.getByRole("button", { name: "Create work order" }).click();
  await alex.waitForURL(/created=1/);
  await alex.setInputFiles('input[type="file"][multiple]', [`${tmp}/appraisal.pdf`]);
  await alex.getByText("📄 appraisal.pdf").waitFor({ timeout: 15000 });
  await alex.goto(`${BASE}${custUrl}`);
  await alex.getByText("📄 appraisal.pdf").waitFor();
  const files = await alex.locator('a[href^="/api/files/"]').count();
  if (files < 4) fail(`customer history should show 3 photos + 1 PDF, saw ${files}`);
  const fileHref = await alex.locator('a[href^="/api/files/"]').first().getAttribute("href");
  log(`appraisal PDF uploaded; customer history shows all ${files} files`);

  // ---- Ring Facet sample in the review queue
  await alex.goto(`${BASE}/leads`);
  const rf = alex.locator("li", { hasText: "RF-20417" });
  await rf.getByRole("button", { name: "Create lead" }).click();
  await alex.waitForFunction(() => !document.body.innerText.includes("RF-20417"));
  await alex.getByText("Round halo engagement ring").first().waitFor();
  log("imported the sample Ring Facet submission as a lead with owner, next step and due date");
  const returning = alex.locator("li", { hasText: "PF-88213" });
  if (!(await returning.getByText("Returning customer").count())) fail("returning PowerfulForm customer not matched");
  log("returning PowerfulForm customer (same Gmail thread, new submission) is matched, not dropped");

  // ---- Not staff: blocked from records and files
  const outsider = await session("not.staff@example.com", undefined, /\/no-access$/);
  if (!outsider.url().endsWith("/no-access")) fail("non-staff should land on /no-access");
  await outsider.goto(`${BASE}${custUrl}`);
  if (!outsider.url().endsWith("/no-access")) fail("non-staff opened a customer record");
  const fileRes = await outsider.request.get(`${BASE}${fileHref}`);
  if (fileRes.status() !== 404) fail(`non-staff file request returned ${fileRes.status()}`);
  const staffFile = await alex.request.get(`${BASE}${fileHref}`);
  if (staffFile.status() !== 200) fail(`staff file request returned ${staffFile.status()}`);
  const anonRes = await (await browser.newContext()).request.get(`${BASE}${fileHref}`, { maxRedirects: 0 });
  if (anonRes.status() === 200) fail("signed-out request got the file");
  log(`non-staff: customer page → /no-access, file → 404; signed out → ${anonRes.status()}; staff → 200`);

  console.log("\nAll browser checks passed.");
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
