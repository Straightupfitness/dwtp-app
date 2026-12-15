-- December 14 (Michael): one card per person. Everyone is a contact (the email list); a lead is a contact who is
-- also in the Leads tab, a client is a contact with a client account. Adding a lead or a client puts her on the list
-- (or finds her card by email). Nobody is copied into a second record. Every lead goes on the email list (he tells
-- them they'll get emails); someone who unsubscribed stays unsubscribed.

alter table public.contacts alter column email drop not null;  -- a lead met in a DM may have no email yet
alter table public.contacts add column if not exists stage text not null default 'subscriber'
  check (stage in ('subscriber', 'lead', 'client'));
create index if not exists contacts_stage_idx on public.contacts (stage);
create index if not exists contacts_name_idx on public.contacts (lower(coalesce(first_name, '') || ' ' || coalesce(last_name, '')));
alter table public.leads add column if not exists contact_id uuid references public.contacts(id) on delete set null;
create index if not exists leads_contact_id_idx on public.leads (contact_id);

-- Find her card by email (or keep the one she has), fill in what it's missing, or make a new one.
create or replace function public.link_contact(p_email text, p_first text, p_last text, p_phone text, p_existing uuid, p_source text)
returns uuid language plpgsql security definer set search_path = public as $$
declare e text := nullif(lower(trim(coalesce(p_email, ''))), ''); cid uuid;
begin
  if e is not null then
    select id into cid from public.contacts where email = e;
    if cid is not null then
      if p_existing is not null and p_existing <> cid then
        -- her old card had no email: move what points at it, then drop it
        update public.leads set contact_id = cid where contact_id = p_existing;
        update public.contacts k set profile_id = coalesce(k.profile_id, o.profile_id), tags = array(select distinct t from unnest(k.tags || o.tags) t)
          from public.contacts o where k.id = cid and o.id = p_existing;
        delete from public.contacts where id = p_existing and email is null;
      end if;
    elsif p_existing is not null then
      update public.contacts set email = e, updated_at = now() where id = p_existing;
      cid := p_existing;
    end if;
  else
    cid := p_existing;
  end if;
  if cid is null then
    insert into public.contacts (email, first_name, last_name, phone, source, added_at)
    values (e, nullif(trim(p_first), ''), nullif(trim(p_last), ''), nullif(trim(p_phone), ''), p_source, now()) returning id into cid;
  else
    update public.contacts set first_name = coalesce(first_name, nullif(trim(p_first), '')), last_name = coalesce(last_name, nullif(trim(p_last), '')),
      phone = coalesce(phone, nullif(trim(p_phone), '')), updated_at = now() where id = cid;
  end if;
  return cid;
end $$;

create or replace function public.contact_restage(cid uuid) returns void language sql security definer set search_path = public as $$
  update public.contacts c set stage = case
    when exists (select 1 from public.profiles p where p.id = c.profile_id and p.role = 'client') then 'client'
    when exists (select 1 from public.leads l where l.contact_id = c.id) then 'lead'
    else 'subscriber' end
  where c.id = cid $$;

create or replace function public.leads_link_contact() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.contact_id := public.link_contact(new.email, new.first_name, new.last_name, new.phone, new.contact_id, 'lead');
  return new;
end $$;
create or replace function public.leads_after() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.contact_id is not null then perform public.contact_restage(old.contact_id); end if;
    return old;
  end if;
  update public.contacts set tags = case when 'lead' = any(tags) then tags else tags || 'lead'::text end where id = new.contact_id;
  perform public.contact_restage(new.contact_id);
  if tg_op = 'UPDATE' and old.contact_id is distinct from new.contact_id and old.contact_id is not null then perform public.contact_restage(old.contact_id); end if;
  return new;
end $$;
drop trigger if exists leads_link_contact on public.leads;
create trigger leads_link_contact before insert or update of email, first_name, last_name, phone on public.leads
  for each row execute function public.leads_link_contact();
drop trigger if exists leads_after on public.leads;
create trigger leads_after after insert or update or delete on public.leads for each row execute function public.leads_after();

create or replace function public.profiles_link_contact() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if new.role <> 'client' or coalesce(new.email, '') = '' then return new; end if;
  select id into cid from public.contacts where profile_id = new.id limit 1;
  cid := public.link_contact(new.email, split_part(coalesce(new.full_name, ''), ' ', 1),
    nullif(trim(substr(coalesce(new.full_name, ''), length(split_part(coalesce(new.full_name, ''), ' ', 1)) + 1)), ''), new.phone, cid, 'client');
  update public.contacts set profile_id = new.id, tags = case when 'client' = any(tags) then tags else tags || 'client'::text end where id = cid;
  perform public.contact_restage(cid);
  return new;
end $$;
drop trigger if exists profiles_link_contact on public.profiles;
create trigger profiles_link_contact after insert or update of email, role, full_name on public.profiles
  for each row execute function public.profiles_link_contact();

revoke execute on function public.link_contact(text, text, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.contact_restage(uuid) from public, anon, authenticated;

-- Everyone who's already a lead or a client gets her card now.
update public.leads set email = email;
update public.profiles set email = email where role = 'client';
