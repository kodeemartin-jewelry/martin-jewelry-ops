# Moving service work off Lightspeed

Lightspeed stays running until all three of these are true:

1. **The pilot works**: staff have run real repairs, appraisals and cleanings through Ops for at least
   two to four weeks without falling back to Lightspeed.
2. **Open jobs are reconciled**: every job open in Lightspeed is either finished there or entered in Ops
   with its Lightspeed number.
3. **History is reachable**: staff can still look up historical jobs and their attachments.

## Phases

**Phase 1: Pilot (parallel).** Set up Supabase + Vercel and invite staff. New jobs for a pilot group (for
example, all repairs taken in on Tuesday and Wednesday) go into Ops; everything else stays in Lightspeed.
Fix rough edges weekly.

**Phase 2: All new service work in Ops.** Every new repair, appraisal, cleaning and custom job starts in
Ops. Jobs already open in Lightspeed finish in Lightspeed.

**Phase 3: Reconcile open jobs.** Export open Lightspeed jobs. For any that will run past the cut-over
date, create them in Ops and fill in `lightspeed_ref` (on the work order) and `lightspeed_customer_id`
(on the customer), so they can be cross-checked. Count open jobs in both systems; the numbers should
match before moving on.

**Phase 4: Read-only history.** Keep Lightspeed accessible read-only (or keep a full export of jobs,
customers and attachments in the backup archive) so staff can look up old jobs. A later step can import
historical jobs as closed work orders, if that's worth it.

**Phase 5: Retire Lightspeed for service.** Only after phases 1–4 are done and a backup + restore drill
has passed.

## Checklist before switching off

- [ ] Open job counts match (Lightspeed vs Ops)
- [ ] Every customer with an open job exists in Ops with phone and/or email
- [ ] Lightspeed export (jobs, customers, attachments) saved to the encrypted backup location
- [ ] Staff can find an old job by customer name
- [ ] Nightly Ops backups running for at least two weeks, one restore drill passed
- [ ] Owner sign-off
