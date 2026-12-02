-- Martin Jewelry Ops: business rules enforced in the database
--   * who is staff, and with which role
--   * work order status flow
--   * quote versions are immutable; "who did what and when" is stamped server-side
--   * append-only activity history written by triggers

-- ---------------------------------------------------------------------------
-- Identity helpers
-- ---------------------------------------------------------------------------
create or replace function app.current_staff_role()
returns public.staff_role
language sql stable security definer set search_path = ''
as $$
  select s.role from public.staff s where s.id = auth.uid() and s.active
$$;

create or replace function app.is_staff()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.staff s where s.id = auth.uid() and s.active)
$$;

create or replace function app.has_role(variadic roles public.staff_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(app.current_staff_role() = any (roles), false)
$$;

create or replace function app.staff_label(p_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select s.short_name from public.staff s where s.id = p_id), 'System')
$$;

create or replace function app.status_label(s public.work_order_status)
returns text language sql immutable set search_path = ''
as $$
  select case s
    when 'intake' then 'Intake'
    when 'needs_quote' then 'Needs quote'
    when 'ready_to_send' then 'Ready to send'
    when 'awaiting_approval' then 'Awaiting approval'
    when 'in_progress' then 'In progress'
    when 'ready_for_pickup' then 'Ready for pickup'
    when 'closed' then 'Closed'
  end
$$;

create or replace function app.log(
  p_action text, p_summary text,
  p_customer uuid default null, p_work_order uuid default null, p_lead uuid default null,
  p_details jsonb default '{}'::jsonb
) returns void
language sql security definer set search_path = ''
as $$
  insert into public.activity_log (actor_id, customer_id, work_order_id, lead_id, action, summary, details)
  values (
    (select s.id from public.staff s where s.id = auth.uid()),
    p_customer, p_work_order, p_lead, p_action, p_summary, p_details
  )
$$;

-- ---------------------------------------------------------------------------
-- Generic: stamp created_by / updated_at from the session, never from the client
-- ---------------------------------------------------------------------------
create or replace function app.stamp_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  if tg_table_name in ('customers', 'work_orders', 'leads') then
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger customers_stamp before insert or update on public.customers
  for each row execute function app.stamp_row();
create trigger work_orders_stamp before insert or update on public.work_orders
  for each row execute function app.stamp_row();
create trigger leads_stamp before insert or update on public.leads
  for each row execute function app.stamp_row();
create trigger appointments_stamp before insert or update on public.appointments
  for each row execute function app.stamp_row();

-- ---------------------------------------------------------------------------
-- Work order status flow
--   Intake -> Needs Quote -> Ready to Send -> Awaiting Approval -> In Progress
--          -> Ready for Pickup -> Closed
--   Jobs that don't need a quote (e.g. some cleanings) go Intake -> In Progress.
-- ---------------------------------------------------------------------------
create or replace function app.work_order_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  latest public.quote_versions;
  allowed boolean;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'intake' then
      raise exception 'New work orders start at Intake' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  -- Number and customer never change after creation.
  if new.number <> old.number then
    raise exception 'Work order numbers cannot be changed' using errcode = 'check_violation';
  end if;
  if new.customer_id <> old.customer_id and not app.has_role('admin') then
    raise exception 'Only an admin can move a work order to another customer' using errcode = 'insufficient_privilege';
  end if;

  if new.status = old.status then
    return new;
  end if;

  allowed := case old.status
    when 'intake' then new.status in ('needs_quote', 'in_progress', 'closed')
    when 'needs_quote' then new.status in ('ready_to_send', 'closed')
    when 'ready_to_send' then new.status in ('awaiting_approval', 'needs_quote', 'closed')
    when 'awaiting_approval' then new.status in ('in_progress', 'ready_to_send', 'needs_quote', 'closed')
    when 'in_progress' then new.status in ('ready_for_pickup', 'ready_to_send', 'closed')
    when 'ready_for_pickup' then new.status in ('closed', 'in_progress')
    when 'closed' then app.has_role('admin') and new.status = 'in_progress'
  end;
  if not allowed then
    raise exception 'A work order cannot move from % to %', app.status_label(old.status), app.status_label(new.status)
      using errcode = 'check_violation';
  end if;

  if new.status = 'needs_quote' then
    new.requires_quote := true;
  end if;

  select * into latest from public.quote_versions q
    where q.work_order_id = new.id order by q.version desc limit 1;

  if new.status = 'ready_to_send' and (latest.id is null or latest.status <> 'ready_to_send') then
    raise exception 'A jeweler must enter a quote before it is ready to send' using errcode = 'check_violation';
  end if;
  if new.status = 'awaiting_approval' and (latest.id is null or latest.status <> 'sent') then
    raise exception 'Mark the quote as sent before awaiting approval' using errcode = 'check_violation';
  end if;
  if new.status = 'in_progress' and new.requires_quote and old.status <> 'ready_for_pickup' and old.status <> 'closed'
     and (latest.id is null or latest.status <> 'approved') then
    raise exception 'This job needs an approved quote before work starts' using errcode = 'check_violation';
  end if;
  if new.status = 'closed' and old.status = 'ready_for_pickup' and new.picked_up_at is null then
    new.picked_up_at := now();
  end if;
  if new.status = 'closed' and new.closed_reason is null then
    new.closed_reason := case when old.status = 'ready_for_pickup' then 'picked_up' else 'canceled' end;
  end if;
  return new;
end $$;

create trigger work_orders_guard before insert or update on public.work_orders
  for each row execute function app.work_order_guard();

create or replace function app.work_order_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform app.log('work_order.opened', 'Work order opened', new.customer_id, new.id, new.lead_id,
      jsonb_build_object('number', new.number, 'job_type', new.job_type));
    return new;
  end if;
  if new.status <> old.status then
    perform app.log('work_order.status',
      case
        when new.status = 'closed' and new.closed_reason = 'picked_up' then 'Picked up by customer, job closed'
        else 'Status: ' || app.status_label(old.status) || ' → ' || app.status_label(new.status)
      end,
      new.customer_id, new.id, null,
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    perform app.log('work_order.assigned', 'Assigned to ' || app.staff_label(new.assigned_to),
      new.customer_id, new.id, null, jsonb_build_object('from', old.assigned_to, 'to', new.assigned_to));
  end if;
  if new.target_date is distinct from old.target_date then
    perform app.log('work_order.target_date', 'Target date set to ' || coalesce(to_char(new.target_date, 'Mon FMDD'), 'none'),
      new.customer_id, new.id, null, jsonb_build_object('from', old.target_date, 'to', new.target_date));
  end if;
  if new.notes is distinct from old.notes then
    perform app.log('work_order.notes', 'Notes updated', new.customer_id, new.id, null,
      jsonb_build_object('notes', new.notes));
  end if;
  if new.shopify_order_ref is distinct from old.shopify_order_ref then
    perform app.log('work_order.shopify', 'Shopify order linked: ' || coalesce(new.shopify_order_ref, 'removed'),
      new.customer_id, new.id, null, '{}'::jsonb);
  end if;
  if (new.item_description, new.intake_condition, new.title)
     is distinct from (old.item_description, old.intake_condition, old.title) then
    perform app.log('work_order.details', 'Item details edited', new.customer_id, new.id, null,
      jsonb_build_object('before', jsonb_build_object('title', old.title, 'item', old.item_description, 'condition', old.intake_condition)));
  end if;
  return new;
end $$;

create trigger work_orders_history after insert or update on public.work_orders
  for each row execute function app.work_order_history();

-- ---------------------------------------------------------------------------
-- Quotes
-- ---------------------------------------------------------------------------
create or replace function app.quote_before_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  wo public.work_orders;
begin
  -- Lock the work order so two jewelers can't both create "version 2".
  select * into wo from public.work_orders where id = new.work_order_id for update;
  if wo.id is null then
    raise exception 'Work order not found';
  end if;
  if wo.status = 'closed' then
    raise exception 'This work order is closed' using errcode = 'check_violation';
  end if;
  new.version := coalesce((select max(version) from public.quote_versions where work_order_id = new.work_order_id), 0) + 1;
  new.status := 'ready_to_send';
  new.created_by := auth.uid();
  new.created_at := now();
  new.sent_by := null; new.sent_at := null; new.sent_via := null;
  new.decided_by := null; new.decided_at := null;
  return new;
end $$;

create or replace function app.quote_after_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  wo public.work_orders;
begin
  -- Older open versions are superseded (kept, never overwritten).
  update public.quote_versions
     set status = 'superseded'
   where work_order_id = new.work_order_id and id <> new.id
     and status in ('ready_to_send', 'sent', 'approved');

  select * into wo from public.work_orders where id = new.work_order_id;
  if wo.status in ('intake', 'needs_quote', 'awaiting_approval', 'in_progress') then
    if wo.status = 'intake' then
      update public.work_orders set status = 'needs_quote' where id = wo.id;
    end if;
    update public.work_orders set status = 'ready_to_send', requires_quote = true where id = wo.id;
  end if;

  perform app.log('quote.created',
    case when new.version = 1 then 'Quote submitted' else 'Revised quote submitted (v' || new.version || ')' end
      || ' · $' || to_char(new.price, 'FM999,999,990.00'),
    wo.customer_id, wo.id, null,
    jsonb_build_object('quote_id', new.id, 'version', new.version, 'price', new.price,
                       'scope', new.scope, 'turnaround', new.turnaround));
  return new;
end $$;

create or replace function app.quote_before_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- The sent quote is a record. Price, scope and turnaround never change.
  if (new.work_order_id, new.version, new.price, new.scope, new.turnaround, new.created_by, new.created_at)
     is distinct from
     (old.work_order_id, old.version, old.price, old.scope, old.turnaround, old.created_by, old.created_at) then
    raise exception 'Quotes cannot be edited. Create a new version to change price, scope or turnaround.'
      using errcode = 'check_violation';
  end if;

  if new.status <> old.status then
    if not (
      (old.status = 'ready_to_send' and new.status in ('sent', 'superseded')) or
      (old.status = 'sent' and new.status in ('approved', 'declined', 'superseded')) or
      (old.status = 'approved' and new.status = 'superseded')
    ) then
      raise exception 'Quote cannot move from % to %', old.status, new.status using errcode = 'check_violation';
    end if;
    if new.status = 'sent' then
      new.sent_by := auth.uid();
      new.sent_at := now();
      new.sent_via := coalesce(new.sent_via, 'clientbook');
    elsif new.status in ('approved', 'declined') then
      new.decided_by := auth.uid();
      new.decided_at := now();
    end if;
  else
    -- sent/decided stamps are set only by the transitions above
    new.sent_by := old.sent_by; new.sent_at := old.sent_at;
    new.decided_by := old.decided_by; new.decided_at := old.decided_at;
  end if;
  return new;
end $$;

create or replace function app.quote_after_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  wo public.work_orders;
  price_text text := '$' || to_char(new.price, 'FM999,999,990.00');
begin
  select * into wo from public.work_orders where id = new.work_order_id;
  if new.status <> old.status then
    if new.status = 'sent' then
      perform app.log('quote.sent', 'Quote v' || new.version || ' sent to customer · ' || price_text,
        wo.customer_id, wo.id, null, jsonb_build_object('quote_id', new.id, 'via', new.sent_via));
      if wo.status = 'ready_to_send' then
        update public.work_orders set status = 'awaiting_approval' where id = wo.id;
      end if;
    elsif new.status = 'approved' then
      perform app.log('quote.approved', 'Customer approved quote v' || new.version || ' · ' || price_text,
        wo.customer_id, wo.id, null, jsonb_build_object('quote_id', new.id, 'note', new.decision_note));
      if wo.status = 'awaiting_approval' then
        update public.work_orders set status = 'in_progress' where id = wo.id;
      end if;
    elsif new.status = 'declined' then
      perform app.log('quote.declined', 'Customer declined quote v' || new.version,
        wo.customer_id, wo.id, null, jsonb_build_object('quote_id', new.id, 'note', new.decision_note));
    end if;
  end if;
  if new.follow_up_date is distinct from old.follow_up_date then
    perform app.log('quote.follow_up', 'Quote follow-up set for ' || coalesce(to_char(new.follow_up_date, 'Mon FMDD'), 'none'),
      wo.customer_id, wo.id, null, jsonb_build_object('quote_id', new.id));
  end if;
  return new;
end $$;

create trigger quote_versions_before_insert before insert on public.quote_versions
  for each row execute function app.quote_before_insert();
create trigger quote_versions_after_insert after insert on public.quote_versions
  for each row execute function app.quote_after_insert();
create trigger quote_versions_before_update before update on public.quote_versions
  for each row execute function app.quote_before_update();
create trigger quote_versions_after_update after update on public.quote_versions
  for each row execute function app.quote_after_update();

-- ---------------------------------------------------------------------------
-- Attachments: the storage path and owner are fixed; status changes are logged
-- ---------------------------------------------------------------------------
create or replace function app.attachment_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.uploaded_by := auth.uid();
    new.upload_status := 'pending';
    new.uploaded_at := null;
    if new.work_order_id is not null and not exists (
      select 1 from public.work_orders w where w.id = new.work_order_id and w.customer_id = new.customer_id
    ) then
      raise exception 'Attachment customer must match the work order customer' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.customer_id, new.work_order_id, new.storage_path, new.kind, new.mime_type, new.uploaded_by, new.created_at)
     is distinct from
     (old.customer_id, old.work_order_id, old.storage_path, old.kind, old.mime_type, old.uploaded_by, old.created_at) then
    raise exception 'Attachment links cannot be changed' using errcode = 'check_violation';
  end if;
  if old.upload_status = 'uploaded' and new.upload_status <> 'uploaded' then
    raise exception 'An uploaded file cannot be marked as failed' using errcode = 'check_violation';
  end if;
  if new.upload_status = 'uploaded' and old.upload_status <> 'uploaded' then
    new.uploaded_at := now();
  end if;
  return new;
end $$;

create or replace function app.attachment_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.upload_status = 'uploaded' and old.upload_status <> 'uploaded' then
    perform app.log('attachment.uploaded',
      case new.kind when 'photo' then 'Photo added' when 'appraisal_pdf' then 'Appraisal PDF uploaded' else 'Document uploaded' end
        || ': ' || new.file_name,
      new.customer_id, new.work_order_id, null, jsonb_build_object('attachment_id', new.id));
  end if;
  return new;
end $$;

create trigger attachments_guard before insert or update on public.attachments
  for each row execute function app.attachment_guard();
create trigger attachments_history after update on public.attachments
  for each row execute function app.attachment_history();

-- ---------------------------------------------------------------------------
-- Leads, intake, appointments, customers: history
-- ---------------------------------------------------------------------------
create or replace function app.lead_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform app.log('lead.created', 'Lead created: ' || new.interest || ' (' || new.source || ')',
      new.customer_id, null, new.id, jsonb_build_object('owner', new.owner_id));
    return new;
  end if;
  if new.status <> old.status then
    perform app.log('lead.status', 'Lead status: ' || old.status || ' → ' || new.status, new.customer_id, null, new.id, '{}'::jsonb);
  end if;
  if new.owner_id is distinct from old.owner_id then
    perform app.log('lead.owner', 'Lead owner: ' || app.staff_label(new.owner_id), new.customer_id, null, new.id, '{}'::jsonb);
  end if;
  if (new.next_step, new.due_date) is distinct from (old.next_step, old.due_date) then
    perform app.log('lead.next_step', 'Next step: ' || coalesce(new.next_step, '—') || ' by ' || coalesce(to_char(new.due_date, 'Mon FMDD'), '—'),
      new.customer_id, null, new.id, '{}'::jsonb);
  end if;
  return new;
end $$;

create trigger leads_history after insert or update on public.leads
  for each row execute function app.lead_history();

create or replace function app.appointment_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  label text := replace(new.kind::text, '_', ' ');
  at_text text := to_char(new.starts_at at time zone 'America/Chicago', 'Dy Mon FMDD, FMHH12:MI AM');
begin
  if tg_op = 'INSERT' then
    perform app.log('appointment.created', 'Appointment logged: ' || label || ' · ' || at_text,
      new.customer_id, new.work_order_id, new.lead_id, jsonb_build_object('appointment_id', new.id, 'via', new.booked_via));
  elsif new.canceled_at is not null and old.canceled_at is null then
    perform app.log('appointment.canceled', 'Appointment canceled: ' || label || ' · ' || at_text,
      new.customer_id, new.work_order_id, new.lead_id, jsonb_build_object('appointment_id', new.id));
  elsif new.starts_at <> old.starts_at then
    perform app.log('appointment.moved', 'Appointment moved to ' || at_text,
      new.customer_id, new.work_order_id, new.lead_id, jsonb_build_object('appointment_id', new.id));
  end if;
  return new;
end $$;

create trigger appointments_history after insert or update on public.appointments
  for each row execute function app.appointment_history();

create or replace function app.customer_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform app.log('customer.created', 'Customer record created', new.id, null, null, '{}'::jsonb);
  return new;
end $$;

create trigger customers_history after insert on public.customers
  for each row execute function app.customer_history();

create or replace function app.intake_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (new.source, new.external_submission_id, new.email_message_id, new.gmail_thread_id, new.payload, new.submitted_at)
     is distinct from
     (old.source, old.external_submission_id, old.email_message_id, old.gmail_thread_id, old.payload, old.submitted_at) then
    raise exception 'Raw submissions are read-only' using errcode = 'check_violation';
  end if;
  if new.review_status <> old.review_status then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end $$;

create trigger intake_guard before update on public.intake_submissions
  for each row execute function app.intake_guard();
