-- December 13: "coach only" checks once per request instead of once per row (16,000+ Workflowy bullets made every
-- read slow). Supabase's own advice: wrap the check in (select ...).
drop policy if exists "coach only" on public.outline_items;
create policy "coach only" on public.outline_items for all using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach only" on public.flowcharts;
create policy "coach only" on public.flowcharts for all using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach only" on public.flow_nodes;
create policy "coach only" on public.flow_nodes for all using ((select public.is_coach())) with check ((select public.is_coach()));
drop policy if exists "coach only" on public.flow_edges;
create policy "coach only" on public.flow_edges for all using ((select public.is_coach())) with check ((select public.is_coach()));
select 'ok' as policies_ready;
