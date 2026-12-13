"use server";
import { createClient } from "@/lib/supabase/server";
import { cleanBoardHtml, cleanColor, cleanFlowHtml } from "@/lib/flow";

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

/* ── December 13: editing any chart (boards and Bubbl charts alike) ── */

const KINDS = new Set(["box", "ellipse", "sticky", "text", "image", "doc"]);
const SIDES = new Set(["top", "bottom", "left", "right"]);
const FONTS = new Set(["bangers", "graduate", "titan_one", "noto_sans", "arial"]);
const IMG = /^[a-z0-9_-]+\/[a-z0-9_.-]+$/i;
const n2 = (x: unknown) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 100) / 100);

export type SaveNode = { id: string; html: string; bg?: string | null; fg?: string | null; x: number; y: number; kind?: string | null; w?: number | null; h?: number | null; z?: number | null;
  font?: string | null; font_size?: number | null; align?: string | null; valign?: string | null; stroke?: string | null; stroke_w?: number | null; dash?: boolean | null; radius?: number | null; rotation?: number | null; img?: string | null };
export type SaveEdge = { id: string; from_id: string; to_id: string; label?: string | null; from_side?: string | null; to_side?: string | null; color?: string | null; width?: number | null; dash?: boolean | null; arrow?: string | null };

/** Add or change bubbles and arrows (whatever changed since the last save). */
export async function saveItems(chartId: string, nodes: SaveNode[], edges: SaveEdge[]) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  if (!UUID.test(chartId)) return { error: "Unknown chart" };
  const nr = nodes.filter((n) => UUID.test(n.id)).map((n) => {
    const kind = n.kind && KINDS.has(n.kind) ? n.kind : null;
    const html = kind === "doc" && String(n.html).startsWith("MD:") ? `MD:${String(n.html).slice(3).replace(/<[^>]*>/g, "").slice(0, 60000)}` : kind ? cleanBoardHtml(n.html) : cleanFlowHtml(n.html);
    return {
      id: n.id, chart_id: chartId, html, bg: n.bg === "transparent" ? null : cleanColor(n.bg), fg: cleanColor(n.fg), x: n2(n.x) ?? 0, y: n2(n.y) ?? 0, kind,
      w: n2(n.w), h: n2(n.h), z: Math.round(Number(n.z) || 0), font: n.font && FONTS.has(n.font) ? n.font : null, font_size: n2(n.font_size),
      align: n.align === "center" || n.align === "right" ? n.align : n.align === "left" ? "left" : null, valign: n.valign === "middle" || n.valign === "bottom" ? n.valign : n.valign === "top" ? "top" : null,
      stroke: cleanColor(n.stroke), stroke_w: n2(n.stroke_w), dash: !!n.dash, radius: n2(n.radius), rotation: n2(n.rotation), img: n.img && IMG.test(n.img) ? n.img : null,
    };
  });
  for (let i = 0; i < nr.length; i += 300) {
    const { error } = await db.from("flow_nodes").upsert(nr.slice(i, i + 300));
    if (error) return { error: missing(error.message) };
  }
  const er = edges.filter((e) => UUID.test(e.id) && UUID.test(e.from_id) && UUID.test(e.to_id)).map((e) => ({
    id: e.id, chart_id: chartId, from_id: e.from_id, to_id: e.to_id, label: e.label ? cleanBoardHtml(String(e.label)).slice(0, 2000) : null,
    from_side: e.from_side && SIDES.has(e.from_side) ? e.from_side : null, to_side: e.to_side && SIDES.has(e.to_side) ? e.to_side : null,
    color: cleanColor(e.color), width: n2(e.width), dash: !!e.dash, arrow: ["end", "start", "both", "none"].includes(String(e.arrow)) ? e.arrow : "end",
  }));
  for (let i = 0; i < er.length; i += 300) {
    const { error } = await db.from("flow_edges").upsert(er.slice(i, i + 300));
    if (error) return { error: missing(error.message) };
  }
  return { ok: true };
}

/** Remove bubbles (their arrows go too) and arrows. */
export async function deleteItems(chartId: string, nodeIds: string[], edgeIds: string[]) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const e = edgeIds.filter((i) => UUID.test(i)), n = nodeIds.filter((i) => UUID.test(i));
  if (e.length) { const { error } = await db.from("flow_edges").delete().eq("chart_id", chartId).in("id", e); if (error) return { error: missing(error.message) }; }
  if (n.length) { const { error } = await db.from("flow_nodes").delete().eq("chart_id", chartId).in("id", n); if (error) return { error: missing(error.message) }; }
  return { ok: true };
}
