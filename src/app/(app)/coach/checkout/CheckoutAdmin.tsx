"use client";
import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import type { CheckoutLink, CheckoutOrder } from "@/lib/pay";
import { dollars, priceLine } from "@/lib/price";
import { createLink, deleteLink, renameLink, setActive } from "./actions";

type Env = { stripe: boolean; stripeTest: boolean; webhook: boolean; paypal: boolean; paypalLive: boolean };
const input = "min-h-11 w-full rounded-xl border border-border bg-[#141414] px-3 text-[15px] outline-none focus:border-accent";
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const METHOD: Record<string, string> = { card: "Card", affirm: "Affirm", klarna: "Klarna", afterpay_clearpay: "Afterpay", paypal: "PayPal", link: "Link", cashapp: "Cash App" };

export default function CheckoutAdmin({ links, orders, base, env, paid, cutoff }: { links: CheckoutLink[]; orders: CheckoutOrder[]; base: string; env: Env; paid: string | null; cutoff: string }) {
  const [state, action, pending] = useActionState(createLink, null as { error?: string; ok?: string } | null);
  const [kind, setKind] = useState<"once" | "monthly">("once");
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const byLink = new Map(links.map((l) => [l.id, l]));
  const sales = orders.filter((o) => o.status === "paid");
  // Unfinished: started more than 30 minutes ago, never paid, and she hasn't bought since.
  const paidEmails = new Set(sales.map((o) => o.email));
  const unfinished = orders.filter((o) => o.status === "started" && o.created_at < cutoff && !paidEmails.has(o.email));
  const copy = async (slug: string) => { try { await navigator.clipboard.writeText(base + slug); setCopied(slug); setTimeout(() => setCopied(null), 1500); } catch { /* no clipboard */ } };

  return (
    <div className="space-y-6">
      {paid && <p className="rounded-xl bg-[#14532d] px-3 py-2 text-[14px]">Test payment went through. It&apos;s in Sales below.</p>}
      {(!env.stripe || !env.paypal || !env.webhook || env.stripeTest || (env.paypal && !env.paypalLive)) && (
        <div className="rounded-xl border border-border px-3 py-2 text-[13px] leading-relaxed text-dim">
          <b className="text-text">Setup:</b>{" "}
          Stripe {env.stripe ? (env.stripeTest ? "connected (test mode)" : "connected (live)") : "not connected yet"} ·{" "}
          Stripe notices {env.webhook ? "on" : "not set up yet"} ·{" "}
          PayPal {env.paypal ? (env.paypalLive ? "connected (live)" : "connected (sandbox)") : "not connected yet"}
        </div>
      )}

      <details className="rounded-2xl border border-border p-3" open={!links.length}>
        <summary className="cursor-pointer list-none font-semibold">+ New checkout page</summary>
        <form action={action} className="mt-3 space-y-3">
          <label className="block text-[13px] text-dim">Name buyers see<input name="name" required placeholder="26 Weeks 1-on-1 Coaching with Michael Duivis" className={input} /></label>
          <div className="grid grid-cols-2 gap-2">
            {(["once", "monthly"] as const).map((k) => (
              <label key={k} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border text-[14px] ${kind === k ? "border-accent text-accent" : "border-border"}`}>
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                {k === "once" ? "Pay in full" : "Monthly"}
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[13px] text-dim">{kind === "monthly" ? "Price per month ($)" : "Price ($)"}<input name="amount" required inputMode="decimal" placeholder={kind === "monthly" ? "147" : "1500"} className={input} /></label>
            {kind === "monthly" && <label className="block text-[13px] text-dim">Number of payments<input name="payments" inputMode="numeric" placeholder="Until she cancels" className={input} /></label>}
          </div>
          <label className="block text-[13px] text-dim">Link ending (optional)<input name="slug" placeholder="made from the name" className={input} /></label>
          {kind === "once" ? <p className="text-[12px] text-dim">Buyers can pay by card, Apple Pay, Google Pay, PayPal, Affirm, Klarna or Afterpay (whichever are turned on in Stripe).</p>
            : <p className="text-[12px] text-dim">Monthly: card, Apple Pay, Google Pay or PayPal. Affirm, Klarna and Afterpay only work on pay-in-full pages.</p>}
          {state?.error && <p className="text-[14px] text-[#ff6b6b]">{state.error}</p>}
          {state?.ok && <p className="text-[14px] text-[#4ade80]">Made it: {base}{state.ok}</p>}
          <button disabled={pending} className="min-h-11 w-full rounded-xl bg-accent font-semibold text-black disabled:opacity-60">{pending ? "Saving…" : "Make the page"}</button>
        </form>
      </details>

      <div className="space-y-2">
        <h2 className="text-[13px] uppercase tracking-[0.15em] text-dim">Pages</h2>
        {!links.length && <p className="text-[14px] text-dim">No checkout pages yet.</p>}
        {msg && <p className="text-[14px] text-[#ff6b6b]">{msg}</p>}
        {links.map((l) => {
          const mine = sales.filter((o) => o.link_id === l.id);
          return (
            <div key={l.id} className={`rounded-2xl border border-border p-3 ${l.active ? "" : "opacity-55"}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <button type="button" className="text-left font-semibold" onClick={() => { const n = prompt("New name", l.name); if (n) start(() => renameLink(l.id, n)); }}>{l.name}</button>
                  <p className="text-[14px] text-dim">{priceLine(l)} · {mine.length} sale{mine.length === 1 ? "" : "s"}{mine.length ? ` · ${dollars(mine.reduce((a, o) => a + o.amount_cents, 0))}` : ""}</p>
                  <a href={`/buy/${l.slug}`} target="_blank" className="block truncate text-[13px] text-accent underline">{base}{l.slug}</a>
                </div>
                <button type="button" onClick={() => copy(l.slug)} className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-[13px]">{copied === l.slug ? "Copied" : "Copy link"}</button>
              </div>
              <div className="mt-2 flex gap-4 text-[13px]">
                <button type="button" disabled={busy} className="text-dim underline" onClick={() => start(() => setActive(l.id, !l.active))}>{l.active ? "Turn off" : "Turn on"}</button>
                {!mine.length && <button type="button" disabled={busy} className="text-dim underline" onClick={() => { if (confirm(`Delete "${l.name}"?`)) start(async () => { const r = await deleteLink(l.id); setMsg(r?.error ?? null); }); }}>Delete</button>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <h2 className="text-[13px] uppercase tracking-[0.15em] text-dim">Sales</h2>
        {!sales.length && <p className="text-[14px] text-dim">No sales yet.</p>}
        {sales.map((o) => (
          <div key={o.id} className="flex items-start gap-2 rounded-xl border border-border px-3 py-2 text-[14px]">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{o.client_id ? <Link href={`/coach/clients/${o.client_id}`} className="underline">{[o.first_name, o.last_name].filter(Boolean).join(" ") || o.email}</Link> : ([o.first_name, o.last_name].filter(Boolean).join(" ") || o.email)}{o.new_client && <span className="ml-2 rounded bg-accent px-1.5 text-[11px] font-semibold text-black">NEW</span>}</p>
              <p className="truncate text-[13px] text-dim">{byLink.get(o.link_id ?? "")?.name ?? "Deleted page"} · {METHOD[o.method ?? ""] ?? o.method ?? o.provider}</p>
              <p className="text-[12px] text-dim">{o.email}{o.phone ? ` · ${o.phone}` : ""}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-semibold">{dollars(o.amount_cents)}</p>
              <p className="text-[12px] text-dim">{when(o.paid_at ?? o.created_at)}</p>
            </div>
          </div>
        ))}
      </div>

      {!!unfinished.length && (
        <details className="space-y-2">
          <summary className="cursor-pointer list-none text-[13px] uppercase tracking-[0.15em] text-dim">Didn&apos;t finish ({unfinished.length}) ⌄</summary>
          {unfinished.map((o) => (
            <div key={o.id} className="mt-2 rounded-xl border border-border px-3 py-2 text-[14px]">
              <p className="font-semibold">{[o.first_name, o.last_name].filter(Boolean).join(" ") || o.email}</p>
              <p className="text-[13px] text-dim">{byLink.get(o.link_id ?? "")?.name ?? "Deleted page"} · {dollars(o.amount_cents)} · {when(o.created_at)}</p>
              <p className="text-[12px] text-dim">{o.email}{o.phone ? ` · ${o.phone}` : ""}</p>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
