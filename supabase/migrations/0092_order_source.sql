-- January 1, 2027 (Michael): which sales page version sent each order ("blinking-method.A"), so Admin → Sales pages
-- can show sales and revenue per version.
alter table public.checkout_orders add column if not exists sp text;
create index if not exists checkout_orders_sp_idx on public.checkout_orders (sp) where sp is not null;
