import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

/**
 * December 16 (Michael): Fast Track step 1.10. The shells of his low-ticket products: every video, audio, recipe and
 * sheet each product needs, in order, and whether it's there yet. Videos and audios land here by their code when he
 * drops them into Coach → Videos. The outlines live in the database (lto_products, lto_items), not in this repo.
 */
type Product = { id: string; name: string; role: string; price_cents: number | null; blurb: string | null; due_on: string | null };
type Item = { id: string; product_id: string; section: string | null; title: string; kind: string; code: string | null; recipe_id: number | null; unlock_day: number | null; body: string | null; note: string | null };

const ROLE: Record<string, string> = { front: "Front end", bump: "Order bump", bonus: "Free bonus" };
const KIND: Record<string, string> = { video: "Video", audio: "Audio", recipe: "Recipe", sheet: "Sheet", text: "Text" };

function dueLabel(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export default async function ProductsSection() {
  const supabase = await createClient();
  const [{ data: products, error }, { data: items }] = await Promise.all([
    supabase.from("lto_products").select("id, name, role, price_cents, blurb, due_on").order("position"),
    supabase.from("lto_items").select("id, product_id, section, title, kind, code, recipe_id, unlock_day, body, note").order("position"),
  ]);
  if (error) return <p className="rounded-xl border border-[#3a3020] bg-[#161310] p-3 text-sm text-[#d9c9a8]">Run SQL 84 (low-ticket products) in Supabase first.</p>;
  const list = (items ?? []) as Item[];
  const codes = [...new Set(list.map((i) => i.code).filter((c): c is string => !!c))];
  const recipeIds = [...new Set(list.map((i) => i.recipe_id).filter((r): r is number => r != null))];
  const [{ data: vids }, { data: recipes }] = await Promise.all([
    codes.length ? supabase.from("program_videos").select("code").in("code", codes) : Promise.resolve({ data: [] as { code: string }[] }),
    recipeIds.length ? supabase.from("recipes").select("id, calories, protein_g, has_video").in("id", recipeIds) : Promise.resolve({ data: [] as { id: number; calories: number | null; protein_g: number | null; has_video: boolean | null }[] }),
  ]);
  const have = new Set((vids ?? []).map((v) => v.code));
  const rec = new Map((recipes ?? []).map((r) => [r.id, r]));
  const ready = (i: Item) => (i.kind === "video" || i.kind === "audio" ? !!i.code && have.has(i.code) : i.kind === "recipe" ? !!i.recipe_id && rec.has(i.recipe_id) : !!i.body?.trim());

  return (
    <div className="space-y-3">
      <p className="text-sm text-dim">
        Each product&apos;s pieces in order. Name each file by its code (like BM-01.mp4, or NN-07.m4a for an audio) and drop them in{" "}
        <Link href="/coach/videos" className="font-semibold text-accent">Videos</Link>. They turn green here. Only you can see these for now.
      </p>
      <Link href="/coach/videos/record?set=lto" className="flex min-h-12 items-center justify-between rounded-2xl border border-border px-4 py-3 hover:border-accent">
        <span><span className="block text-[16px] font-semibold">🎬 Record with the teleprompter</span><span className="block text-[13px] text-dim">Every script, ready on your laptop or Elgato Prompter</span></span>
        <span className="text-accent" aria-hidden>›</span>
      </Link>
      {(products as Product[] | null ?? []).map((p) => {
        const mine = list.filter((i) => i.product_id === p.id);
        const done = mine.filter(ready).length;
        const heads = mine.map((i, n) => (i.section && i.section !== mine[n - 1]?.section ? i.section : null));
        return (
          <details key={p.id} className="rounded-2xl border border-border bg-card">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="block text-[11px] uppercase tracking-[0.12em] text-accent">{ROLE[p.role] ?? p.role}{p.price_cents != null ? ` · $${p.price_cents / 100}` : " · free"}</span>
                <span className="block text-[16px] font-semibold">{p.name}</span>
                {p.due_on && <span className="block text-[12px] text-dim">Due {dueLabel(p.due_on)}</span>}
              </span>
              <span className={`shrink-0 text-sm font-semibold ${done === mine.length && mine.length ? "text-[#7ee2a8]" : "text-dim"}`}>{done}/{mine.length}</span>
            </summary>
            {p.blurb && <p className="px-4 pb-2 text-[13px] italic text-[#cfcfcf]">{p.blurb}</p>}
            <ol className="divide-y divide-border border-t border-border">
              {mine.map((i, n) => {
                const ok = ready(i);
                const r = i.recipe_id != null ? rec.get(i.recipe_id) : undefined;
                return (
                  <li key={i.id}>
                    {heads[n] && <p className="bg-[#141414] px-4 py-1.5 text-[11px] uppercase tracking-[0.12em] text-accent">{heads[n]}</p>}
                    <div className="flex items-start gap-3 px-4 py-2.5">
                      <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[12px] ${ok ? "bg-[#14532d] text-[#7ee2a8]" : "border border-border text-dim"}`} aria-label={ok ? "Ready" : "Not yet"}>{ok ? "✓" : ""}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px]">{i.unlock_day != null && <span className="text-dim">Day {i.unlock_day} · </span>}{i.title}</span>
                        <span className="block text-[12px] text-dim">
                          {KIND[i.kind] ?? i.kind}
                          {i.code && <> · <b className={ok ? "text-[#7ee2a8]" : "text-[#d9c9a8]"}>{i.code}</b></>}
                          {r && <> · {Math.round(r.calories ?? 0)} cal · {Math.round(r.protein_g ?? 0)} g protein · {r.has_video ? "clip ready" : "no clip"}</>}
                          {!ok && (i.kind === "sheet" || i.kind === "text") && " · to write"}
                        </span>
                        {i.note && !ok && <span className="mt-0.5 block text-[12px] text-[#9a9a9a]">{i.note}</span>}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </details>
        );
      })}
    </div>
  );
}
