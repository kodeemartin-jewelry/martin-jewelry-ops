-- Martin Jewelry Ops: core schema
-- Runs on Supabase (auth + storage schemas already exist). For local testing
-- without Supabase, supabase/local/00_supabase_shim.sql creates stand-ins first.

create extension if not exists pgcrypto;
create extension if not exists citext;

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.staff_role as enum ('admin', 'customer_relations', 'jeweler');

create type public.job_type as enum ('repair', 'appraisal', 'cleaning', 'custom_design');

create type public.work_order_status as enum (
  'intake', 'needs_quote', 'ready_to_send', 'awaiting_approval',
  'in_progress', 'ready_for_pickup', 'closed'
);

create type public.quote_status as enum (
  'ready_to_send', 'sent', 'approved', 'declined', 'superseded'
);

create type public.lead_source as enum (
  'powerfulform', 'ring_facet', 'clientbook', 'walk_in', 'phone', 'email', 'other'
);

create type public.lead_status as enum (
  'new', 'contacted', 'quoted', 'appointment_set', 'won', 'lost'
);

create type public.intake_review_status as enum ('pending', 'imported', 'dismissed');

create type public.appointment_kind as enum (
  'ring_consult', 'custom_consult', 'appraisal', 'repair_drop_off', 'pickup', 'design_review', 'other'
);

create type public.attachment_kind as enum ('photo', 'appraisal_pdf', 'document');

create type public.upload_status as enum ('pending', 'uploaded', 'failed');

-- ---------------------------------------------------------------------------
-- Staff (one row per Supabase auth user who works at the store)
-- ---------------------------------------------------------------------------
create table public.staff (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  short_name text not null,
  email citext not null unique,
  role public.staff_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text not null default '',
  email citext,
  phone text,
  phone_digits text generated always as (regexp_replace(coalesce(phone, ''), '\D', '', 'g')) stored,
  notes text not null default '',
  clientbook_url text,
  lightspeed_customer_id text,           -- for reconciling history during the pilot
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_contact_required check (email is not null or phone is not null)
);
create index customers_name_idx on public.customers (lower(first_name), lower(last_name));
create index customers_email_idx on public.customers (email);
create index customers_phone_idx on public.customers (phone_digits);

-- ---------------------------------------------------------------------------
-- Work orders (repairs, appraisals, cleanings, custom design)
-- ---------------------------------------------------------------------------
create sequence public.work_order_number_seq start 1001;

create table public.work_orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('MJ-' || nextval('public.work_order_number_seq')::text),
  customer_id uuid not null references public.customers (id) on delete restrict,
  lead_id uuid,
  job_type public.job_type not null,
  title text not null,
  item_description text not null,
  intake_condition text not null,
  requires_quote boolean not null default true,
  status public.work_order_status not null default 'intake',
  assigned_to uuid references public.staff (id),
  target_date date,
  notes text not null default '',
  shopify_order_ref text,                -- Shopify order link or ID (sales stay in Shopify)
  lightspeed_ref text,                   -- old Lightspeed job number during the pilot
  picked_up_at timestamptz,
  closed_reason text,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index work_orders_customer_idx on public.work_orders (customer_id);
create index work_orders_status_idx on public.work_orders (status);

-- ---------------------------------------------------------------------------
-- Quote versions: immutable once written. A change = a new version.
-- ---------------------------------------------------------------------------
create table public.quote_versions (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders (id) on delete restrict,
  version integer not null,
  price numeric(10, 2) not null check (price >= 0),   -- exact customer-facing price, no markup applied
  scope text not null check (length(trim(scope)) > 0),
  turnaround text not null check (length(trim(turnaround)) > 0),
  status public.quote_status not null default 'ready_to_send',
  created_by uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  sent_by uuid references public.staff (id),
  sent_at timestamptz,
  sent_via text,
  decided_by uuid references public.staff (id),
  decided_at timestamptz,
  decision_note text,
  follow_up_date date,
  unique (work_order_id, version)
);

-- ---------------------------------------------------------------------------
-- Leads + website intake queue
-- ---------------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers (id) on delete restrict,
  source public.lead_source not null,
  interest text not null,
  details text not null default '',
  status public.lead_status not null default 'new',
  owner_id uuid references public.staff (id),
  next_step text,
  due_date date,
  intake_submission_id uuid,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Every active lead needs an owner, a next step, and a due date.
  constraint leads_active_requirements check (
    status in ('won', 'lost')
    or (owner_id is not null and next_step is not null and length(trim(next_step)) > 0 and due_date is not null)
  )
);
create index leads_customer_idx on public.leads (customer_id);
create index leads_due_idx on public.leads (due_date) where status not in ('won', 'lost');

alter table public.work_orders
  add constraint work_orders_lead_fk foreign key (lead_id) references public.leads (id) on delete set null
  deferrable initially deferred;  -- deferrable so a backup restore can load leads/work orders in any order

-- Raw submissions from PowerfulForm / Ring Facet, reviewed before becoming leads.
-- Dedup keys: the form's own submission ID, or the email Message-ID.
-- gmail_thread_id is stored for reference only and is deliberately NOT unique:
-- a returning customer can reply in an old thread with a brand-new request.
create table public.intake_submissions (
  id uuid primary key default gen_random_uuid(),
  source public.lead_source not null check (source in ('powerfulform', 'ring_facet')),
  external_submission_id text,
  email_message_id text,
  gmail_thread_id text,
  submitted_at timestamptz not null,
  contact_name text not null,
  contact_email citext,
  contact_phone text,
  interest text not null,
  message text not null default '',
  payload jsonb not null default '{}'::jsonb,
  review_status public.intake_review_status not null default 'pending',
  reviewed_by uuid references public.staff (id),
  reviewed_at timestamptz,
  lead_id uuid,
  created_at timestamptz not null default now(),
  constraint intake_has_dedup_key check (external_submission_id is not null or email_message_id is not null)
);
create unique index intake_submission_id_uniq on public.intake_submissions (source, external_submission_id)
  where external_submission_id is not null;
create unique index intake_email_message_id_uniq on public.intake_submissions (email_message_id)
  where email_message_id is not null;

alter table public.intake_submissions
  add constraint intake_lead_fk foreign key (lead_id) references public.leads (id) deferrable initially deferred;

alter table public.leads
  add constraint leads_intake_fk foreign key (intake_submission_id) references public.intake_submissions (id)
  deferrable initially deferred;

-- ---------------------------------------------------------------------------
-- Appointments (logged manually in v1; Clientbook stays the booking tool)
-- ---------------------------------------------------------------------------
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete restrict,
  lead_id uuid references public.leads (id) on delete set null,
  work_order_id uuid references public.work_orders (id) on delete set null,
  kind public.appointment_kind not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  staff_id uuid references public.staff (id),
  notes text not null default '',
  booked_via text not null default 'manual',      -- manual | clientbook (later: booking_page)
  google_event_id text,                            -- reserved for the later Google Calendar sync
  canceled_at timestamptz,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  constraint appointments_time_order check (ends_at > starts_at)
);
create index appointments_starts_idx on public.appointments (starts_at);

-- ---------------------------------------------------------------------------
-- Attachments: one stored file, linked to its job and its customer
-- ---------------------------------------------------------------------------
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete restrict,
  work_order_id uuid references public.work_orders (id) on delete restrict,
  kind public.attachment_kind not null,
  file_name text not null,
  mime_type text not null check (mime_type in (
    'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'application/pdf'
  )),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  storage_path text not null unique,
  upload_status public.upload_status not null default 'pending',
  upload_attempts integer not null default 1,
  last_error text,
  uploaded_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  uploaded_at timestamptz
);
create index attachments_work_order_idx on public.attachments (work_order_id);
create index attachments_customer_idx on public.attachments (customer_id);

-- Linked Gmail vendor threads (we only store the link, Gmail stays the inbox)
create table public.email_links (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders (id) on delete cascade,
  url text not null check (url ~* '^https://mail\.google\.com/'),
  subject text not null,
  vendor text,
  added_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Activity history (append-only, written by triggers)
-- ---------------------------------------------------------------------------
create table public.activity_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid references public.staff (id),
  customer_id uuid references public.customers (id) on delete cascade,
  work_order_id uuid references public.work_orders (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  action text not null,
  summary text not null,
  details jsonb not null default '{}'::jsonb
);
create index activity_work_order_idx on public.activity_log (work_order_id, occurred_at desc);
create index activity_customer_idx on public.activity_log (customer_id, occurred_at desc);
create index activity_recent_idx on public.activity_log (occurred_at desc);
