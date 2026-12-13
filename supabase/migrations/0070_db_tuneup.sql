-- December 13 (Michael): database tune-up (Supabase's own performance advice). Same rules for who can see what,
-- checked faster:
-- 1) auth.uid() and is_coach() in every policy are asked once per request instead of once per row.
-- 2) Tables with a "coach writes" rule for everything AND a separate read rule had two rules checked on every read:
--    the coach rule is split into insert / update / delete (reads were already covered by the read rule).
-- 3) Every link between tables gets an index (lookup shortcut).
do $$
declare p record; q text; c text; sql text;
begin
  -- 1) once per request
  for p in select tablename t, policyname n, cmd, qual, with_check wc from pg_policies
           where schemaname = 'public' and coalesce(qual,'') || coalesce(with_check,'') ~ '(auth\.uid\(\)|is_coach\(\))'
  loop
    q := regexp_replace(regexp_replace(p.qual, 'auth\.uid\(\)', '(select auth.uid())', 'g'), '(?<!SELECT )(?<!select )is_coach\(\)', '(select is_coach())', 'g');
    c := regexp_replace(regexp_replace(p.wc, 'auth\.uid\(\)', '(select auth.uid())', 'g'), '(?<!SELECT )(?<!select )is_coach\(\)', '(select is_coach())', 'g');
    sql := format('alter policy %I on public.%I', p.n, p.t);
    if q is not null and p.cmd <> 'INSERT' then sql := sql || format(' using (%s)', q); end if;
    if c is not null and p.cmd in ('ALL', 'INSERT', 'UPDATE') then sql := sql || format(' with check (%s)', c); end if;
    if q is distinct from p.qual or c is distinct from p.wc then execute sql; end if;
  end loop;

  -- 2) split "for all" rules on tables that also have a read rule
  for p in select a.tablename t, a.policyname n, a.qual, a.with_check wc, a.roles from pg_policies a
           where a.schemaname = 'public' and a.cmd = 'ALL' and a.permissive = 'PERMISSIVE'
             and exists (select 1 from pg_policies b where b.schemaname = 'public' and b.tablename = a.tablename and b.cmd = 'SELECT' and b.permissive = 'PERMISSIVE')
  loop
    execute format('create policy %I on public.%I for insert with check (%s)', left(p.n || ' (add)', 63), p.t, coalesce(p.wc, p.qual));
    execute format('create policy %I on public.%I for update using (%s) with check (%s)', left(p.n || ' (change)', 63), p.t, p.qual, coalesce(p.wc, p.qual));
    execute format('create policy %I on public.%I for delete using (%s)', left(p.n || ' (remove)', 63), p.t, p.qual);
    execute format('drop policy %I on public.%I', p.n, p.t);
  end loop;

  -- 3) an index on every single-column link that has none
  for p in select c.conrelid::regclass::text tbl, a.attname col from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
           where c.contype = 'f' and c.connamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1
             and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  loop
    execute format('create index if not exists %I on %s (%I)', left(replace(p.tbl, 'public.', '') || '_' || p.col || '_idx', 63), p.tbl, p.col);
  end loop;
end $$;
select 'ok' as tuneup_done;
