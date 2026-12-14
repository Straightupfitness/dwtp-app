-- December 13 (Michael): his daily numbers, logged on his calendar (Plan → Schedule): assessment calls booked, calls
-- held, sales revenue (on top of what the checkout pages record by themselves) and content posted. They go into his
-- weekly report email (Sunday 8 am). Coach only.
create table if not exists public.kpi_daily (
  day date primary key,
  calls_booked integer check (calls_booked is null or calls_booked >= 0),
  calls_held integer check (calls_held is null or calls_held >= 0),
  other_revenue numeric check (other_revenue is null or other_revenue >= 0),
  content_posted integer check (content_posted is null or content_posted >= 0),
  note text,
  updated_at timestamptz not null default now()
);
alter table public.kpi_daily enable row level security;
drop policy if exists "coach only" on public.kpi_daily;
create policy "coach only" on public.kpi_daily for all using ((select public.is_coach())) with check ((select public.is_coach()));
