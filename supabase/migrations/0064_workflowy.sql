-- December 12 (Michael): his Workflowy, moved into the app as its own page (/coach/outline). Coach only.
-- text holds Workflowy's formatting: <b>, <i>, <u>, <mark>, <a href>. note is the line under a bullet (Shift+Enter).
create table if not exists public.outline_items (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.outline_items(id) on delete cascade,
  text text not null default '',
  note text,
  position double precision not null default 0,
  done boolean not null default false,
  collapsed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists outline_items_parent on public.outline_items (parent_id, position);
alter table public.outline_items enable row level security;
drop policy if exists "coach only" on public.outline_items;
create policy "coach only" on public.outline_items for all using (public.is_coach()) with check (public.is_coach());
select 'ok' as outline_ready;
