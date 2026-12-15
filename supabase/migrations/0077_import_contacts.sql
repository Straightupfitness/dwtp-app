-- December 14: bringing contacts in from GoHighLevel, a batch at a time. Never re-subscribes anyone (unsubscribed in
-- either place = unsubscribed), keeps tags from both, links contacts to app accounts by email. Server only.
alter table public.contacts drop constraint if exists contacts_ghl_id_key;
create index if not exists contacts_ghl_id_idx on public.contacts (ghl_id);
create or replace function public.import_contacts(rows jsonb) returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.contacts as c (email, first_name, last_name, phone, tags, subscribed, unsub_reason, unsub_at, source, ghl_id, added_at)
  select lower(trim(r->>'email')), nullif(r->>'first', ''), nullif(r->>'last', ''), nullif(r->>'phone', ''),
         coalesce(array(select jsonb_array_elements_text(coalesce(r->'tags', '[]'::jsonb))), '{}'),
         not coalesce((r->>'unsub')::boolean, false),
         case when coalesce((r->>'unsub')::boolean, false) then 'ghl' end,
         case when coalesce((r->>'unsub')::boolean, false) then now() end,
         'ghl', r->>'ghl_id', nullif(r->>'added', '')::timestamptz
  from jsonb_array_elements(rows) r where coalesce(trim(r->>'email'), '') <> ''
  on conflict (email) do update set
    first_name = coalesce(c.first_name, excluded.first_name),
    last_name = coalesce(c.last_name, excluded.last_name),
    phone = coalesce(c.phone, excluded.phone),
    tags = array(select distinct t from unnest(c.tags || excluded.tags) t),
    subscribed = c.subscribed and excluded.subscribed,
    unsub_reason = case when c.subscribed and not excluded.subscribed then 'ghl' else c.unsub_reason end,
    unsub_at = case when c.subscribed and not excluded.subscribed then now() else c.unsub_at end,
    ghl_id = coalesce(excluded.ghl_id, c.ghl_id),
    added_at = least(c.added_at, excluded.added_at),
    updated_at = now();
  get diagnostics n = row_count;
  update public.contacts c set profile_id = p.id from public.profiles p
    where c.profile_id is null and lower(p.email) = c.email;
  return n;
end $$;
revoke execute on function public.import_contacts(jsonb) from public, anon, authenticated;
