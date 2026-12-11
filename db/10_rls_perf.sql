-- Phase 7 performance: Postgres calls a function inside a row-level-security rule once per row.
-- Wrapping it as (select fn()) makes Postgres call it once per query. Same rules, same results, just faster.
do $$
declare p record; q text; w text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname='public' loop
    q := p.qual; w := p.with_check;
    if q is not null and q !~ 'SELECT my_' then q := replace(replace(replace(q,'my_gym_id()','(select my_gym_id())'),'my_role()','(select my_role())'),'my_member_id()','(select my_member_id())'); end if;
    if w is not null and w !~ 'SELECT my_' then w := replace(replace(replace(w,'my_gym_id()','(select my_gym_id())'),'my_role()','(select my_role())'),'my_member_id()','(select my_member_id())'); end if;
    if q is distinct from p.qual then execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q); end if;
    if w is distinct from p.with_check then execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, w); end if;
  end loop;
end $$;
