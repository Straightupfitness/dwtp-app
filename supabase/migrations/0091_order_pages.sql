-- January 1, 2027 (Michael): order pages with add-ons (order bumps), hosted in the app instead of Go High Level.
-- page: the order page's words and look (and, for an add-on, the words shown next to its checkbox).
-- bump_ids on an offer: the add-ons offered on its page. bump_ids on an order: the add-ons she ticked.
alter table public.checkout_links add column if not exists page jsonb;
alter table public.checkout_links add column if not exists bump_ids uuid[] not null default '{}';
alter table public.checkout_orders add column if not exists bump_ids uuid[] not null default '{}';
