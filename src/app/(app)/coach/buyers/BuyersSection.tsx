import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CHALLENGE_SLUG, openDay } from "@/lib/challenge";
import { BuyerTools, GrantForm, KickoffForm, OfferProduct } from "./BuyerForms";

/**
 * December 30 (Michael): his morning review of Blinking Method buyers (Plan of Attack, section 10): every active
 * buyer on one screen, her day, her sleep scores and her latest reply, with her chat one tap away. Plus giving
 * access by hand, the Kickoff Call link, and which checkout page gives which product.
 */
export default async function BuyersSection() {
  const supabase = await createClient();
  const [{ data: products }, { data: access }, { data: links }, { data: zoom }] = await Promise.all([
    supabase.from("lto_products").select("id, slug, name, role").order("position"),
    supabase.from("lto_access").select("user_id, product_id, started_at").order("started_at", { ascending: false }),
    supabase.from("checkout_links").select("id, name, slug, active, lto_product_id").order("created_at", { ascending: false }),
    supabase.from("program_settings").select("value").eq("key", "kickoff_zoom_url").maybeSingle(),
  ]);
  const front = (products ?? []).find((p) => p.slug === CHALLENGE_SLUG);
  const buyers = (access ?? []).filter((a) => a.product_id === front?.id);
  const ids = [...new Set((access ?? []).map((a) => a.user_id as string))];
  const [{ data: people }, { data: days }] = ids.length
    ? await Promise.all([
        supabase.from("profiles").select("id, full_name, email, timezone, role, is_demo").in("id", ids),
        supabase.from("lto_days").select("user_id, day, sleep_score, reply, reply_photo, replied_at").in("user_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const sellable = (products ?? []).filter((p) => p.role !== "bonus");
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        {!buyers.length && <p className="text-[14px] text-dim">No buyers yet. When someone buys on a page set to the Blinking Method (below), she shows up here.</p>}
        {buyers.map((b) => {
          const p = (people ?? []).find((x) => x.id === b.user_id);
          const tz = (p?.timezone as string | null) ?? "America/Los_Angeles";
          const d = openDay(b.started_at as string, tz);
          const mine = (days ?? []).filter((x) => x.user_id === b.user_id);
          const last = mine.filter((x) => x.replied_at).sort((a, z) => String(z.replied_at).localeCompare(String(a.replied_at)))[0];
          const extras = (access ?? []).filter((a) => a.user_id === b.user_id && a.product_id !== front?.id).map((a) => (products ?? []).find((x) => x.id === a.product_id)?.name).filter(Boolean);
          return (
            <div key={b.user_id} className="space-y-2 rounded-2xl border border-border bg-[#101010] p-3.5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <b className="text-[16px]">{p?.full_name ?? p?.email ?? "Buyer"}</b>
                <span className="text-[13px] text-accent">{d === 0 ? "Start here" : `Day ${d} of 7`}</span>
                {p?.is_demo && <span className="rounded-full bg-[#7c3aed] px-2 py-0.5 text-[11px] text-white">demo</span>}
                {p?.role === "client" && <span className="text-[12px] text-dim">(a client)</span>}
                {extras.length > 0 && <span className="text-[12px] text-dim">+ {extras.join(", ")}</span>}
              </div>
              <div className="flex items-end gap-1" aria-label="Sleep scores">
                {Array.from({ length: 8 }, (_, n) => {
                  const s = mine.find((x) => x.day === n)?.sleep_score ?? null;
                  return <span key={n} className="flex w-7 flex-col items-center gap-0.5"><span className={`grid size-7 place-items-center rounded-md text-[12px] font-semibold tabular-nums ${s === null ? "bg-[#1e1e1e] text-dim" : s >= 7 ? "bg-[#1f4d34] text-[#7ee2a8]" : s >= 4 ? "bg-[#4d3b1f] text-accent" : "bg-[#4d1f1f] text-[#ff8a80]"}`}>{s ?? "·"}</span><span className="text-[10px] text-dim">{n}</span></span>;
                })}
              </div>
              {last && <p className="whitespace-pre-wrap text-[14px] leading-snug text-[#d8d8d8]"><span className="text-dim">Day {last.day}: </span>{last.reply ?? "(photo)"}</p>}
              <div className="flex flex-wrap items-center gap-4 text-[13px]">
                <Link href={`/coach/inbox/${b.user_id}`} className="font-semibold text-accent">Reply in her chat</Link>
                <a href={`/coach/view-as/${b.user_id}`} className="font-semibold text-dim hover:text-text">See her app</a>
                <BuyerTools userId={b.user_id as string} productId={front!.id} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="space-y-2">
        <p className="text-[12px] font-semibold uppercase tracking-[0.15em] text-accent">Give access by hand</p>
        <GrantForm products={(products ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))} />
      </div>
      <div className="space-y-2">
        <p className="text-[12px] font-semibold uppercase tracking-[0.15em] text-accent">Kickoff Call</p>
        <KickoffForm url={(zoom?.value as string | undefined) ?? ""} />
      </div>
      <div className="space-y-2">
        <p className="text-[12px] font-semibold uppercase tracking-[0.15em] text-accent">What each checkout page gives</p>
        {(links ?? []).filter((l) => l.active).map((l) => (
          <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-1.5 text-[14px]">
            <span>{l.name} <span className="text-dim">/buy/{l.slug}</span></span>
            <OfferProduct linkId={l.id as string} value={(l.lto_product_id as string | null) ?? ""} products={sellable.map((p) => ({ id: p.id as string, name: p.name as string }))} />
          </div>
        ))}
      </div>
    </div>
  );
}
