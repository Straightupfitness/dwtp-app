"use server";
import { createClient } from "@/lib/supabase/server";
import { cleanHtml } from "@/lib/outline";

/** December 12 (Michael): one bullet of his Workflowy. text keeps Workflowy's formatting (b, i, u, mark, a). */
export type OItem = { id: string; parent_id: string | null; text: string; note: string | null; position: number; done: boolean; collapsed: boolean };

async function coach() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveOutline(rows: OItem[]) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const clean = rows.filter((r) => UUID.test(r.id)).map((r) => ({
    id: r.id, parent_id: r.parent_id && UUID.test(r.parent_id) ? r.parent_id : null, text: cleanHtml(r.text),
    note: r.note ? String(r.note).slice(0, 20000) : null, position: Number.isFinite(Number(r.position)) ? Number(r.position) : 0,
    done: !!r.done, collapsed: !!r.collapsed, updated_at: new Date().toISOString(),
  }));
  if (!clean.length) return { ok: true };
  // Parents before children, so a new bullet's parent exists first.
  const byId = new Map(clean.map((r) => [r.id, r]));
  const depth = (r: (typeof clean)[number]) => { let d = 0, p = r.parent_id; while (p && byId.has(p) && d < 60) { d++; p = byId.get(p)!.parent_id; } return d; };
  clean.sort((a, b) => depth(a) - depth(b));
  for (let i = 0; i < clean.length; i += 500) {
    const { error } = await db.from("outline_items").upsert(clean.slice(i, i + 500));
    if (error) return { error: /does not exist|schema cache/i.test(error.message) ? "Run the Workflowy SQL (0064) in Supabase first." : error.message };
  }
  return { ok: true };
}

/** Delete bullets (everything under them goes too). */
export async function deleteOutline(ids: string[]) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const ok = ids.filter((i) => UUID.test(i));
  for (let i = 0; i < ok.length; i += 300) {
    const { error } = await db.from("outline_items").delete().in("id", ok.slice(i, i + 300));
    if (error) return { error: error.message };
  }
  return { ok: true };
}
