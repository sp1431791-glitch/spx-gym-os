create or replace function my_gym_id() returns uuid language sql stable security definer set search_path = public as
$$ select gym_id from users where id = auth.uid() and deleted_at is null $$;
create or replace function my_role() returns app_role language sql stable security definer set search_path = public as
$$ select role from users where id = auth.uid() and deleted_at is null $$;
create or replace function my_member_id() returns uuid language sql stable security definer set search_path = public as
$$ select id from members where user_id = auth.uid() and gym_id = my_gym_id() $$;
create or replace function gym_active(g uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from gyms where id = g and status in ('active','trial')) $$;

-- audit trigger on every create/update/delete
create or replace function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare g uuid; rid text;
begin
  g := coalesce((to_jsonb(new)->>'gym_id'), (to_jsonb(old)->>'gym_id'))::uuid;
  rid := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id');
  insert into audit_logs(gym_id, actor_user_id, actor_role, action, table_name, row_id, before, after)
  values (g, auth.uid(), my_role(), tg_op, tg_table_name, rid,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

-- attach audit + RLS to all gym-scoped tables
do $$
declare t text;
begin
  foreach t in array array['gym_branches','staff','membership_plans','members','memberships','member_devices',
    'member_consents','attendance_events','attendance','payments','conversations','messages','ai_tasks',
    'automation_workflows','automation_logs','notifications','notification_preferences','subscriptions',
    'subscription_transactions','integration_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    -- default: any signed-in user of the same gym can READ (member-specific tables tightened below)
    execute format('create policy %I on %I for select using (gym_id = my_gym_id() or my_role() = ''super_admin'')', t||'_read', t);
    -- default: only owner/staff of the same gym can WRITE, and only if the gym is not suspended
    execute format($p$create policy %I on %I for all
      using (gym_id = my_gym_id() and my_role() in ('owner','staff') and gym_active(gym_id))
      with check (gym_id = my_gym_id() and my_role() in ('owner','staff') and gym_active(gym_id))$p$, t||'_write', t);
    if t not in ('notifications','notification_preferences') then
      execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()', t||'_audit', t);
    end if;
  end loop;
end $$;

-- gyms, users, platform_plans, audit_logs, webhook_events
alter table gyms enable row level security;
create policy gyms_read   on gyms for select using (id = my_gym_id() or my_role()='super_admin');
create policy gyms_owner_update on gyms for update using (id = my_gym_id() and my_role()='owner')
                                              with check (id = my_gym_id());
create policy gyms_super  on gyms for all using (my_role()='super_admin') with check (my_role()='super_admin');
alter table users enable row level security;
create policy users_read  on users for select using (id = auth.uid() or (gym_id = my_gym_id() and my_role() in ('owner','staff')) or my_role()='super_admin');
create policy users_self_update on users for update using (id = auth.uid()) with check (id = auth.uid() and role = my_role() and gym_id is not distinct from my_gym_id());
alter table platform_plans enable row level security;
create policy plans_read on platform_plans for select using (true);
create policy plans_super on platform_plans for all using (my_role()='super_admin') with check (my_role()='super_admin');
alter table audit_logs enable row level security;   -- read-only for owner; inserts only via trigger
create policy audit_read on audit_logs for select using ((gym_id = my_gym_id() and my_role()='owner') or my_role()='super_admin');
alter table webhook_events enable row level security;  -- no policies: only service role (Edge Functions)
alter table member_counters enable row level security; -- no policies: only security-definer function

-- MEMBER tightening: members see only their own rows
drop policy members_read on members;
create policy members_read on members for select using (gym_id = my_gym_id() and (my_role() in ('owner','staff') or id = my_member_id()));
drop policy payments_read on payments;
create policy payments_read on payments for select using (gym_id = my_gym_id() and (my_role() in ('owner','staff') or member_id = my_member_id()));
drop policy memberships_read on memberships;
create policy memberships_read on memberships for select using (gym_id = my_gym_id() and (my_role() in ('owner','staff') or member_id = my_member_id()));
drop policy attendance_read on attendance;
create policy attendance_read on attendance for select using (gym_id = my_gym_id() and (my_role() in ('owner','staff') or member_id = my_member_id()));
drop policy attendance_events_read on attendance_events;
create policy attendance_events_read on attendance_events for select using (gym_id = my_gym_id() and (my_role() in ('owner','staff') or member_id = my_member_id()));
-- members may add their own device, consent and (unverified) self-reported/QR events only
create policy devices_member_ins on member_devices for insert with check (gym_id = my_gym_id() and member_id = my_member_id());
create policy consents_member_ins on member_consents for insert with check (gym_id = my_gym_id() and member_id = my_member_id());
-- members and staff cannot read conversations/messages/ai_tasks/integrations of others
drop policy conversations_read on conversations; drop policy messages_read on messages;
drop policy ai_tasks_read on ai_tasks; drop policy integration_settings_read on integration_settings;
drop policy automation_logs_read on automation_logs; drop policy subscriptions_read on subscriptions;
drop policy subscription_transactions_read on subscription_transactions;
create policy conversations_read on conversations for select using (gym_id = my_gym_id() and my_role() in ('owner','staff'));
create policy messages_read on messages for select using (gym_id = my_gym_id() and my_role() in ('owner','staff'));
create policy ai_tasks_read on ai_tasks for select using (gym_id = my_gym_id() and my_role() in ('owner','staff'));
create policy integration_settings_read on integration_settings for select using (gym_id = my_gym_id() and my_role()='owner');
create policy automation_logs_read on automation_logs for select using (gym_id = my_gym_id() and my_role() in ('owner','staff'));
create policy subscriptions_read on subscriptions for select using (gym_id = my_gym_id() and my_role()='owner' or my_role()='super_admin');
create policy subscription_transactions_read on subscription_transactions for select using (gym_id = my_gym_id() and my_role()='owner' or my_role()='super_admin');
-- column-level secret protection
revoke select (secret_ciphertext) on integration_settings from authenticated, anon;
-- Money/status rules enforced by a trigger, not only UI:
--   payments.status -> 'paid' only when current_setting('app.verified_webhook') = 'on' (set by the Edge Function)
--   payments refund / memberships cancel / member soft-delete require approval = 'approved' by an owner user
