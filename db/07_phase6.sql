create table support_requests (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  user_id uuid references users(id),
  subject text not null check (length(subject) between 3 and 200),
  body text not null check (length(body) between 3 and 4000),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(), closed_at timestamptz
);
alter table support_requests enable row level security; alter table support_requests force row level security;
create policy support_read on support_requests for select using (gym_id = my_gym_id() and my_role() in ('owner','staff') or my_role()='super_admin');
create policy support_ins on support_requests for insert with check (gym_id = my_gym_id() and my_role() = 'owner');
grant select, insert on support_requests to authenticated;
create table platform_settings (key text primary key, value jsonb not null);
alter table platform_settings enable row level security;   -- no policies: only the server (service role) reads/writes
insert into platform_settings values ('trial_days','14'),('support_email','null') on conflict do nothing;
