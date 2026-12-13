import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";

/** December 13: Plan → Schedule's data (plan items and calendar events), loaded when he opens that section. */
export async function GET() {
  const db = await coachDb();
  if (!db) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const [it, ev0] = await Promise.all([
    db.from("kpi_items").select("id, kind, parent_id, text, note, quadrant, position, done, collapsed, sched_at, sched_minutes").order("position"),
    db.from("kpi_events").select("id, title, kind, weekday, month, day, start_min, minutes, icon, note, on_date, remind_min").order("start_min", { nullsFirst: true }),
  ]);
  if (it.error) return NextResponse.json({ error: "Run the 32 KPI planner SQL file in Supabase to turn on the planner." });
  return NextResponse.json({ items: it.data ?? [], events: ev0.error ? [] : ev0.data ?? [] });
}
