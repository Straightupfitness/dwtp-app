-- December 13 (Michael): his own checkout pages, replacing SamCart. One page per link, one price per page.
-- Payments go through Stripe (card, Apple Pay, Google Pay, Affirm, Klarna, Afterpay) or PayPal.

create table if not exists public.checkout_links (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  name text not null,
  kind text not null default 'once' check (kind in ('once', 'monthly')),
  amount_cents integer not null check (amount_cents >= 100),
  -- Monthly only: how many payments, then it stops (null = until cancelled).
  payments integer check (payments is null or payments between 2 and 60),
  active boolean not null default true,
  paypal_plan_id text,
  created_at timestamptz not null default now()
);

-- Every checkout started (name and email typed) and every payment. "started" rows that never become "paid" are
-- abandoned checkouts.
create table if not exists public.checkout_orders (
  id uuid primary key default gen_random_uuid(),
  link_id uuid references public.checkout_links(id) on delete set null,
  first_name text, last_name text, email text not null, phone text,
  amount_cents integer not null,
  status text not null default 'started' check (status in ('started', 'paid', 'refunded')),
  provider text check (provider in ('stripe', 'paypal')),
  provider_ref text unique,
  method text,
  client_id uuid references public.profiles(id) on delete set null,
  new_client boolean not null default false,
  signed_in boolean not null default false,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists checkout_orders_link_id_idx on public.checkout_orders (link_id);
create index if not exists checkout_orders_client_id_idx on public.checkout_orders (client_id);
create index if not exists checkout_orders_created_at_idx on public.checkout_orders (created_at desc);

alter table public.checkout_links enable row level security;
alter table public.checkout_orders enable row level security;
drop policy if exists "coach manages checkout links" on public.checkout_links;
create policy "coach manages checkout links" on public.checkout_links for all
  using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach sees checkout orders" on public.checkout_orders;
create policy "coach sees checkout orders" on public.checkout_orders for all
  using ((select public.is_coach())) with check ((select public.is_coach()));
