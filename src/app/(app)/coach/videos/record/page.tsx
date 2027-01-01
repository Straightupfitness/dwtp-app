import { createClient } from "@/lib/supabase/server";
import { loadVideos } from "@/lib/videos";
import { MEDAL_SCRIPTS } from "@/lib/medal-scripts";
import { HH_SCRIPTS } from "@/lib/hh-scripts";
import type { Script } from "@/lib/medal-scripts";
import Teleprompter from "./Teleprompter";

const SETS: Record<string, { label: string; scripts: Record<string, Script> }> = { med: { label: "Medals", scripts: MEDAL_SCRIPTS }, hh: { label: "Habits & Homework", scripts: HH_SCRIPTS }, lto: { label: "Low-ticket", scripts: {} }, pp: { label: "Personal pages", scripts: {} } };

/** December 16: the low-ticket product scripts live in the database (lto_items), not in this public repo. */
async function ltoScripts(supabase: Awaited<ReturnType<typeof createClient>>): Promise<Record<string, Script>> {
  const [{ data: items }, { data: products }] = await Promise.all([
    supabase.from("lto_items").select("code, title, body, product_id, position").not("code", "is", null).not("body", "is", null),
    supabase.from("lto_products").select("id, name, position"),
  ]);
  const pos = new Map((products ?? []).map((p) => [p.id, p]));
  const out: Record<string, Script> = {};
  for (const i of [...(items ?? [])].sort((a, b) => (pos.get(a.product_id)?.position ?? 0) - (pos.get(b.product_id)?.position ?? 0) || a.position - b.position)) {
    if (i.code && i.body && !out[i.code]) out[i.code] = { circle: pos.get(i.product_id)?.name ?? "Low-ticket", medal: i.title, text: i.body };
  }
  return out;
}

/** December 31: the personal checkout pages ("Hi John!"): their scripts live in checkout_pages, keyed by page slug. */
async function pageScripts(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase.from("checkout_pages").select("*").order("created_at");
  const scripts: Record<string, Script> = {}, ids: Record<string, string> = {}, done: string[] = [];
  for (const p of data ?? []) {
    scripts[p.slug] = { circle: p.full_name || p.first_name, medal: `Hi ${p.first_name}!`, text: p.script || "No script yet. Add one under Admin → Offers → Personal pages → Edit." };
    ids[p.slug] = p.id;
    if (p.video_path) done.push(p.slug);
  }
  return { scripts, ids, done };
}

/**
 * Coach → Videos → Record (November 21): Michael's laptop as a teleprompter. The script scrolls at the top of the
 * screen, right under the webcam, while it records; then one tap uploads it to its medal. November 26: the Habits &
 * Homework scripts (HH-05 … HH-26) as a second set (?set=hh), and a Prompter view for his Elgato Prompter.
 */
export default async function RecordPage({ searchParams }: { searchParams: Promise<{ code?: string; set?: string }> }) {
  const supabase = await createClient();
  const have = await loadVideos(supabase);
  const sp = await searchParams;
  if (sp.set === "pp") {
    const { scripts, ids, done } = await pageScripts(supabase);
    const codes = Object.keys(scripts);
    if (!codes.length) return <p className="p-4 text-sm text-dim">No personal pages yet.</p>;
    const start = sp.code && scripts[sp.code] ? sp.code : codes.find((c) => !done.includes(c)) ?? codes[0];
    return <Teleprompter key="pp" scripts={scripts} uploaded={done} start={start} set="pp" pages={ids}
      sets={Object.entries(SETS).map(([key, v]) => ({ key, label: v.label }))} />;
  }
  const lto = sp.set === "lto" || /^(BM|PB|NN|BN)-/.test(sp.code ?? "");
  const set = lto ? "lto" : sp.set === "hh" || sp.code?.startsWith("HH-") ? "hh" : "med";
  const scripts = lto ? await ltoScripts(supabase) : SETS[set].scripts;
  const codes = Object.keys(scripts);
  if (!codes.length) return <p className="p-4 text-sm text-dim">No scripts here yet.</p>;
  const start = sp.code && scripts[sp.code] ? sp.code : codes.find((c) => !have.has(c)) ?? codes[0];
  return <Teleprompter key={set} scripts={scripts} uploaded={codes.filter((c) => have.has(c))} start={start} set={set}
    sets={Object.entries(SETS).map(([key, v]) => ({ key, label: v.label }))} />;
}
