# Martin Jewelry Ops

A private, mobile-friendly service desk for Martin Jewelry staff: leads and follow-ups, customer history,
work orders (repairs, appraisals, cleanings, custom design), intake photos and appraisal PDFs, jeweler
quotes, and appointments. It is meant to take over service work from Lightspeed, while Shopify keeps
sales, payments, custom orders and Buyers Club checkout.

**This is a prototype loaded with fictional data.** It does not connect to Shopify, Gmail, Clientbook,
Google Calendar or any production account, and it never sends messages.

| | |
|---|---|
| Stack | Next.js 15 (App Router) + TypeScript, Tailwind, Supabase (Postgres, Auth, private Storage) |
| Hosting | Vercel Pro, e.g. `ops.martinjewelry.net` |
| Roles | `admin`, `customer_relations`, `jeweler` |
| Brand | navy `#10243A` (navigation, headings, primary buttons) · baby blue `#DCEAF5` (highlights, selected) · off-white `#FAF8F4` (background) |

| Desktop dashboard | Mobile work order |
|---|---|
| <img src="docs/screenshots/dashboard-desktop.png" width="560"> | <img src="docs/screenshots/work-order-mobile.png" width="220"> |

## What's in it

- **Dashboard** ("Today at the store"): new leads, follow-ups due, estimates needed, ready for pickup,
  website submissions waiting for review, recent job updates, Tue–Sat appointment strip, quick links to
  Clientbook, Gmail and Shopify, a New work order button, and search by name, phone, email or job number.
- **Customers**: one customer → many leads, appointments, quotes, jobs and files, with a full history.
- **Work orders**: unique `MJ-####` number, item description, intake condition, assigned staff, target
  date, notes, Shopify order reference, linked Gmail vendor threads, and an activity history written by
  the database. Phone-friendly layout for the counter.
- **Photos & PDFs**: take or choose several photos at once on a phone or computer, or attach an appraisal
  PDF. Each file is uploaded once to private storage, linked to its job, and shown in the customer's
  history. Failed uploads stay on screen with **Retry**, which re-uploads to the same record.
- **Quotes**: Intake → Needs Quote → Ready to Send → Awaiting Approval → In Progress → Ready for Pickup →
  Closed. Jobs that don't need a quote (most cleanings) go Intake → In Progress. The jeweler enters the
  exact customer price, scope and turnaround; customer relations copies it for Clientbook **as-is**
  (no markup, no recalculation), marks it sent, records approval or decline, and sets a follow-up date.
  A price or scope change always creates a new version; sent versions can never be edited.
- **Leads**: PowerfulForm and Ring Facet sample submissions in an import-review queue, matched to returning
  customers. Every active lead must have an owner, a next step and a due date (enforced by the database).
- **Appointments**: logged manually (Clientbook stays the booking/texting tool in v1) and linked to a
  customer, lead or job.

## How access is enforced

Hiding buttons is only a convenience. The real rules live in Postgres:

1. Every table has **row level security**. Only *active* rows in `staff` see or change anything.
   A signed-in account that isn't on the staff list, or a deactivated one, sees nothing, even through the
   public Supabase API.
2. **Role rules**: only jewelers/admins can create quote versions (prices); only customer relations/admins
   can mark quotes sent or record decisions; only CR/admins see the raw website intake queue; only admins
   manage staff or reopen closed jobs. Work orders and quotes can't be deleted.
3. **Triggers** enforce the status flow, freeze quote price/scope/turnaround, stamp who sent/decided a
   quote from the session (not from the browser), and write the append-only activity history.
4. The app server opens every query **as the signed-in user** (`lib/db.ts` → `set local role authenticated`
   + their user id), and every page, server action and file route checks for active staff first.
5. Files live in a **private bucket**. Viewing goes through `/api/files/:id`, which checks access in the
   database and then hands out a 60-second signed link. Storage policies apply the same staff check.
6. Secrets (database URL, service role key) are server-side only. The service role key is not used by the
   deployed app at all, only by admin scripts on a trusted computer.

## Run it locally (no accounts needed)

Requirements: Node 20+, PostgreSQL 15+ (`psql` on your PATH).

```bash
npm install
cp .env.example .env.local          # then set AUTH_MODE=local and the local DATABASE_URL (bottom of the file)
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/mj_ops
npm run db:local-setup              # creates the database, applies migrations, loads fictional data
npm run dev                         # http://localhost:3000
```

Local mode replaces Supabase Auth with a picker of fictional staff (Pat = admin, Alex = customer relations,
Sam and Dana = jewelers, plus a *not staff* account to see access being refused) and stores uploads in
`.local-storage/`. Local mode is ignored on Vercel.

Try the flow: sign in as Alex → **New work order** → add a customer → Repair → add two photos →
sign in as Sam → enter the quote → back as Alex → **Copy quote for Clientbook** → **Mark quote sent** →
**Approved** → **Mark ready for pickup** → **Customer picked up**. Add `?simulateUploadFailure=1` to a work
order URL to try a failed upload and Retry.

### Tests

```bash
npm test                 # 19 database/workflow tests (needs db:local-setup first; writes test data)
npm run test:e2e         # browser walk-through against a running local app (needs Playwright)
```

Covered: the full repair flow, a revised quote, a no-quote cleaning, an appraisal with a PDF, a failed
upload and retry, a Ring Facet submission (including duplicate and same-thread cases), and that
non-staff, deactivated and signed-out users can't open customer records or files.

## Deploy (Supabase + Vercel Pro)

1. **Supabase**: create a project (US region near Omaha, e.g. `us-east-2`). Under Authentication →
   Providers → Email, turn **off** "Allow new users to sign up". Set the Site URL to
   `https://ops.martinjewelry.net`.
2. **Migrations**: `npx supabase link --project-ref <ref>` then `npx supabase db push`
   (or run each file in `supabase/migrations/` in order in the SQL editor). Never run
   `supabase/local/00_supabase_shim.sql` on Supabase.
3. **Staff**: for each person, `npm run staff:add -- "Full Name" name@martinjewelry.net jeweler`
   (needs `SUPABASE_SERVICE_ROLE_KEY` + `DATABASE_URL` in `.env` on your computer). They get an invite
   email to set a password. To remove someone, set `active = false` on their staff row.
   *Optional, test project only:* `ALLOW_DEMO_SEED=1 DEMO_STAFF_PASSWORD=… npm run db:seed` loads the
   fictional demo data and demo logins.
4. **Vercel**: import the GitHub repo, framework Next.js. Add `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL` (transaction pooler, port 6543), `STORAGE_BUCKET`, and
   the `LINK_*` values. Do **not** add the service role key or `AUTH_MODE`.
5. **Domain**: in Vercel → Domains add `ops.martinjewelry.net`, then add the CNAME record it shows at your
   DNS provider. The store website on Shopify is unaffected.
6. Sign in, open a work order on a phone, upload a test photo, and confirm a non-staff test account sees
   "No staff access".

## Backups

See [docs/BACKUP-AND-RESTORE.md](docs/BACKUP-AND-RESTORE.md). Short version: Supabase Pro daily backups
plus a nightly `npm run backup` that saves the records **and** every uploaded file with checksums, copied
off-site, and a monthly restore drill.

## Lightspeed transition

See [docs/LIGHTSPEED-TRANSITION.md](docs/LIGHTSPEED-TRANSITION.md). Lightspeed keeps running until the
pilot works, open jobs are reconciled, and staff can still look up historical jobs and attachments.

## Later (not in v1)

- Live website intake: a webhook or Gmail import that calls `enqueueSubmission()`, deduplicating by
  PowerfulForm/Ring Facet submission ID or email Message-ID (never Gmail thread ID).
- Booking page that checks Google Calendar availability and creates/moves/cancels events
  (`appointments.google_event_id` is reserved for this).
- No in-app texting in v1: no Twilio/Telnyx, and the store number stays where it is.

## Project layout

```
app/                 pages (App Router), server actions (app/actions.ts), file routes (app/api)
components/          UI pieces (uploader, week strip, forms)
lib/                 db access as the signed-in user, auth, storage, formatting
lib/services/        data functions used by the app, the seed and the tests
supabase/migrations/ schema, rules, row level security, storage policies
scripts/             seed, local DB setup, backup/restore, add staff
tests/               workflow + access tests, browser walk-through
```
