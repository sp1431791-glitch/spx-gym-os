-- v2 Phase 3: messages from the gym to one member, read inside the member app.
-- In-app only. Nothing here sends WhatsApp or SMS.
create table gym_messages (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  title text not null,
  body text not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index gym_messages_member_idx on gym_messages(gym_id, member_id, created_at desc);

alter table gym_messages enable row level security;
alter table gym_messages force row level security;

-- Owner and staff write for their gym; a member reads only their own rows.
create policy gym_messages_read on gym_messages for select
  using (gym_id = my_gym_id() and (my_role() in ('owner','staff') or member_id = my_member_id()));
create policy gym_messages_write on gym_messages for all
  using (gym_id = my_gym_id() and my_role() in ('owner','staff') and gym_active(gym_id))
  with check (gym_id = my_gym_id() and my_role() in ('owner','staff') and gym_active(gym_id));
-- A member may only mark their own message as read. Column grants below stop anything else.
create policy gym_messages_member_read on gym_messages for update
  using (gym_id = my_gym_id() and member_id = my_member_id())
  with check (gym_id = my_gym_id() and member_id = my_member_id());

grant select on gym_messages to authenticated;
grant insert (gym_id, member_id, title, body, created_by) on gym_messages to authenticated;
grant update (read_at) on gym_messages to authenticated;
grant delete on gym_messages to authenticated;

create trigger gym_messages_audit after insert or update or delete on gym_messages
  for each row execute function audit_row();
