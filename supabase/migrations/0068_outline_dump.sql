-- December 13 (Michael): his whole Workflowy (16,000+ bullets) in one request instead of 17, as compact JSON arrays
-- [id, parent_id, text, note, position, done, collapsed]. Runs with his own rights, so "coach only" still applies.
create or replace function public.outline_dump() returns text language sql stable security invoker set search_path = public as $$
  select coalesce(json_agg(json_build_array(id, parent_id, text, note, position, done, collapsed))::text, '[]') from public.outline_items
$$;
revoke all on function public.outline_dump() from public, anon;
grant execute on function public.outline_dump() to authenticated;
select 'ok' as outline_dump_ready;
