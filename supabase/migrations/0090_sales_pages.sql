-- January 1, 2027 (Michael): his sales pages, hosted in the app at /p/<slug> instead of Go High Level.
-- A page can have versions (A, B, ...) that split the visitors for a test. The HTML lives here, not in the code.
create table if not exists public.sales_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  variant text not null default 'A' check (variant ~ '^[A-Z]$'),
  label text,                                   -- e.g. "My page" / "Conversian"
  title text,                                   -- the browser tab title
  html text not null default '',
  weight integer not null default 50 check (weight between 0 and 100),
  active boolean not null default true,
  views integer not null default 0,
  clicks integer not null default 0,
  counted_since timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (slug, variant)
);
alter table public.sales_pages enable row level security;
drop policy if exists "coach manages sales pages" on public.sales_pages;
create policy "coach manages sales pages" on public.sales_pages for all
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- One visit or one button click, counted by the public page (server only).
create or replace function public.sales_page_hit(p_id uuid, p_kind text)
returns void language sql security definer set search_path = public as $$
  update public.sales_pages
  set views = views + case when p_kind = 'view' then 1 else 0 end,
      clicks = clicks + case when p_kind = 'click' then 1 else 0 end
  where id = p_id;
$$;
revoke all on function public.sales_page_hit(uuid, text) from public, anon, authenticated;
