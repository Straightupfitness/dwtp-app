-- December 13 (Michael): flowcharts can now be free-form boards (his Miro board): boxes, circles, sticky notes, text,
-- pictures and docs with their own size, colors and fonts, and arrows that leave from a side and can carry a label.
-- Bubbl charts keep working as before (kind stays empty for their bubbles).
alter table public.flowcharts add column if not exists kind text;            -- null = Bubbl chart, 'board' = free-form
alter table public.flow_nodes add column if not exists kind text;            -- box | ellipse | sticky | text | image | doc
alter table public.flow_nodes add column if not exists w double precision;
alter table public.flow_nodes add column if not exists h double precision;
alter table public.flow_nodes add column if not exists z integer not null default 0;
alter table public.flow_nodes add column if not exists font text;
alter table public.flow_nodes add column if not exists font_size double precision;
alter table public.flow_nodes add column if not exists align text;
alter table public.flow_nodes add column if not exists valign text;
alter table public.flow_nodes add column if not exists stroke text;
alter table public.flow_nodes add column if not exists stroke_w double precision;
alter table public.flow_nodes add column if not exists dash boolean not null default false;
alter table public.flow_nodes add column if not exists radius double precision;
alter table public.flow_nodes add column if not exists rotation double precision;
alter table public.flow_nodes add column if not exists img text;             -- path in the private "flow" storage bucket
alter table public.flow_edges add column if not exists label text;
alter table public.flow_edges add column if not exists from_side text;
alter table public.flow_edges add column if not exists to_side text;
alter table public.flow_edges add column if not exists color text;
alter table public.flow_edges add column if not exists width double precision;
alter table public.flow_edges add column if not exists dash boolean not null default false;
alter table public.flow_edges add column if not exists arrow text;           -- end | start | both | none

-- Pictures on the boards: a private bucket only the coach can read and write.
insert into storage.buckets (id, name, public) values ('flow', 'flow', false) on conflict (id) do nothing;
drop policy if exists "flow coach read" on storage.objects;
drop policy if exists "flow coach write" on storage.objects;
drop policy if exists "flow coach update" on storage.objects;
drop policy if exists "flow coach delete" on storage.objects;
create policy "flow coach read" on storage.objects for select using (bucket_id = 'flow' and public.is_coach());
create policy "flow coach write" on storage.objects for insert with check (bucket_id = 'flow' and public.is_coach());
create policy "flow coach update" on storage.objects for update using (bucket_id = 'flow' and public.is_coach());
create policy "flow coach delete" on storage.objects for delete using (bucket_id = 'flow' and public.is_coach());
select 'ok' as flow_boards_ready;
