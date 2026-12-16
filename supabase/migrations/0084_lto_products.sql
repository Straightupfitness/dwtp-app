-- December 16 (Michael): Fast Track step 1.10. Shells for his low-ticket products (front end, order bumps, bonus),
-- built from the outlines so each recorded video has a place to land. The outlines themselves are data (seeded
-- in Supabase, not in this repo). Coach only for now; buyer access comes with the checkout build.
create table if not exists public.lto_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  role text not null default 'bump' check (role in ('front', 'bump', 'bonus')),
  price_cents integer,
  blurb text,
  due_on date,
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.lto_items (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.lto_products(id) on delete cascade,
  position double precision not null default 0,
  section text,
  title text not null,
  kind text not null default 'video' check (kind in ('video', 'audio', 'recipe', 'sheet', 'text')),
  code text,            -- a program video code (BM-01, NN-07 …) for video and audio items
  recipe_id bigint references public.recipes(id) on delete set null,
  unlock_day integer,   -- the front end's day number (0 = right after purchase)
  body text,            -- what the item says or does (filled in as it's written)
  note text,            -- for Michael: what to record or write
  created_at timestamptz not null default now()
);
create index if not exists lto_items_product_idx on public.lto_items (product_id, position);
create index if not exists lto_items_recipe_idx on public.lto_items (recipe_id);

alter table public.lto_products enable row level security;
alter table public.lto_items enable row level security;
drop policy if exists "coach manages lto products" on public.lto_products;
create policy "coach manages lto products" on public.lto_products for all
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach manages lto items" on public.lto_items;
create policy "coach manages lto items" on public.lto_items for all
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- The guided No-Nap Naps are audio: let the program-videos bucket take audio files too.
update storage.buckets
   set allowed_mime_types = (select array_agg(distinct t) from unnest(coalesce(allowed_mime_types, '{}') || array['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac']) t)
 where id = 'program-videos';
