import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";

/** December 13: Plan → Flowcharts: the list of charts and everything on one of them (?c=id, else the first). */
export async function GET(req: Request) {
  const db = await coachDb();
  if (!db) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const c = new URL(req.url).searchParams.get("c");
  const { data: charts, error } = await db.from("flowcharts").select("*").order("position");
  if (error) return NextResponse.json({ error: "Run the flowcharts SQL file (0066) in Supabase to turn this on." });
  const chart = (charts ?? []).find((x) => x.id === c) ?? charts?.[0] ?? null;
  if (!chart) return NextResponse.json({ charts: [], chart: null, nodes: [], edges: [] });
  const [n, e] = await Promise.all([
    db.from("flow_nodes").select("*").eq("chart_id", chart.id).limit(5000),
    db.from("flow_edges").select("*").eq("chart_id", chart.id).limit(10000),
  ]);
  return NextResponse.json({ charts, chart, nodes: n.data ?? [], edges: e.data ?? [] });
}
