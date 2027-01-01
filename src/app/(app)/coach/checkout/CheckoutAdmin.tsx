"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { CheckoutLink, CheckoutOrder, CheckoutProduct, OrderPage } from "@/lib/pay";
import { dollars, priceLine } from "@/lib/price";
import { deleteLink, deleteProduct, saveOffer, saveProduct, setActive } from "./actions";

type Env = { stripe: boolean; stripeTest: boolean; webhook: boolean; paypal: boolean; paypalLive: boolean };
type Draft = {
  id?: string; name: string; product_id: string; kind: "once" | "monthly"; amount: string; payments: string; note: string; ends_on: string; slug: string;
  page?: OrderPage; bump_ids?: string[]; hasPage?: boolean; // January 1, 2027: order page and add-ons (migration 0091)
};

const input = "min-h-11 w-full rounded-xl border border-border bg-[#141414] px-3 text-[15px] text-white outline-none focus:border-accent";
const small = "rounded-lg border border-border px-2.5 py-1.5 text-[13px]";
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const dateNice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const METHOD: Record<string, string> = { card: "Card", affirm: "Affirm", klarna: "Klarna", afterpay_clearpay: "Afterpay", paypal: "PayPal", link: "Link", cashapp: "Cash App", amazon_pay: "Amazon Pay", us_bank_account: "Bank" };
const fullName = (o: CheckoutOrder) => [o.first_name, o.last_name].filter(Boolean).join(" ") || o.email;
const blank = (product_id = ""): Draft => ({ name: "", product_id, kind: "once", amount: "", payments: "", note: "", ends_on: "", slug: "" });

/**
 * December 13 (Michael): Admin → Offers. Products (26-Week DWTP, Private Training…) each with their offers: one
 * checkout page and one price per offer. Duplicate any offer for a sale price or a special arrangement.
 */
export default function CheckoutAdmin({ products, links, orders, base, env, paid, cutoff, today }: {
  products: CheckoutProduct[]; links: CheckoutLink[]; orders: CheckoutOrder[]; base: string; env: Env; paid: string | null; cutoff: string; today: string;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [prod, setProd] = useState<{ id: string | null; name: string; weeks: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => { if (draft || prod) editor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [draft, prod]);

  const byLink = new Map(links.map((l) => [l.id, l]));
  const sales = orders.filter((o) => o.status === "paid");
  const paidEmails = new Set(sales.map((o) => o.email));
  const unfinished = orders.filter((o) => o.status === "started" && o.created_at < cutoff && !paidEmails.has(o.email));
  const copy = async (slug: string) => { try { await navigator.clipboard.writeText(base + slug); setCopied(slug); setTimeout(() => setCopied(null), 1500); } catch { /* no clipboard */ } };
  // Within a product: live offers first, then cheapest first.
  const order = (a: CheckoutLink, b: CheckoutLink) => Number(b.active) - Number(a.active) || a.amount_cents - b.amount_cents;
  const groups = [...products.map((p) => ({ p, list: links.filter((l) => l.product_id === p.id).sort(order) })),
    { p: null, list: links.filter((l) => !l.product_id || !products.some((p) => p.id === l.product_id)).sort(order) }];

  const duplicate = (l: CheckoutLink) => setDraft({
    name: `${l.name} (copy)`, product_id: l.product_id ?? "", kind: l.kind, amount: String(l.amount_cents / 100),
    payments: l.payments ? String(l.payments) : "", note: "", ends_on: "", slug: "",
  });
  const edit = (l: CheckoutLink) => setDraft({
    id: l.id, name: l.name, product_id: l.product_id ?? "", kind: l.kind, amount: String(l.amount_cents / 100),
    payments: l.payments ? String(l.payments) : "", note: l.note ?? "", ends_on: l.ends_on ?? "", slug: l.slug,
    page: l.page ?? {}, bump_ids: l.bump_ids ?? [], hasPage: "bump_ids" in l,
  });
  const closeDraft = () => setDraft(null);

  return (
    <div className="space-y-5">
      {paid && <p className="rounded-xl bg-[#14532d] px-3 py-2 text-[14px]">Test payment went through. It&apos;s in Sales below.</p>}
      {(!env.stripe || !env.paypal || !env.webhook || env.stripeTest || (env.paypal && !env.paypalLive)) && (
        <p className="rounded-xl border border-border px-3 py-2 text-[13px] leading-relaxed text-dim">
          <b className="text-text">Setup:</b>{" "}
          Stripe {env.stripe ? (env.stripeTest ? "connected (test mode)" : "connected (live)") : "not connected yet"} ·{" "}
          Stripe notices {env.webhook ? "on" : "not set up yet"} ·{" "}
          PayPal {env.paypal ? (env.paypalLive ? "connected (live)" : "connected (sandbox)") : "not connected yet"}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setProd(null); setDraft(blank()); }} className="min-h-11 rounded-xl bg-accent px-4 font-semibold text-black">+ New offer</button>
        <button type="button" onClick={() => { setDraft(null); setProd({ id: null, name: "", weeks: "" }); }} className="min-h-11 rounded-xl border border-border px-4 font-semibold">+ New product</button>
      </div>

      <div ref={editor} className="scroll-mt-20">
        {prod && <ProductForm key={prod.id ?? "new"} value={prod} onClose={() => setProd(null)} />}
        {draft && <OfferForm key={draft.id ?? JSON.stringify(draft)} value={draft} products={products} links={links} base={base} onClose={closeDraft} />}
      </div>

      {msg && <p className="text-[14px] text-[#ff6b6b]">{msg}</p>}

      {groups.map(({ p, list }) => (!p && !list.length) ? null : (
        <div key={p?.id ?? "other"} className="space-y-2">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-[family-name:var(--font-display)] text-[20px] uppercase leading-tight">{p?.name ?? "Other offers"}</h3>
              {p && <p className="text-[12px] text-dim">{p.weeks ? `${p.weeks}-week program · pay-in-full sales count as paid in full for ${p.weeks} weeks in KPIs` : "One-time · sales count as one-time payments in KPIs"}</p>}
            </div>
            {p && <button type="button" className={small} onClick={() => { setDraft(null); setProd({ id: p.id, name: p.name, weeks: p.weeks ? String(p.weeks) : "" }); }}>Edit</button>}
            {p && <button type="button" className={small} onClick={() => { setProd(null); setDraft(blank(p.id)); }}>+ Offer</button>}
          </div>
          {!list.length && <p className="text-[14px] text-dim">No offers yet.</p>}
          {list.map((l) => {
            const mine = sales.filter((o) => o.link_id === l.id);
            const ended = !!l.ends_on && l.ends_on < today;
            const live = l.active && !ended;
            return (
              <div key={l.id} className={`rounded-2xl border border-border p-3 ${live ? "" : "opacity-55"}`}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{l.name}</p>
                    <p className="text-[14px] text-dim">{priceLine(l)}{l.page ? " · order page" : ""}{l.bump_ids?.length ? ` · ${l.bump_ids.length} add-on${l.bump_ids.length > 1 ? "s" : ""}` : ""} · {mine.length} sale{mine.length === 1 ? "" : "s"}{mine.length ? ` · ${dollars(mine.reduce((a, o) => a + o.amount_cents, 0))}` : ""}</p>
                    {(l.note || l.ends_on || !l.active) && (
                      <p className="text-[13px] text-[#cfcfcf]">
                        {[l.note, l.ends_on ? (ended ? `Ended ${dateNice(l.ends_on)}` : `Ends ${dateNice(l.ends_on)}`) : null, !l.active ? "Turned off" : null].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    <a href={`/buy/${l.slug}`} target="_blank" className="block truncate text-[13px] text-accent underline">{base}{l.slug}</a>
                  </div>
                  <button type="button" onClick={() => copy(l.slug)} className={`shrink-0 ${small}`}>{copied === l.slug ? "Copied" : "Copy link"}</button>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                  <button type="button" className="text-accent underline" onClick={() => { setProd(null); duplicate(l); }}>Duplicate</button>
                  <button type="button" className="text-dim underline" onClick={() => { setProd(null); edit(l); }}>Edit</button>
                  <button type="button" disabled={busy} className="text-dim underline" onClick={() => start(() => setActive(l.id, !l.active))}>{l.active ? "Turn off" : "Turn on"}</button>
                  {!mine.length && <button type="button" disabled={busy} className="text-dim underline" onClick={() => { if (confirm(`Delete "${l.name}"?`)) start(async () => { const r = await deleteLink(l.id); setMsg(r?.error ?? null); }); }}>Delete</button>}
                </div>
              </div>
            );
          })}
        </div>
      ))}

      <div className="space-y-2">
        <h3 className="font-[family-name:var(--font-display)] text-[20px] uppercase">Sales</h3>
        {!sales.length && <p className="text-[14px] text-dim">No sales yet.</p>}
        {sales.map((o) => (
          <div key={o.id} className="flex items-start gap-2 rounded-xl border border-border px-3 py-2 text-[14px]">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{o.client_id ? <Link href={`/coach/clients/${o.client_id}`} className="underline">{fullName(o)}</Link> : fullName(o)}{o.new_client && <span className="ml-2 rounded bg-accent px-1.5 text-[11px] font-semibold text-black">NEW</span>}</p>
              <p className="truncate text-[13px] text-dim">{[byLink.get(o.link_id ?? "")?.name ?? "Deleted offer", ...(o.bump_ids ?? []).map((id) => `+ ${byLink.get(id)?.name ?? "add-on"}`)].join(" ")} · {METHOD[o.method ?? ""] ?? o.method ?? o.provider}</p>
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
          <summary className="cursor-pointer list-none font-[family-name:var(--font-display)] text-[20px] uppercase">Didn&apos;t finish ({unfinished.length}) <span className="text-dim">⌄</span></summary>
          {unfinished.map((o) => (
            <div key={o.id} className="mt-2 rounded-xl border border-border px-3 py-2 text-[14px]">
              <p className="font-semibold">{fullName(o)}</p>
              <p className="text-[13px] text-dim">{byLink.get(o.link_id ?? "")?.name ?? "Deleted offer"} · {dollars(o.amount_cents)} · {when(o.created_at)}</p>
              <p className="text-[12px] text-dim">{o.email}{o.phone ? ` · ${o.phone}` : ""}</p>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function ProductForm({ value, onClose }: { value: { id: string | null; name: string; weeks: string }; onClose: () => void }) {
  const [v, setV] = useState(value);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="space-y-3 rounded-2xl border border-accent p-3">
      <p className="font-semibold">{v.id ? "Edit product" : "New product"}</p>
      <label className="block text-[13px] text-dim">Name<input className={input} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="26-Week DWTP" /></label>
      <label className="block text-[13px] text-dim">Program length in weeks<input className={input} inputMode="numeric" value={v.weeks} onChange={(e) => setV({ ...v, weeks: e.target.value })} placeholder="Empty for one-time things" /></label>
      <p className="text-[12px] text-dim">With a length, pay-in-full sales go on your KPI client list as paid in full for that many weeks. Without one (like a month of private training), they count as one-time payments. Monthly offers always count as monthly.</p>
      {err && <p className="text-[14px] text-[#ff6b6b]">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-accent font-semibold text-black disabled:opacity-60"
          onClick={() => start(async () => { const r = await saveProduct(v.id, v.name, v.weeks); if (r.error) setErr(r.error); else onClose(); })}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="min-h-11 rounded-xl border border-border px-4" onClick={onClose}>Cancel</button>
      </div>
      {v.id && <button type="button" className="text-[13px] text-dim underline" onClick={() => { if (confirm(`Delete the product "${v.name}"? Its offers stay, under Other offers.`)) start(async () => { await deleteProduct(v.id!); onClose(); }); }}>Delete product</button>}
    </div>
  );
}

function OfferForm({ value, products, links, base, onClose }: { value: Draft; products: CheckoutProduct[]; links: CheckoutLink[]; base: string; onClose: () => void }) {
  const [v, setV] = useState(value);
  const [state, action, pending] = useActionState(saveOffer, null as { error?: string; ok?: string } | null);
  const existing = !!v.id;
  useEffect(() => { if (state?.ok) onClose(); }, [state, onClose]);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-accent p-3">
      <p className="font-semibold">{existing ? "Edit offer" : value.name.endsWith("(copy)") ? "Duplicate offer" : "New offer"}</p>
      {existing && <input type="hidden" name="id" value={v.id} />}
      <label className="block text-[13px] text-dim">Name buyers see<input name="name" required className={input} value={v.name} onChange={set("name")} placeholder="26 Weeks 1-on-1 Coaching with Michael Duivis" /></label>
      <label className="block text-[13px] text-dim">Product
        <select name="product_id" className={input} value={v.product_id} onChange={set("product_id")}>
          <option value="">No product (Other offers)</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {existing ? (
        <p className="rounded-xl border border-border px-3 py-2 text-[14px]">{priceLine({ kind: v.kind, amount_cents: Math.round(Number(v.amount) * 100), payments: v.payments ? Number(v.payments) : null })}
          <span className="block text-[12px] text-dim">To change the price, use Duplicate and change the copy.</span></p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(["once", "monthly"] as const).map((k) => (
              <label key={k} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border text-[14px] ${v.kind === k ? "border-accent text-accent" : "border-border"}`}>
                <input type="radio" name="kind" value={k} checked={v.kind === k} onChange={() => setV({ ...v, kind: k })} className="sr-only" />
                {k === "once" ? "Pay in full" : "Monthly"}
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[13px] text-dim">{v.kind === "monthly" ? "Price per month ($)" : "Price ($)"}<input name="amount" required inputMode="decimal" className={input} value={v.amount} onChange={set("amount")} placeholder={v.kind === "monthly" ? "147" : "1500"} /></label>
            {v.kind === "monthly" && <label className="block text-[13px] text-dim">Number of payments<input name="payments" inputMode="numeric" className={input} value={v.payments} onChange={set("payments")} placeholder="Until she cancels" /></label>}
          </div>
          <label className="block text-[13px] text-dim">Link ending (optional)<input name="slug" className={input} value={v.slug} onChange={set("slug")} placeholder="made from the name" /></label>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[13px] text-dim">Note (only you see it)<input name="note" className={input} value={v.note} onChange={set("note")} placeholder="For Maria, Black Friday" /></label>
        <label className="block text-[13px] text-dim">Ends on (optional)<input name="ends_on" type="date" className={`${input} [color-scheme:dark]`} value={v.ends_on} onChange={set("ends_on")} /></label>
      </div>
      {existing && <p className="text-[12px] text-dim">Link: {base}{v.slug}</p>}
      {existing && v.hasPage && <OrderPageFields v={v} setV={setV} links={links} />}
      {state?.error && <p className="text-[14px] text-[#ff6b6b]">{state.error}</p>}
      <div className="flex gap-2">
        <button disabled={pending} className="min-h-11 flex-1 rounded-xl bg-accent font-semibold text-black disabled:opacity-60">{pending ? "Saving…" : existing ? "Save" : "Make the offer"}</button>
        <button type="button" className="min-h-11 rounded-xl border border-border px-4" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * January 1, 2027 (Michael): the order page for an offer (his words, the look, the add-ons), and how this offer
 * shows when it's an add-on on another page. Leave "Words above" empty for the plain checkout page.
 */
function OrderPageFields({ v, setV, links }: { v: Draft; setV: (d: Draft) => void; links: CheckoutLink[] }) {
  const page = v.page ?? {};
  const set = (k: keyof OrderPage) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, page: { ...page, [k]: e.target.value } });
  const area = `${input} min-h-[140px] py-2 leading-relaxed`;
  const choices = links.filter((l) => l.id !== v.id && l.kind === "once" && l.active);
  const picked = v.bump_ids ?? [];
  return (
    <details className="space-y-3 rounded-xl border border-border p-3" open={!!(page.top || picked.length || page.bump_title)}>
      <summary className="cursor-pointer list-none font-semibold">Order page and add-ons <span className="text-dim">⌄</span></summary>
      <input type="hidden" name="has_page" value="1" />
      {(["look", "top", "price_note", "bumps_intro", "button", "under", "bottom", "bump_title", "bump_text", "bump_image"] as const).map((k) => (
        <input key={k} type="hidden" name={`page_${k}`} value={page[k] ?? ""} />
      ))}
      {picked.map((id) => <input key={id} type="hidden" name="bump_ids" value={id} />)}
      <p className="text-[12px] leading-relaxed text-dim"># Big headline · ## Heading · - list · 1. numbered · &gt; quote · --- line · ![picture](/f/01-the-blinking-method-logo.jpg) · **bold** · *italic* · [words](https://link). Blank line = new block. Leave &quot;Words above&quot; empty for the plain checkout.</p>
      <label className="block text-[13px] text-dim">Look
        <select className={input} value={page.look ?? "dark"} onChange={set("look")}>
          <option value="dark">App (black and gold)</option>
          <option value="cream">Cream and orange (Blinking Method pages)</option>
        </select>
      </label>
      <label className="block text-[13px] text-dim">Words above the order box<textarea className={area} value={page.top ?? ""} onChange={set("top")} /></label>
      <label className="block text-[13px] text-dim">Under the price<input className={input} value={page.price_note ?? ""} onChange={set("price_note")} placeholder="One-time payment. No subscription." /></label>
      <div className="space-y-1.5">
        <p className="text-[13px] text-dim">Add-ons on this page (ticked boxes, in this order)</p>
        {!choices.length && <p className="text-[13px] text-dim">Make the add-ons as one-time offers first.</p>}
        {choices.map((l) => {
          const on = picked.includes(l.id);
          return (
            <label key={l.id} className="flex items-center gap-2 text-[14px]">
              <input type="checkbox" checked={on} className="size-4 accent-[#f5a623]" onChange={() => setV({ ...v, bump_ids: on ? picked.filter((x) => x !== l.id) : [...picked, l.id] })} />
              {on && <span className="text-accent">{picked.indexOf(l.id) + 1}.</span>} {l.name} · {dollars(l.amount_cents)}
            </label>
          );
        })}
      </div>
      <label className="block text-[13px] text-dim">Words above the add-ons<input className={input} value={page.bumps_intro ?? ""} onChange={set("bumps_intro")} /></label>
      <label className="block text-[13px] text-dim">Button ({"{price}"} = the total)<input className={input} value={page.button ?? ""} onChange={set("button")} placeholder="Pay {price}" /></label>
      <label className="block text-[13px] text-dim">Under the button (one line each)<textarea className={`${input} min-h-[90px] py-2`} value={page.under ?? ""} onChange={set("under")} /></label>
      <label className="block text-[13px] text-dim">Words below the order box<textarea className={area} value={page.bottom ?? ""} onChange={set("bottom")} /></label>
      <p className="pt-2 text-[13px] font-semibold">When this offer is an add-on on another page</p>
      <label className="block text-[13px] text-dim">Checkbox headline<input className={input} value={page.bump_title ?? ""} onChange={set("bump_title")} placeholder={`Yes, add "${v.name}" to my order for $${v.amount}`} /></label>
      <label className="block text-[13px] text-dim">Description<textarea className={`${input} min-h-[90px] py-2`} value={page.bump_text ?? ""} onChange={set("bump_text")} /></label>
      <label className="block text-[13px] text-dim">Picture (link from Page images)<input className={input} value={page.bump_image ?? ""} onChange={set("bump_image")} placeholder="/f/15-40-g-protein-breakfasts-logo.jpg" /></label>
    </details>
  );
}
