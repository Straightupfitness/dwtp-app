import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";
import { laNow } from "@/lib/pay";

/**
 * December 13: Plan → Schedule's data (plan items and calendar events), loaded when he opens that section.
 * Also his daily numbers and each day's checkout-page sales (in dollars, by Los Angeles date).
 */
export async function GET() {
  const db = await coachDb();
  if (!db) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString();
  const [it, ev0, daily, orders] = await Promise.all([
    db.from("kpi_items").select("id, kind, parent_id, text, note, quadrant, position, done, collapsed, sched_at, sched_minutes, color").order("position"),
    db.from("kpi_events").select("id, title, kind, weekday, month, day, start_min, minutes, icon, note, on_date, remind_min").order("start_min", { nullsFirst: true }),
    db.from("kpi_daily").select("day, calls_booked, calls_held, other_revenue, content_posted, note").gte("day", since.slice(0, 10)),
    db.from("checkout_orders").select("amount_cents, paid_at").eq("status", "paid").gte("paid_at", since),
  ]);
  if (it.error) return NextResponse.json({ error: "Run the 32 KPI planner SQL file in Supabase to turn on the planner." });
  const sales: Record<string, number> = {};
  for (const o of orders.data ?? []) {
    if (!o.paid_at) continue;
    const d = laNow(new Date(o.paid_at as string)).date;
    sales[d] = (sales[d] ?? 0) + (o.amount_cents as number) / 100;
  }
  return NextResponse.json({ items: it.data ?? [], events: ev0.error ? [] : ev0.data ?? [], daily: daily.error ? [] : daily.data ?? [], sales });
}
