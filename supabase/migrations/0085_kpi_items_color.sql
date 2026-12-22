-- December 22 (Michael): a highlight color for a planner bullet (Plan of attack, matrix, projects).
alter table public.kpi_items add column if not exists color text
  check (color is null or color in ('yellow','green','blue','red','purple','orange'));
