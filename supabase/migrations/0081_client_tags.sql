-- December 15: the "client" tag means a CURRENT client (status active). Cancelled clients get "past client".
-- Old GoHighLevel client tags ("dwtpclient") are dropped, and "non-clients" comes off current clients,
-- also on later "Update from GoHighLevel" imports.

create or replace function public.fix_client_tags(cid uuid) returns void
language sql security definer set search_path to 'public' as $$
  update public.contacts c set tags = array(
    select distinct t from unnest(c.tags || case
      when p.status = 'active' then array['client'] else array['past client'] end) t
    where t <> 'dwtpclient'
      and not (p.status = 'active' and t in ('non-clients', 'past client'))
      and not (p.status <> 'active' and t = 'client')
  ), updated_at = now()
  from public.profiles p where c.id = cid and p.id = c.profile_id and p.role = 'client'
$$;
revoke all on function public.fix_client_tags(uuid) from public, anon, authenticated;

create or replace function public.profiles_link_contact() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare cid uuid;
begin
  if new.role <> 'client' or coalesce(new.email, '') = '' then return new; end if;
  select id into cid from public.contacts where profile_id = new.id limit 1;
  cid := public.link_contact(new.email, split_part(coalesce(new.full_name, ''), ' ', 1),
    nullif(trim(substr(coalesce(new.full_name, ''), length(split_part(coalesce(new.full_name, ''), ' ', 1)) + 1)), ''), new.phone, cid, 'client');
  update public.contacts set profile_id = new.id where id = cid;
  perform public.fix_client_tags(cid);
  perform public.contact_restage(cid);
  return new;
end $function$;

drop trigger if exists profiles_link_contact on public.profiles;
create trigger profiles_link_contact after insert or update of email, role, full_name, status on public.profiles
  for each row execute function public.profiles_link_contact();

create or replace function public.import_contacts(rows jsonb) returns integer
language plpgsql security definer set search_path to 'public' as $function$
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
  update public.contacts c set tags = array_remove(c.tags, 'dwtpclient') where 'dwtpclient' = any(c.tags);
  update public.contacts c set profile_id = p.id from public.profiles p
    where c.profile_id is null and lower(p.email) = c.email;
  update public.contacts c set stage = 'client' from public.profiles p
    where p.id = c.profile_id and p.role = 'client' and c.stage <> 'client';
  perform public.fix_client_tags(c.id) from public.contacts c join public.profiles p on p.id = c.profile_id where p.role = 'client';
  return n;
end $function$;

-- Clean up now.
update public.contacts set tags = array_remove(tags, 'dwtpclient') where 'dwtpclient' = any(tags);
select public.fix_client_tags(c.id) from public.contacts c join public.profiles p on p.id = c.profile_id where p.role = 'client';
