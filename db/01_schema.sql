-- SPX GYM OS schema v0 (Phase 0 design; will be run and tested in Phase 1)

create type app_role as enum ('super_admin','owner','staff','member');
create type member_status as enum ('active','inactive','paused','cancelled');
create type membership_status as enum ('active','expired','paused','cancelled','pending');
create type payment_status as enum ('pending','paid','failed','refund_requested','refunded','cancelled');
create type payment_method as enum ('cash','upi_manual','razorpay','other');
create type attendance_source as enum ('gps','qr','manual','whatsapp_self_report');
create type msg_direction as enum ('inbound','outbound');
create type approval_status as enum ('not_needed','pending','approved','rejected');

-- ============ core ============
create table gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  address text,
  lat double precision, lng double precision,
  geofence_radius_m int not null default 100 check (geofence_radius_m between 30 and 500),
  min_accuracy_m int not null default 50,
  min_dwell_seconds int not null default 300,
  working_hours jsonb not null default '{}',
  gstin text,
  owner_phone text,
  data_retention_days int not null default 730,
  status text not null default 'active' check (status in ('active','suspended','trial','cancelled')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table gym_branches (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  name text not null, address text, lat double precision, lng double precision,
  created_at timestamptz not null default now()
);
create index on gym_branches(gym_id);

create table users (            -- 1:1 with auth.users
  id uuid primary key references auth.users(id) on delete cascade,
  gym_id uuid references gyms(id) on delete cascade,   -- null only for super_admin
  role app_role not null,
  full_name text, phone text, email text,
  language text not null default 'hi' check (language in ('hi','en')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((role = 'super_admin') = (gym_id is null))
);
create index on users(gym_id);

create table staff (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  user_id uuid not null unique references users(id) on delete cascade,
  title text,                                  -- trainer, receptionist
  permissions jsonb not null default '{"can_edit_payments":false}',
  created_at timestamptz not null default now()
);
create index on staff(gym_id);

-- ============ plans, members, memberships ============
create table membership_plans (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  name text not null,
  duration_days int not null check (duration_days > 0),
  price_paise int not null check (price_paise >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (gym_id, name)
);

create table members (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  branch_id uuid references gym_branches(id),
  user_id uuid unique references users(id),           -- set when member logs into app
  member_code text not null,                           -- SPX-0001, per gym
  full_name text not null,
  photo_path text,
  dob date,
  whatsapp_number text not null,                       -- E.164
  emergency_contact text,
  joined_on date not null default current_date,
  trainer_staff_id uuid references staff(id),
  notes text,
  status member_status not null default 'active',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (gym_id, member_code),
  unique (gym_id, whatsapp_number)                     -- duplicate number rejected
);
create index on members(gym_id, status);
create index on members(gym_id, full_name);

create table member_counters (  -- race-safe per-gym member id
  gym_id uuid primary key references gyms(id) on delete cascade,
  last_value int not null default 0
);
create or replace function next_member_code(p_gym uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is not null and p_gym is distinct from (select gym_id from users where id = auth.uid()) then raise exception 'wrong gym'; end if;
  insert into member_counters(gym_id,last_value) values (p_gym,1)
  on conflict (gym_id) do update set last_value = member_counters.last_value + 1
  returning last_value into v;
  return 'SPX-' || lpad(v::text,4,'0');
end $$;

create table memberships (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  plan_id uuid not null references membership_plans(id),
  start_date date not null,
  end_date date not null,
  fee_paise int not null check (fee_paise >= 0),
  status membership_status not null default 'pending',
  cancel_approval approval_status not null default 'not_needed',
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index on memberships(gym_id, member_id);
create index on memberships(gym_id, end_date) where status = 'active';

create table member_devices (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  fcm_token text not null, platform text not null default 'android',
  last_seen_at timestamptz, created_at timestamptz not null default now(),
  unique (member_id, fcm_token)
);
create index on member_devices(gym_id, member_id);

create table member_consents (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  kind text not null check (kind in ('location','whatsapp','data_processing')),
  granted boolean not null,
  policy_version text not null,
  created_at timestamptz not null default now()      -- append-only: latest row per kind wins
);
create index on member_consents(gym_id, member_id, kind, created_at desc);

-- ============ attendance ============
create table attendance_events (   -- raw, append-only
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  source attendance_source not null,
  verified boolean not null generated always as (source <> 'whatsapp_self_report') stored,
  kind text not null check (kind in ('enter','exit','scan','manual_in','manual_out','self_report')),
  occurred_at timestamptz not null,
  lat double precision, lng double precision, accuracy_m real,
  device_event_id text,                                -- idempotency from device
  raw jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (gym_id, member_id, device_event_id)
);
create index on attendance_events(gym_id, member_id, occurred_at desc);

create table attendance (          -- derived visits + owner corrections
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  visit_date date not null,
  check_in_at timestamptz, check_out_at timestamptz,
  seconds_inside int generated always as
    (case when check_in_at is not null and check_out_at is not null
     then extract(epoch from (check_out_at - check_in_at))::int end) stored,
  source attendance_source not null,
  verified boolean not null generated always as (source <> 'whatsapp_self_report') stored,
  corrected_by uuid references users(id), correction_reason text,
  created_at timestamptz not null default now()
);
create index on attendance(gym_id, visit_date);
create index on attendance(gym_id, member_id, visit_date);

-- ============ money ============
create table payments (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id),
  membership_id uuid references memberships(id),
  amount_paise int not null check (amount_paise > 0),
  method payment_method not null,
  status payment_status not null default 'pending',
  provider text, provider_order_id text, provider_payment_id text,
  payment_link_url text,
  receipt_no text, gst_amount_paise int default 0,
  refund_approval approval_status not null default 'not_needed',
  paid_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (gym_id, receipt_no),
  unique (provider, provider_payment_id)               -- replayed webhook cannot double-credit
);
create index on payments(gym_id, status, created_at desc);
create index on payments(gym_id, member_id);

-- ============ conversations and AI ============
create table conversations (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid references members(id) on delete set null,
  channel text not null default 'whatsapp',
  window_expires_at timestamptz,                       -- 24h free-form window
  opted_in boolean not null default false,
  summary text,
  created_at timestamptz not null default now(),
  unique (gym_id, member_id, channel)
);
create table messages (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  direction msg_direction not null,
  provider_message_id text,
  body text, template_name text,
  ai_label text, ai_confidence real,
  needs_owner_review boolean not null default false,
  created_at timestamptz not null default now(),
  unique (gym_id, provider_message_id)                 -- duplicate webhook does nothing
);
create index on messages(gym_id, conversation_id, created_at);

create table ai_tasks (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid references members(id) on delete set null,
  kind text not null,                                  -- classify_reply, draft_followup, ...
  input jsonb not null default '{}', output jsonb,
  confidence real,
  status text not null default 'pending' check (status in ('pending','needs_review','approved','rejected','done','failed')),
  decided_by uuid references users(id), decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on ai_tasks(gym_id, status);

-- ============ automation ============
create table automation_workflows (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  code text not null,                                  -- wf01..wf10
  name text not null, enabled boolean not null default true,
  config jsonb not null default '{}',
  unique (gym_id, code)
);
create table automation_logs (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  workflow_id uuid references automation_workflows(id) on delete set null,
  idempotency_key text not null,
  status text not null check (status in ('started','success','failed','retrying','skipped_duplicate')),
  attempt int not null default 1, error text,
  created_at timestamptz not null default now(),
  unique (gym_id, idempotency_key, attempt)
);
create index on automation_logs(gym_id, created_at desc);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  title text not null, body text, read_at timestamptz,
  prefs_key text, created_at timestamptz not null default now()
);
create table notification_preferences (
  gym_id uuid not null references gyms(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  key text not null, enabled boolean not null default true,
  primary key (user_id, key)
);

-- ============ SaaS billing ============
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  plan text not null check (plan in ('starter','pro')),
  price_paise int not null,                            -- copied at creation: price change affects new invoices only
  status text not null default 'trial' check (status in ('trial','active','past_due','cancelled','suspended')),
  trial_ends_at timestamptz, renews_on date,
  created_at timestamptz not null default now()
);
create table subscription_transactions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  subscription_id uuid not null references subscriptions(id),
  amount_paise int not null, status payment_status not null default 'pending',
  provider_payment_id text unique, created_at timestamptz not null default now()
);
create table platform_plans (   -- editable by super_admin only (no gym_id by design)
  code text primary key, name text not null, price_paise int not null, features jsonb not null default '{}'
);

-- ============ audit and settings ============
create table audit_logs (
  id bigserial primary key,
  gym_id uuid references gyms(id) on delete cascade,
  actor_user_id uuid, actor_role app_role,
  action text not null, table_name text, row_id text,
  before jsonb, after jsonb, ip inet,
  created_at timestamptz not null default now()
);
create index on audit_logs(gym_id, created_at desc);

create table integration_settings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  provider text not null check (provider in ('whatsapp','razorpay','ai','activepieces','fcm')),
  enabled boolean not null default false,
  public_config jsonb not null default '{}',           -- phone id, display name: safe to read
  secret_ciphertext bytea,                             -- encrypted server-side, NEVER selectable by clients
  updated_at timestamptz not null default now(),
  unique (gym_id, provider)
);

create table webhook_events (   -- idempotency store for all inbound webhooks
  provider text not null, event_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
