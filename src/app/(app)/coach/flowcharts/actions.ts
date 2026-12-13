"use server";
import { createClient } from "@/lib/supabase/server";
import { cleanColor, cleanFlowHtml } from "@/lib/flow";

async function coach() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missing = (m: string) => (/does not exist|schema cache/i.test(m) ? "Run the flowcharts SQL (0066) in Supabase first." : m);
const num = (x: unknown) => (Number.isFinite(Number(x)) ? Math.round(Number(x)) : 0);

type InNode = { id: string; html: string; bg: string | null; fg: string | null; x: number; y: number };

/** December 13: bring in one Bubbl.us map as a new chart (bubbles laid out on his side first). */
export async function importChart(name: string, source: string, nodes: InNode[], edges: { from: string; to: string }[]) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const { data: last } = await db.from("flowcharts").select("position").order("position", { ascending: false }).limit(1);
  const { data: chart, error } = await db.from("flowcharts")
    .insert({ name: String(name).trim().slice(0, 200) || "Flowchart", source: String(source).slice(0, 300) || null, position: (last?.[0]?.position ?? 0) + 1 })
    .select("id").single();
  if (error || !chart) return { error: missing(error?.message ?? "Couldn't make the chart.") };
  const ok = new Set<string>();
  const rows = nodes.filter((n) => UUID.test(n.id)).map((n) => { ok.add(n.id); return { id: n.id, chart_id: chart.id, html: cleanFlowHtml(n.html), bg: cleanColor(n.bg), fg: cleanColor(n.fg), x: num(n.x), y: num(n.y) }; });
  for (let i = 0; i < rows.length; i += 500) {
    const { error: e } = await db.from("flow_nodes").insert(rows.slice(i, i + 500));
    if (e) { await db.from("flowcharts").delete().eq("id", chart.id); return { error: missing(e.message) }; }
  }
  const er = edges.filter((e) => ok.has(e.from) && ok.has(e.to)).map((e) => ({ chart_id: chart.id, from_id: e.from, to_id: e.to }));
  for (let i = 0; i < er.length; i += 500) {
    const { error: e } = await db.from("flow_edges").insert(er.slice(i, i + 500));
    if (e) { await db.from("flowcharts").delete().eq("id", chart.id); return { error: missing(e.message) }; }
  }
  return { ok: true, id: chart.id as string };
}

/** Where bubbles sit after he drags them (or tidies the chart up). */
export async function moveNodes(chartId: string, moves: { id: string; x: number; y: number }[]) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  if (!UUID.test(chartId)) return { error: "Unknown chart" };
  const rows = moves.filter((m) => UUID.test(m.id)).map((m) => ({ id: m.id, chart_id: chartId, x: num(m.x), y: num(m.y) }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("flow_nodes").upsert(rows.slice(i, i + 500), { onConflict: "id" });
    if (error) return { error: missing(error.message) };
  }
  return { ok: true };
}

export async function renameChart(id: string, name: string) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const { error } = await db.from("flowcharts").update({ name: String(name).trim().slice(0, 200) || "Flowchart" }).eq("id", id);
  return error ? { error: missing(error.message) } : { ok: true };
}

export async function deleteChart(id: string) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const { error } = await db.from("flowcharts").delete().eq("id", id);
  return error ? { error: missing(error.message) } : { ok: true };
}
