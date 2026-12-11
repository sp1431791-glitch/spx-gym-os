-- v2 Phase 2: per-gym branding, feature flag overrides, limits, with version history. Platform tables: RLS on, no policies, no grants to gym users.
create table gym_config (gym_id uuid primary key references gyms(id) on delete cascade, brand jsonb not null default '{}', flags jsonb not null default '{}', limits jsonb not null default '{}', version int not null default 1, updated_at timestamptz not null default now());
create table gym_config_versions (id bigserial primary key, gym_id uuid not null references gyms(id) on delete cascade, version int not null, config jsonb not null, note text, changed_by uuid, created_at timestamptz not null default now(), unique (gym_id, version));
alter table gym_config enable row level security;
alter table gym_config_versions enable row level security;
