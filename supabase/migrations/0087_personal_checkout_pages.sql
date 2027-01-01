-- December 31 (Michael): a checkout page for one person. "Hi John!", his short video for her, then her options
-- (e.g. $197 a month or $997 for 6 months up front). Lives at /hi/<slug>; the video goes in the public
-- program-videos bucket under personal/.
create table if not exists public.checkout_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  first_name text not null,
  full_name text,                              -- only Michael sees it
  link_ids uuid[] not null default '{}',       -- the offers on the page, in order
  video_path text,
  video_portrait boolean,
  created_at timestamptz not null default now()
);
alter table public.checkout_pages enable row level security;
drop policy if exists "coach manages checkout pages" on public.checkout_pages;
create policy "coach manages checkout pages" on public.checkout_pages for all
  using ((select public.is_coach())) with check ((select public.is_coach()));
