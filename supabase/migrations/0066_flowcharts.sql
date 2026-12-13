-- December 13 (Michael): his flowcharts (imported from Bubbl.us, later his own), on the Plan tab. Coach only.
-- A chart has bubbles (nodes) and arrows (edges). html keeps simple formatting: b, i, u, br, ul/li, a href.
create table if not exists public.flowcharts (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Flowchart',
  source text,
  position double precision not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.flow_nodes (
  id uuid primary key default gen_random_uuid(),
  chart_id uuid not null references public.flowcharts(id) on delete cascade,
  html text not null default '',
  bg text,
  fg text,
  x double precision not null default 0,
  y double precision not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.flow_edges (
  id uuid primary key default gen_random_uuid(),
  chart_id uuid not null references public.flowcharts(id) on delete cascade,
  from_id uuid not null references public.flow_nodes(id) on delete cascade,
  to_id uuid not null references public.flow_nodes(id) on delete cascade
);
create index if not exists flow_nodes_chart on public.flow_nodes (chart_id);
create index if not exists flow_edges_chart on public.flow_edges (chart_id);
alter table public.flowcharts enable row level security;
alter table public.flow_nodes enable row level security;
alter table public.flow_edges enable row level security;
drop policy if exists "coach only" on public.flowcharts;
drop policy if exists "coach only" on public.flow_nodes;
drop policy if exists "coach only" on public.flow_edges;
create policy "coach only" on public.flowcharts for all using (public.is_coach()) with check (public.is_coach());
create policy "coach only" on public.flow_nodes for all using (public.is_coach()) with check (public.is_coach());
create policy "coach only" on public.flow_edges for all using (public.is_coach()) with check (public.is_coach());
select 'ok' as flowcharts_ready;
