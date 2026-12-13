-- December 13 (Michael): "Pays per month" can now be blank or 0, and they mean different things.
-- Blank = paid in full is spread over the weeks paid for (as before). 0 = count $0 a month for this client.
alter table public.kpi_clients alter column monthly drop not null;
alter table public.kpi_clients alter column monthly set default null;
update public.kpi_clients set monthly = null where monthly = 0;
