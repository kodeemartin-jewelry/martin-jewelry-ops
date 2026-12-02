-- Martin Jewelry Ops: access control
-- Every table has row level security. Only active staff see anything.
-- Anonymous users and signed-in users who are not on the staff list get nothing,
-- even if they call the Supabase API directly with the public anon key.
--
-- Role summary
--   admin               everything, including staff management and reopening closed jobs
--   customer_relations  customers, leads, intake queue, appointments, work orders;
--                       sends quotes and records approval/decline (cannot set prices)
--   jeweler             customers (read/add), work orders, photos; enters quote price/scope/turnaround

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
revoke all on schema app from public, anon;
grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

grant select, insert, update on
  public.staff, public.customers, public.work_orders, public.quote_versions, public.leads,
  public.intake_submissions, public.appointments, public.attachments, public.email_links
  to authenticated;
grant delete on public.staff, public.customers, public.leads, public.appointments, public.email_links to authenticated;
grant select on public.activity_log to authenticated;
grant usage on sequence public.work_order_number_seq to authenticated;

alter table public.staff enable row level security;
alter table public.customers enable row level security;
alter table public.work_orders enable row level security;
alter table public.quote_versions enable row level security;
alter table public.leads enable row level security;
alter table public.intake_submissions enable row level security;
alter table public.appointments enable row level security;
alter table public.attachments enable row level security;
alter table public.email_links enable row level security;
alter table public.activity_log enable row level security;

-- staff ----------------------------------------------------------------------
create policy staff_read on public.staff for select to authenticated
  using (app.is_staff());
create policy staff_admin_write on public.staff for all to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));

-- customers ------------------------------------------------------------------
create policy customers_read on public.customers for select to authenticated
  using (app.is_staff());
create policy customers_insert on public.customers for insert to authenticated
  with check (app.is_staff());
create policy customers_update on public.customers for update to authenticated
  using (app.is_staff()) with check (app.is_staff());
create policy customers_delete on public.customers for delete to authenticated
  using (app.has_role('admin'));

-- work orders ----------------------------------------------------------------
create policy work_orders_read on public.work_orders for select to authenticated
  using (app.is_staff());
create policy work_orders_insert on public.work_orders for insert to authenticated
  with check (app.is_staff());
create policy work_orders_update on public.work_orders for update to authenticated
  using (app.is_staff()) with check (app.is_staff());
-- no delete policy: work orders are closed, never deleted

-- quotes ---------------------------------------------------------------------
create policy quotes_read on public.quote_versions for select to authenticated
  using (app.is_staff());
-- Only the jeweler (or admin) writes the customer-facing price.
create policy quotes_insert on public.quote_versions for insert to authenticated
  with check (app.has_role('jeweler', 'admin'));
-- Customer relations (or admin) marks sent / approved / declined and sets follow-ups.
create policy quotes_update on public.quote_versions for update to authenticated
  using (app.has_role('customer_relations', 'admin')) with check (app.has_role('customer_relations', 'admin'));
-- no delete policy: quotes are a permanent record

-- leads ----------------------------------------------------------------------
create policy leads_read on public.leads for select to authenticated
  using (app.is_staff());
create policy leads_insert on public.leads for insert to authenticated
  with check (app.is_staff());
create policy leads_update on public.leads for update to authenticated
  using (app.is_staff()) with check (app.is_staff());
create policy leads_delete on public.leads for delete to authenticated
  using (app.has_role('admin'));

-- intake queue ---------------------------------------------------------------
create policy intake_read on public.intake_submissions for select to authenticated
  using (app.has_role('customer_relations', 'admin'));
create policy intake_review on public.intake_submissions for update to authenticated
  using (app.has_role('customer_relations', 'admin')) with check (app.has_role('customer_relations', 'admin'));
-- Inserts come from the import job (service role) or an admin loading samples.
create policy intake_insert on public.intake_submissions for insert to authenticated
  with check (app.has_role('admin'));

-- appointments ---------------------------------------------------------------
create policy appointments_read on public.appointments for select to authenticated
  using (app.is_staff());
create policy appointments_insert on public.appointments for insert to authenticated
  with check (app.is_staff());
create policy appointments_update on public.appointments for update to authenticated
  using (app.is_staff()) with check (app.is_staff());
create policy appointments_delete on public.appointments for delete to authenticated
  using (app.has_role('admin'));

-- attachments ----------------------------------------------------------------
create policy attachments_read on public.attachments for select to authenticated
  using (app.is_staff());
create policy attachments_insert on public.attachments for insert to authenticated
  with check (app.is_staff());
create policy attachments_update on public.attachments for update to authenticated
  using (app.is_staff()) with check (app.is_staff());

-- gmail links ----------------------------------------------------------------
create policy email_links_read on public.email_links for select to authenticated
  using (app.is_staff());
create policy email_links_insert on public.email_links for insert to authenticated
  with check (app.is_staff());
create policy email_links_delete on public.email_links for delete to authenticated
  using (app.has_role('admin') or added_by = auth.uid());

create or replace function app.email_link_stamp()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.added_by := auth.uid();
  new.created_at := now();
  return new;
end $$;
create trigger email_links_stamp before insert on public.email_links
  for each row execute function app.email_link_stamp();

-- activity -------------------------------------------------------------------
create policy activity_read on public.activity_log for select to authenticated
  using (app.is_staff());
-- no insert/update/delete policies: history is written only by triggers
