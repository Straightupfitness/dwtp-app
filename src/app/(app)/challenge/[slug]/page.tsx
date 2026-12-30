import Link from "next/link";
import { notFound } from "next/navigation";
import BonusVideo from "@/components/BonusVideo";
import { createClient } from "@/lib/supabase/server";
import { loadVideos } from "@/lib/videos";
import { loadChallenge } from "@/lib/challenge";

const display = "font-[family-name:var(--font-display)] uppercase";

/** December 30 (Michael): a bump or bonus she bought, everything open at once, in his order. */
export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [c, videos] = await Promise.all([loadChallenge(supabase, user!.id), loadVideos(supabase)]);
  const p = c?.products.find((x) => x.slug === slug && x.role !== "front");
  if (!p) notFound();
  const items = c!.items.filter((i) => i.product_id === p.id);
  const rids = items.map((i) => i.recipe_id).filter((x): x is number => !!x);
  const { data: recipes } = rids.length ? await supabase.from("recipes").select("id, name, calories, protein_g").in("id", rids) : { data: [] };
  const seenAudio = new Set<string>();
  return (
    <section className="space-y-4">
      <Link href="/challenge" className="inline-flex min-h-11 items-center text-sm text-dim">← The Blinking Method</Link>
      <header>
        <p className="text-[11px] uppercase tracking-[0.15em] text-accent">{p.role === "bonus" ? "Bonus" : "Yours"}</p>
        <h1 className={`${display} mt-1 text-[28px] font-semibold leading-tight`}>{p.name}</h1>
        {p.blurb && <p className="mt-1 text-[15px] text-[#cfcfcf]">{p.blurb}</p>}
      </header>
      {items.map((i, n) => {
        const head = i.section && i.section !== items[n - 1]?.section ? <p key={`s${i.id}`} className="pt-2 text-[12px] font-semibold uppercase tracking-[0.15em] text-accent">{i.section}</p> : null;
        if (i.kind === "recipe") {
          const r = (recipes ?? []).find((x) => x.id === i.recipe_id);
          return <div key={i.id}>{head}<Link href={`/food/recipes/${i.recipe_id}`} className="flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-card p-3">
            <span className="flex-1"><b className="block">{r?.name ?? i.title}</b>{r && <span className="text-[13px] text-dim">{Math.round(Number(r.calories))} calories · {Math.round(Number(r.protein_g))} g protein</span>}</span><span className="text-dim">›</span>
          </Link></div>;
        }
        if (i.kind === "audio" && i.code) {
          if (seenAudio.has(i.code)) return null;   // the same audio listed twice (a "press play" quick win and its module)
          seenAudio.add(i.code);
          const a = videos.get(i.code);
          return <div key={i.id} className="space-y-2 rounded-[18px] border border-border bg-card p-4">{head}<b className="block">{i.title}</b>
            {a ? <audio src={a.url} controls preload="none" className="w-full" /> : <p className="text-[13px] text-dim">Coming soon</p>}</div>;
        }
        return (
          <article key={i.id} className="space-y-2 rounded-[18px] border border-border bg-card p-4">
            {head}
            <h2 className={`${display} text-[20px] font-semibold leading-tight`}>{i.title}</h2>
            {i.kind === "video" && i.code && <BonusVideo v={`code:${i.code}`} videos={videos} />}
            {(i.kind === "sheet" || i.kind === "text") && (i.body?.trim()
              ? <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#d8d8d8]">{i.body}</p>
              : <p className="text-[13px] text-dim">Coming soon</p>)}
          </article>
        );
      })}
    </section>
  );
}
