-- v2 Phase 2: one install link per gym. Platform table: RLS on, no policies, no grants.
create table gym_install (gym_id uuid primary key references gyms(id) on delete cascade, code text not null unique, created_at timestamptz not null default now());
alter table gym_install enable row level security;
