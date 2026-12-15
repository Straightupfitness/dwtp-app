-- December 14: who a broadcast goes to (subscribed contacts with any of its tags, none of the excluded ones), the
-- queue it sends from, and each broadcast's numbers.
create or replace function public.audience_count(inc text[], exc text[]) returns integer language sql stable security invoker set search_path = public as $$
  select count(*)::int from public.contacts
  where subscribed and (cardinality(inc) = 0 or tags && inc) and not (tags && exc) $$;
grant execute on function public.audience_count(text[], text[]) to authenticated;
revoke execute on function public.audience_count(text[], text[]) from public, anon;
create or replace function public.queue_broadcast(b uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n integer; inc text[]; exc text[];
begin
  select include_tags, exclude_tags into inc, exc from public.email_broadcasts where id = b;
  insert into public.email_sends (broadcast_id, contact_id)
  select b, c.id from public.contacts c
  where c.subscribed and (cardinality(inc) = 0 or c.tags && inc) and not (c.tags && exc)
  on conflict do nothing;
  select count(*) into n from public.email_sends where broadcast_id = b;
  update public.email_broadcasts set recipients = n where id = b;
  return n;
end $$;
revoke execute on function public.queue_broadcast(uuid) from public, anon, authenticated;
create or replace function public.broadcast_stats() returns json language sql stable security invoker set search_path = public as $$
  select coalesce(json_object_agg(broadcast_id, s), '{}') from (
    select broadcast_id, json_build_object(
      'sent', count(*) filter (where status in ('sent', 'delivered', 'failed')),
      'delivered', count(*) filter (where status = 'delivered'),
      'failed', count(*) filter (where status = 'failed'),
      'opened', count(*) filter (where opened_at is not null),
      'clicked', count(*) filter (where clicked_at is not null)) s
    from public.email_sends group by broadcast_id) x $$;
grant execute on function public.broadcast_stats() to authenticated;
revoke execute on function public.broadcast_stats() from public, anon;
