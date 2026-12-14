-- December 13 (Michael): Admin → Offers. Offers (checkout pages) grouped under products, with a note and an end date;
-- every sale goes into his KPIs (client list or one-time payments) and onto his calendar.
create table if not exists public.checkout_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  weeks integer check (weeks is null or weeks between 1 and 260), -- program length; empty = a one-time thing (e.g. private training)
  position double precision not null default 0,
  created_at timestamptz not null default now()
);
alter table public.checkout_products enable row level security;
drop policy if exists "coach manages checkout products" on public.checkout_products;
create policy "coach manages checkout products" on public.checkout_products for all
  using ((select public.is_coach())) with check ((select public.is_coach()));

alter table public.checkout_links add column if not exists product_id uuid references public.checkout_products(id) on delete set null;
alter table public.checkout_links add column if not exists note text;
alter table public.checkout_links add column if not exists ends_on date;
create index if not exists checkout_links_product_id_idx on public.checkout_links (product_id);

-- Which app account a KPI client is (so a sale updates the right row).
alter table public.kpi_clients add column if not exists profile_id uuid references public.profiles(id) on delete set null;
create index if not exists kpi_clients_profile_id_idx on public.kpi_clients (profile_id);
