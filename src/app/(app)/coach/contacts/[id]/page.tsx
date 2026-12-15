import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ContactActions from "./ContactActions";

export const dynamic = "force-dynamic";

type Item = { at: string; icon: string; text: string; sub?: string };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
const dollars = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const SOURCE: Record<string, string> = { ghl: "from GoHighLevel", lead: "as a lead", client: "as a client", checkout: "at checkout", form: "from a form", manual: "by you" };
const BADGE: Record<string, string> = { subscriber: "bg-[#1f1f1f] text-[#cfcfcf]", lead: "bg-[#3a2a08] text-[#ffcc75]", client: "bg-[#14532d] text-[#bbf7d0]" };

/**
 * December 14 (Michael): one card per person, whether she's on the email list, a lead or a client. Everything she
 * has done, newest first. Loads only when he opens it.
 */
export default async function ContactCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") redirect("/today");

  const { data: c } = await supabase.from("contacts").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const pid = c.profile_id as string | null;
  const email = c.email as string | null;
  const [leads, sends, orders, profile, checkins, blueprint, msgs] = await Promise.all([
    supabase.from("leads").select("id, created_at, lead_source, temperature, notes, goals, last_heard_on, last_reached_on, instagram, facebook, city").eq("contact_id", id),
    supabase.from("email_sends").select("status, opened_at, clicked_at, failed_reason, email_broadcasts(subject, sent_at)").eq("contact_id", id).limit(200),
    email || pid
      ? supabase.from("checkout_orders").select("status, amount_cents, created_at, paid_at, method, checkout_links(name)").or([email ? `email.eq.${email}` : "", pid ? `client_id.eq.${pid}` : ""].filter(Boolean).join(",")).limit(100)
      : Promise.resolve({ data: [] }),
    pid ? supabase.from("profiles").select("id, created_at, status, program_start").eq("id", pid).maybeSingle() : Promise.resolve({ data: null }),
    pid ? supabase.from("checkins").select("week_number, submitted_at").eq("client_id", pid).order("submitted_at", { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
    pid ? supabase.from("assessments").select("submitted_at").eq("client_id", pid).limit(5) : Promise.resolve({ data: [] }),
    pid ? supabase.from("messages").select("body, created_at, sender_id").eq("client_id", pid).eq("sender_id", pid).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
  ]);

  const items: Item[] = [];
  if (c.added_at) items.push({ at: c.added_at as string, icon: "✉️", text: `Joined your email list ${SOURCE[c.source as string] ?? ""}`.trim() });
  if (!c.subscribed && c.unsub_at) items.push({ at: c.unsub_at as string, icon: "🚫", text: `Unsubscribed${c.unsub_reason === "bounce" ? " (email bounced)" : c.unsub_reason === "complaint" ? " (marked as spam)" : c.unsub_reason === "ghl" ? " (in GoHighLevel)" : ""}` });
  for (const l of leads.data ?? []) {
    items.push({ at: l.created_at as string, icon: "🎯", text: "Became a lead", sub: [l.lead_source, l.temperature].filter(Boolean).join(" · ") || undefined });
    if (l.last_heard_on) items.push({ at: `${l.last_heard_on}T12:00:00`, icon: "💬", text: "She reached out" });
    if (l.last_reached_on) items.push({ at: `${l.last_reached_on}T12:00:00`, icon: "📲", text: "You reached out" });
  }
  for (const s of (sends.data ?? []) as unknown as { status: string; opened_at: string | null; clicked_at: string | null; failed_reason: string | null; email_broadcasts: { subject: string; sent_at: string | null } | null }[]) {
    const subj = s.email_broadcasts?.subject ?? "an email";
    if (s.email_broadcasts?.sent_at) items.push({ at: s.email_broadcasts.sent_at, icon: s.status === "failed" ? "⚠️" : "📨", text: s.status === "failed" ? `Didn't get "${subj}"` : `Got "${subj}"`, sub: s.failed_reason ?? undefined });
    if (s.opened_at) items.push({ at: s.opened_at, icon: "👀", text: `Opened "${subj}"` });
    if (s.clicked_at) items.push({ at: s.clicked_at, icon: "👆", text: `Clicked a link in "${subj}"` });
  }
  for (const o of (orders.data ?? []) as unknown as { status: string; amount_cents: number; created_at: string; paid_at: string | null; method: string | null; checkout_links: { name: string } | null }[]) {
    const what = o.checkout_links?.name ?? "an offer";
    if (o.status === "paid") items.push({ at: o.paid_at ?? o.created_at, icon: "💳", text: `Bought ${what}`, sub: `${dollars(o.amount_cents)}${o.method ? ` · ${o.method}` : ""}` });
    else if (o.status === "started") items.push({ at: o.created_at, icon: "🛒", text: `Started checkout for ${what}`, sub: `${dollars(o.amount_cents)} · didn't finish` });
  }
  if (profile.data) items.push({ at: profile.data.created_at as string, icon: "📱", text: "App account created" });
  for (const b of blueprint.data ?? []) if (b.submitted_at) items.push({ at: b.submitted_at as string, icon: "📋", text: "Filled in her Blueprint" });
  for (const k of checkins.data ?? []) if (k.submitted_at) items.push({ at: k.submitted_at as string, icon: "✅", text: `Week ${k.week_number} check-in` });
  for (const m of msgs.data ?? []) items.push({ at: m.created_at as string, icon: "💬", text: "Messaged you", sub: ((m.body as string | null) ?? "(attachment)").slice(0, 120) });
  items.sort((a, b) => b.at.localeCompare(a.at));

  const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || (email ?? "No name");
  const lead = (leads.data ?? [])[0];
  return (
    <section className="mx-auto max-w-3xl space-y-5 pb-28">
      <header className="space-y-2">
        <p className="text-xs uppercase tracking-[0.15em] text-accent"><Link href="/coach/contacts" className="underline">Contacts</Link></p>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase">{name}</h1>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${BADGE[c.stage as string] ?? ""}`}>{c.stage as string}</span>
          {!c.subscribed && <span className="rounded-full bg-[#5c1a1a] px-2 py-0.5 text-[11px] font-semibold uppercase text-[#fecaca]">Unsubscribed</span>}
        </div>
        <p className="text-[14px] text-[#cfcfcf]">{email ?? "No email yet"}{c.phone ? ` · ${c.phone}` : ""}</p>
        <div className="flex flex-wrap gap-3 text-[14px]">
          {pid && <Link href={`/coach/clients/${pid}`} className="text-accent underline">Open client page</Link>}
          {lead && <Link href="/coach/leads" className="text-accent underline">Open Leads</Link>}
        </div>
      </header>

      {lead && (lead.notes || lead.goals || lead.city || lead.instagram) && (
        <div className="space-y-1 rounded-2xl border border-border p-3 text-[14px]">
          {lead.goals && <p><span className="text-dim">Goals:</span> {lead.goals}</p>}
          {lead.notes && <p className="whitespace-pre-wrap"><span className="text-dim">Notes:</span> {lead.notes}</p>}
          {(lead.city || lead.instagram || lead.facebook) && <p className="text-dim">{[lead.city, lead.instagram && `IG ${lead.instagram}`, lead.facebook && `FB ${lead.facebook}`].filter(Boolean).join(" · ")}</p>}
        </div>
      )}

      <ContactActions id={id} tags={(c.tags as string[]) ?? []} subscribed={!!c.subscribed} hasEmail={!!email} isLead={!!lead} first={(c.first_name as string) ?? ""} last={(c.last_name as string) ?? ""} phone={(c.phone as string) ?? ""} />

      <div className="space-y-2">
        <h2 className="font-[family-name:var(--font-display)] text-[20px] uppercase">Everything she&apos;s done</h2>
        {!items.length && <p className="text-[14px] text-dim">Nothing yet.</p>}
        <ol className="space-y-1.5">
          {items.slice(0, 300).map((it, i) => (
            <li key={i} className="flex gap-3 rounded-xl border border-border px-3 py-2">
              <span className="text-[18px] leading-6">{it.icon}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px]">{it.text}</p>
                {it.sub && <p className="truncate text-[12px] text-dim">{it.sub}</p>}
              </div>
              <span className="shrink-0 text-right text-[12px] text-dim">{when(it.at)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
