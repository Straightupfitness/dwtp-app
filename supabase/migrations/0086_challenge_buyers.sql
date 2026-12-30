-- December 30 (Michael): the Blinking Method for buyers. A "buyer" is a lighter account than a client: she only
-- sees her challenge (and any bumps she bought) and her chat with Michael. Days unlock by date from when she got
-- access: Day 0 right away, each later day at 6pm her time the evening before.

-- 1. A new kind of account.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('client', 'coach', 'buyer'));

-- 2. Which low-ticket products she has, and since when (the front end's Day 0).
create table if not exists public.lto_access (
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.lto_products(id) on delete cascade,
  started_at timestamptz not null default now(),
  order_id uuid,
  primary key (user_id, product_id)
);
alter table public.lto_access enable row level security;
drop policy if exists "own access or coach" on public.lto_access;
create policy "own access or coach" on public.lto_access for select using (user_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists "coach manages access" on public.lto_access;
create policy "coach manages access" on public.lto_access for all using ((select public.is_coach())) with check ((select public.is_coach()));

-- 3. Buyers read the products and items they have.
drop policy if exists "buyer reads own products" on public.lto_products;
create policy "buyer reads own products" on public.lto_products for select
  using (exists (select 1 from public.lto_access a where a.product_id = lto_products.id and a.user_id = (select auth.uid())));
drop policy if exists "buyer reads own items" on public.lto_items;
create policy "buyer reads own items" on public.lto_items for select
  using (exists (select 1 from public.lto_access a where a.product_id = lto_items.product_id and a.user_id = (select auth.uid())));

-- 4. Each day's action and question (the video's script stays in body).
alter table public.lto_items add column if not exists action text;
alter table public.lto_items add column if not exists question text;

-- 5. Her daily sleep score and her reply to the day's question (the reply is also posted in her chat with Michael).
create table if not exists public.lto_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.lto_products(id) on delete cascade,
  day integer not null check (day between 0 and 7),
  sleep_score integer check (sleep_score between 1 and 10),
  reply text,
  reply_photo text,
  replied_at timestamptz,
  scored_at timestamptz,
  primary key (user_id, product_id, day)
);
alter table public.lto_days enable row level security;
drop policy if exists "own days or coach" on public.lto_days;
create policy "own days or coach" on public.lto_days for select using (user_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists "own days insert" on public.lto_days;
create policy "own days insert" on public.lto_days for insert with check (user_id = (select auth.uid()));
drop policy if exists "own days update" on public.lto_days;
create policy "own days update" on public.lto_days for update using (user_id = (select auth.uid()));

-- 6. A checkout page can give a low-ticket product (the Blinking Method's $27 page).
alter table public.checkout_links add column if not exists lto_product_id uuid references public.lto_products(id) on delete set null;

-- 7. A demo buyer for videos of the app is marked so she never counts anywhere.
alter table public.profiles add column if not exists is_demo boolean not null default false;
