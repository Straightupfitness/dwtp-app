-- December 13: monthly checkout pages keep one Stripe product each (made the first time someone buys).
alter table public.checkout_links add column if not exists stripe_product_id text;
