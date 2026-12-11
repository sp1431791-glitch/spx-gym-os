-- v2 Phase 1: admin two-factor login and a mock email outbox. Platform tables: RLS on, no policies, no grants to gym users.
create table admin_totp (user_id uuid primary key references auth.users(id) on delete cascade, secret_enc text not null, enabled boolean not null default false, created_at timestamptz not null default now(), last_counter bigint);
create table email_outbox (id bigserial primary key, created_at timestamptz not null default now(), to_addr text not null, subject text not null, body text not null, status text not null default 'mock_saved', gym_id uuid);
alter table admin_totp enable row level security;
alter table email_outbox enable row level security;
