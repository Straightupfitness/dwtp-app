-- December 14 (Michael): his own email platform (replacing GoHighLevel's), sending through his Mailgun on
-- mail.straightupfitness.com. Contacts (imported from GoHighLevel, with unsubscribes), broadcasts and what happened
-- to each email (delivered, opened, clicked, bounced, unsubscribed). Coach only; the server uses the service key.

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,               -- always lower case
  first_name text, last_name text, phone text,
  tags text[] not null default '{}',
  subscribed boolean not null default true, -- false = never email (unsubscribed, bounced, complained)
  unsub_reason text,                        -- 'ghl', 'link', 'bounce', 'complaint', 'manual'
  unsub_at timestamptz,
  source text,                              -- 'ghl', 'checkout', 'form', 'manual'
  ghl_id text unique,
  profile_id uuid references public.profiles(id) on delete set null,
  unsub_token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  added_at timestamptz,                     -- when they first joined (GoHighLevel's date for imports)
  last_open_at timestamptz,
  last_click_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contacts_tags_idx on public.contacts using gin (tags);
create index if not exists contacts_subscribed_idx on public.contacts (subscribed);
create index if not exists contacts_profile_id_idx on public.contacts (profile_id);

create table if not exists public.email_broadcasts (
  id uuid primary key default gen_random_uuid(),
  subject text not null default '',
  preheader text,
  body text not null default '',            -- what he writes (simple formatting), turned into the email
  from_name text, from_email text, reply_to text,
  include_tags text[] not null default '{}',-- empty = everyone subscribed
  exclude_tags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'failed')),
  send_at timestamptz,
  sent_at timestamptz,
  recipients integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.email_sends (
  broadcast_id uuid not null references public.email_broadcasts(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  status text not null default 'queued',    -- queued, sent, delivered, failed
  opened_at timestamptz, clicked_at timestamptz, failed_reason text,
  primary key (broadcast_id, contact_id)
);
create index if not exists email_sends_contact_id_idx on public.email_sends (contact_id);

create table if not exists public.email_events (
  id bigserial primary key,
  broadcast_id uuid references public.email_broadcasts(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  event text not null, url text, at timestamptz not null default now(), mg_id text unique
);
create index if not exists email_events_broadcast_id_idx on public.email_events (broadcast_id);
create index if not exists email_events_contact_id_idx on public.email_events (contact_id);

alter table public.contacts enable row level security;
alter table public.email_broadcasts enable row level security;
alter table public.email_sends enable row level security;
alter table public.email_events enable row level security;
drop policy if exists "coach only" on public.contacts;
create policy "coach only" on public.contacts for all using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach only" on public.email_broadcasts;
create policy "coach only" on public.email_broadcasts for all using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach only" on public.email_sends;
create policy "coach only" on public.email_sends for all using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach only" on public.email_events;
create policy "coach only" on public.email_events for all using ((select public.is_coach())) with check ((select public.is_coach()));

-- Counts for the Email screen in one quick call.
create or replace function public.contact_stats() returns json language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'total', count(*), 'subscribed', count(*) filter (where subscribed),
    'unsubscribed', count(*) filter (where not subscribed),
    'tags', (select coalesce(json_agg(json_build_array(t, n) order by n desc), '[]') from (
      select t, count(*) n from public.contacts, unnest(tags) t where subscribed group by t) x))
  from public.contacts $$;
grant execute on function public.contact_stats() to authenticated;
revoke execute on function public.contact_stats() from public, anon;
