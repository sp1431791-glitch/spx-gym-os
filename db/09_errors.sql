-- Phase 7: error monitoring. Platform-level table, read only by the server / Super Admin (RLS on, no policies).
create table error_events (
  id bigserial primary key, created_at timestamptz not null default now(),
  kind text not null, route text, status int, message text, gym_id uuid
);
create index on error_events(created_at desc);
alter table error_events enable row level security;
grant select on error_events to authenticated;   -- RLS is on with no policy: gym users read zero rows
