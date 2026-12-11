-- Money rules enforced in the database, not only in the UI.
-- paid: only after a verified webhook (app.verified_webhook=on) or an explicit owner/staff manual entry (app.manual_entry=on).
-- refunded: only when refund_approval = 'approved'.
create or replace function payments_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status not in ('paid','refund_requested')) then
    if coalesce(current_setting('app.verified_webhook', true),'') <> 'on' and coalesce(current_setting('app.manual_entry', true),'') <> 'on' then
      raise exception 'payment cannot be marked paid without a verified webhook or a manual entry';
    end if;
  end if;
  if new.status = 'refunded' and new.refund_approval is distinct from 'approved' then
    raise exception 'refund needs owner approval';
  end if;
  if tg_op = 'UPDATE' and old.status = 'refunded' and new.status <> 'refunded' then
    raise exception 'a refunded payment cannot change';
  end if;
  return new;
end $$;
drop trigger if exists payments_guard_t on payments;
create trigger payments_guard_t before insert or update on payments for each row execute function payments_guard();
