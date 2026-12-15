import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const PER = 50;
const STAGES = [["all", "Everyone"], ["subscriber", "Subscribers"], ["lead", "Leads"], ["client", "Clients"], ["unsub", "Unsubscribed"]] as const;
const BADGE: Record<string, string> = { subscriber: "bg-[#1f1f1f] text-[#cfcfcf]", lead: "bg-[#3a2a08] text-[#ffcc75]", client: "bg-[#14532d] text-[#bbf7d0]" };
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }) : "–");

/**
 * December 14 (Michael): everyone in one list: subscribers, leads and clients, each with one card. 50 at a time,
 * with search, so it stays quick at any size.
 */
export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; tag?: string; page?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") redirect("/today");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80), stage = sp.stage ?? "all", tag = (sp.tag ?? "").trim(), page = Math.max(1, Number(sp.page) || 1);

  let query = supabase.from("contacts").select("id, email, first_name, last_name, phone, stage, subscribed, tags, added_at, last_open_at", { count: "estimated" });
  if (stage === "unsub") query = query.eq("subscribed", false);
  else if (stage !== "all") query = query.eq("stage", stage);
  if (tag) query = query.contains("tags", [tag]);
  if (q) {
    const w = q.replace(/[%_,()]/g, " ").trim();
    const parts = w.split(/\s+/);
    query = parts.length > 1
      ? query.ilike("first_name", `${parts[0]}%`).ilike("last_name", `${parts.slice(1).join(" ")}%`)
      : query.or(`email.ilike.%${w}%,first_name.ilike.${w}%,last_name.ilike.${w}%,phone.ilike.%${w}%`);
  }
  const { data, count } = await query.order("stage", { ascending: true }).order("added_at", { ascending: false, nullsFirst: false }).range((page - 1) * PER, page * PER - 1);
  const rows = data ?? [];
  const href = (p: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const all = { q, stage, tag, page: 1, ...p };
    for (const [k, v] of Object.entries(all)) if (v && !(k === "stage" && v === "all") && !(k === "page" && v === 1)) u.set(k, String(v));
    return `/coach/contacts${u.size ? `?${u}` : ""}`;
  };

  return (
    <section className="mx-auto max-w-3xl space-y-4 pb-28">
      <header>
        <p className="text-xs uppercase tracking-[0.15em] text-accent"><Link href="/coach/training?email=1" className="underline">Admin</Link> · Email</p>
        <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase">Contacts</h1>
        <p className="text-sm text-dim">Everyone: subscribers, leads and clients. One card per person.</p>
      </header>
      <form className="flex gap-2" action="/coach/contacts">
        <input name="q" defaultValue={q} placeholder="Search name, email or phone" className="min-h-11 flex-1 rounded-xl border border-border bg-[#141414] px-3 text-[15px] text-white outline-none focus:border-accent" />
        {stage !== "all" && <input type="hidden" name="stage" value={stage} />}
        {tag && <input type="hidden" name="tag" value={tag} />}
        <button className="min-h-11 rounded-xl bg-accent px-4 font-semibold text-black">Search</button>
      </form>
      <div className="flex flex-wrap gap-2 text-[13px]">
        {STAGES.map(([k, label]) => <Link key={k} href={href({ stage: k })} className={`rounded-full border px-3 py-1 ${stage === k ? "border-accent text-accent" : "border-border"}`}>{label}</Link>)}
        {tag && <Link href={href({ tag: "" })} className="rounded-full bg-[#1f1f1f] px-3 py-1">tag: {tag} ✕</Link>}
      </div>
      <p className="text-[13px] text-dim">{count != null ? `${count.toLocaleString("en-US")} ${count === 1 ? "person" : "people"}` : ""}</p>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {rows.map((c) => (
          <Link key={c.id} href={`/coach/contacts/${c.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-[#141414]">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{[c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || "No name"}</p>
              <p className="truncate text-[13px] text-dim">{c.email ?? c.phone ?? "No email yet"}{!c.subscribed ? " · unsubscribed" : ""}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${BADGE[c.stage as string] ?? ""}`}>{c.stage as string}</span>
            <span className="hidden w-24 shrink-0 text-right text-[12px] text-dim sm:block">{date(c.added_at as string | null)}</span>
          </Link>
        ))}
        {!rows.length && <p className="px-3 py-6 text-center text-[14px] text-dim">Nobody matches.</p>}
      </div>
      <div className="flex justify-between text-[14px]">
        {page > 1 ? <Link href={href({ page: page - 1 })} className="text-accent underline">← Previous</Link> : <span />}
        {rows.length === PER ? <Link href={href({ page: page + 1 })} className="text-accent underline">Next →</Link> : <span />}
      </div>
    </section>
  );
}
