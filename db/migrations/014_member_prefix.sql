-- Member codes were hardcoded to "SPX-" for every gym, so a gym's own codes could collide with the
-- ones already in the list. The prefix now belongs to the gym, and the number is taken from the
-- highest code already in that gym, never from a counter that can drift.
alter table gyms add column if not exists member_prefix text not null default 'SPX';

create or replace function next_member_code(p_gym uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v int; pre text;
begin
  if auth.uid() is not null and p_gym is distinct from (select gym_id from users where id = auth.uid()) then raise exception 'wrong gym'; end if;
  select coalesce(nullif(upper(regexp_replace(member_prefix,'[^A-Za-z]','','g')),''),'SPX') into pre from gyms where id = p_gym;
  pre := left(coalesce(pre,'SPX'),3);
  select coalesce(max(nullif(regexp_replace(member_code,'^.*-',''),'')::int),0) into v
    from members where gym_id = p_gym and member_code like pre || '-%';
  insert into member_counters(gym_id,last_value) values (p_gym, v + 1)
  on conflict (gym_id) do update set last_value = greatest(member_counters.last_value, v) + 1
  returning last_value into v;
  return pre || '-' || lpad(v::text,4,'0');
end $$;
