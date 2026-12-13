import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SmoothDrawers from "@/components/SmoothDrawers";
import PlanTabs from "@/components/PlanTabs";
import PlanView from "./PlanView";
import type { CalEvent, PlanItem } from "../kpis/items";

export const dynamic = "force-dynamic";

/**
 * December 13 (Michael): the Plan tab, between KPIs and Leads. KPIs shows his numbers; Plan is where he plans:
 * plan of attack, calendar and Eisenhower matrix here, Workflowy one tap away.
 */
export default async function PlanPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/today");
  const it = await supabase.from("kpi_items").select("id, kind, parent_id, text, note, quadrant, position, done, collapsed, sched_at, sched_minutes").order("position");
  // Before the scheduler SQL (36), read the planner without its scheduling columns; before SQL 41, events without dates.
  const items = it.error ? await supabase.from("kpi_items").select("id, kind, parent_id, text, note, quadrant, position, done, collapsed").order("position") : it;
  let ev = await supabase.from("kpi_events").select("id, title, kind, weekday, month, day, start_min, minutes, icon, note, on_date, remind_min").order("start_min", { nullsFirst: true });
  if (ev.error) ev = await supabase.from("kpi_events").select("id, title, kind, weekday, month, day, start_min, minutes, icon, note").order("start_min", { nullsFirst: true }) as typeof ev;
  return (
    <section className="mx-auto max-w-6xl space-y-3.5 pb-28">
      <header className="space-y-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.15em] text-accent">Your week</p>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-[30px] font-semibold uppercase leading-none">Plan</h1>
        </div>
        <PlanTabs />
      </header>
      {items.error ? <p className="rounded-xl border border-[#3a2f12] bg-[#1a150a] p-3 text-[14px] text-[#e7d3a8]">Run the 32 KPI planner SQL file in Supabase to turn on the planner.</p>
        : <PlanView items={(items.data ?? []) as PlanItem[]} events={(ev.error ? [] : ev.data ?? []) as CalEvent[]} />}
      <SmoothDrawers />
    </section>
  );
}
