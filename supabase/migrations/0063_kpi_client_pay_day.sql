-- SQL 42 (November 29, Michael): the day of the month each client's payment goes through, shown on the KPIs page
-- next to what they pay, and sortable.
alter table public.kpi_clients add column if not exists pay_day int check (pay_day between 1 and 31);
