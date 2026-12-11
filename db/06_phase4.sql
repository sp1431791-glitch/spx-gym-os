-- Outbox: every outgoing WhatsApp message. In this build nothing leaves the server: status stays 'mock_not_sent'
-- until the gym owner adds real WhatsApp credentials and a real sender is built.
create table outbox (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid references members(id) on delete set null,
  workflow_code text, template_name text, body text not null,
  status text not null default 'mock_not_sent' check (status in ('mock_not_sent','sent','failed')),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  unique (gym_id, dedupe_key)                          -- same reminder cannot be queued twice
);
alter table outbox enable row level security; alter table outbox force row level security;
create policy outbox_read on outbox for select using (gym_id = my_gym_id() and my_role() in ('owner','staff'));
create policy outbox_write on outbox for all using (gym_id = my_gym_id() and my_role() in ('owner','staff') and gym_active(gym_id)) with check (gym_id = my_gym_id() and my_role() in ('owner','staff') and gym_active(gym_id));
grant select, insert, update, delete on outbox to authenticated;
