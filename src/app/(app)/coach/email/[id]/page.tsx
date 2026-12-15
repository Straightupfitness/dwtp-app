import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const PER = 100;
const SHOW = [["all", "Everyone"], ["opened", "Opened"], ["not", "Didn't open"], ["clicked", "Clicked"], ["failed", "Didn't get it"]] as const;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }) : "");

type Row = { contact_id: string; status: string; opened_at: string | null; clicked_at: string | null; failed_reason: string | null;
  contacts: { first_name: string | null; last_name: string | null; email: string | null } };

/** December 15 (Michael): who got one email, who opened it, who clicked, and who didn't get it (and why). */
export default async function BroadcastPeople({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string; page?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") redirect("/today");
  const { id } = await params;
  const sp = await searchParams;
  const show = sp.show ?? "all", page = Math.max(1, Number(sp.page) || 1);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = adminClient();
  const { data: b } = await db.from("email_broadcasts").select("id, subject, sent_at, include_tags").eq("id", id).maybeSingle();
  if (!b) notFound();

  let q = db.from("email_sends").select("contact_id, status, opened_at, clicked_at, failed_reason, contacts!inner(first_name, last_name, email)", { count: "exact" }).eq("broadcast_id", id);
  if (show === "opened") q = q.not("opened_at", "is", null);
  if (show === "not") q = q.is("opened_at", null).neq("status", "failed");
  if (show === "clicked") q = q.not("clicked_at", "is", null);
  if (show === "failed") q = q.eq("status", "failed");
  const { data, count } = await q.order("opened_at", { ascending: false, nullsFirst: false }).order("contact_id").range((page - 1) * PER, page * PER - 1);
  const rows = (data ?? []) as unknown as Row[];
  const href = (p: { show?: string; page?: number }) => {
    const u = new URLSearchParams();
    const s = p.show ?? show, pg = p.page ?? 1;
    if (s !== "all") u.set("show", s);
    if (pg > 1) u.set("page", String(pg));
    return `/coach/email/${id}${u.size ? `?${u}` : ""}`;
  };

  return (
    <section className="mx-auto max-w-3xl space-y-4 pb-28">
      <header>
        <p className="text-xs uppercase tracking-[0.15em] text-accent"><Link href="/coach/training?email=1" className="underline">Admin · Email</Link></p>
        <h1 className="font-[family-name:var(--font-display)] text-2xl uppercase">{b.subject || "(no subject)"}</h1>
        <p className="text-[13px] text-dim">{b.sent_at ? `Sent ${when(b.sent_at as string)}` : "Not sent yet"}</p>
      </header>
      <div className="flex flex-wrap gap-2 text-[13px]">
        {SHOW.map(([k, label]) => <Link key={k} href={href({ show: k })} className={`rounded-full border px-3 py-1 ${show === k ? "border-accent text-accent" : "border-border"}`}>{label}</Link>)}
      </div>
      <p className="text-[13px] text-dim">{count ?? 0} {count === 1 ? "person" : "people"}</p>
      <div className="divide-y divide-border rounded-2xl border border-border">
        {rows.map((r) => {
          const name = `${r.contacts.first_name ?? ""} ${r.contacts.last_name ?? ""}`.trim() || r.contacts.email || "(no name)";
          return (
            <Link key={r.contact_id} href={`/coach/contacts/${r.contact_id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-[#141414]">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{name}</span>
                <span className="block truncate text-[12px] text-dim">
                  {r.status === "failed" ? `Didn't get it: ${r.failed_reason ?? ""}` : r.clicked_at ? `Opened ${when(r.opened_at ?? r.clicked_at)} · clicked ${when(r.clicked_at)}` : r.opened_at ? `Opened ${when(r.opened_at)}` : r.status === "delivered" ? "Delivered, not opened yet" : "Sent"}
                </span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${r.status === "failed" ? "bg-[#3b1111] text-[#ffb4b4]" : r.clicked_at ? "bg-[#3a2a08] text-[#ffcc75]" : r.opened_at ? "bg-[#14532d] text-[#bbf7d0]" : "bg-[#1f1f1f] text-[#cfcfcf]"}`}>
                {r.status === "failed" ? "Failed" : r.clicked_at ? "Clicked" : r.opened_at ? "Opened" : "Not yet"}
              </span>
            </Link>
          );
        })}
        {!rows.length && <p className="px-3 py-4 text-[14px] text-dim">Nobody here.</p>}
      </div>
      <div className="flex justify-between text-[14px]">
        {page > 1 ? <Link href={href({ page: page - 1 })} className="text-accent underline">← Previous</Link> : <span />}
        {rows.length === PER ? <Link href={href({ page: page + 1 })} className="text-accent underline">Next →</Link> : <span />}
      </div>
    </section>
  );
}
