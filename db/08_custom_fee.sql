-- Custom monthly fee per member. NULL = use the plan price. Stored in paise. Existing rows stay NULL.
alter table members add column custom_monthly_fee_paise int check (custom_monthly_fee_paise is null or (custom_monthly_fee_paise > 0 and custom_monthly_fee_paise <= 10000000));
-- Only an owner may change it (enforced in the database, not only in the screen).
create or replace function members_fee_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and my_role() <> 'owner' then
    if tg_op = 'INSERT' and new.custom_monthly_fee_paise is not null then raise exception 'only the owner can set a custom fee'; end if;
    if tg_op = 'UPDATE' and new.custom_monthly_fee_paise is distinct from old.custom_monthly_fee_paise then raise exception 'only the owner can change a custom fee'; end if;
  end if;
  return new;
end $$;
drop trigger if exists members_fee_guard_t on members;
create trigger members_fee_guard_t before insert or update on members for each row execute function members_fee_guard();
