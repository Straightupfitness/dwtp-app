"use client";
import { useMemo, useRef, useState } from "react";
import { loadStripe, type Appearance } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { dollars } from "@/lib/price";
import { inline } from "./PageText";


type Who = { first: string; last: string; email: string; phone: string };
type Started = { order: string; clientSecret: string | null };
/** January 1, 2027: an add-on (order bump) she can tick on the order page. */
export type Bump = { id: string; title: string; text: string; image: string | null; cents: number };

const input = "min-h-12 w-full rounded-xl border border-border bg-[#141414] px-3 text-[16px] text-white outline-none focus:border-accent"; // December 13: typed text bright white
const appearance: Appearance = {
  theme: "night",
  variables: {
    colorPrimary: "#f5a623", colorBackground: "#141414", colorText: "#ffffff", colorTextSecondary: "#a8a8a8",
    colorDanger: "#ff6b6b", borderRadius: "12px", fontFamily: "Inter, system-ui, sans-serif", fontSizeBase: "16px",
  },
  rules: { ".Input": { border: "1px solid #2a2a2a", color: "#ffffff" }, ".AccordionItem": { border: "1px solid #2a2a2a" } },
};
/** January 1 (Michael): the cream look of his Blinking Method pages. */
const lightAppearance: Appearance = {
  theme: "stripe",
  variables: {
    colorPrimary: "#FF9406", colorBackground: "#ffffff", colorText: "#1d1d1d", colorTextSecondary: "#5b5b5b",
    colorDanger: "#E93D3D", borderRadius: "12px", fontFamily: "Inter, system-ui, sans-serif", fontSizeBase: "16px",
  },
  rules: { ".Input": { border: "1px solid #d9d3c7" }, ".AccordionItem": { border: "1px solid #d9d3c7" } },
};
const lightInput = "min-h-12 w-full rounded-xl border border-[#d9d3c7] bg-white px-3 text-[16px] text-[#1d1d1d] outline-none focus:border-[#FF9406]";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong. Please try again.");
  return j as T;
}

/**
 * December 13 (Michael): one screen, like his SamCart pages. Her details on top, then every way to pay right
 * underneath: Stripe's form (card, Apple Pay, Google Pay, Affirm, Klarna, Afterpay...) and the PayPal button.
 */
export default function BuyForm({ slug, monthly, amountCents, payLabel, stripeKey, paypalId, emailNote = "Use the email you want for your DWTP app.", big = false,
  bumps = [], bumpsIntro, button, under, light = false, sp = null }: {
  slug: string; monthly: boolean; amountCents: number; payLabel: string; stripeKey: string | null; paypalId: string | null; emailNote?: string;
  big?: boolean; // December 31 (Michael, personal pages): "Enter your details" / "Add your payment info" in the big title style
  // January 1, 2027 (order pages): add-ons to tick, the words above them, the button ("... for {price}"), the words
  // under the button, and the cream look.
  bumps?: Bump[]; bumpsIntro?: string; button?: string; under?: string; light?: boolean;
  sp?: string | null; // the sales page version she came from ("blinking-method.A")
}) {
  const head = light ? "text-[13px] font-semibold uppercase tracking-[0.15em] text-[#6b6257]"
    : big ? "font-[family-name:var(--font-display)] text-3xl uppercase leading-tight text-white" : "text-[13px] uppercase tracking-[0.15em] text-dim";
  const field = light ? lightInput : input;
  const labelCls = light ? "block text-[13px] text-[#5b5b5b]" : "block text-[13px] text-dim";
  const [picked, setPicked] = useState<string[]>([]);
  const total = amountCents + bumps.filter((b) => picked.includes(b.id)).reduce((a, b) => a + b.cents, 0);
  const label = button?.includes("{price}") ? button.replace("{price}", dollars(total)) : button || (bumps.length ? `Pay ${dollars(total)}` : payLabel);
  const [who, setWho] = useState<Who>({ first: "", last: "", email: "", phone: "" });
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const order = useRef<string | null>(null);
  const stripePromise = useMemo(() => (stripeKey ? loadStripe(stripeKey) : null), [stripeKey]);

  /** Checks her details (showing what's missing) and saves them; returns the order and, for Stripe, the payment secret. */
  const start = async (provider: "stripe" | "paypal"): Promise<Started | null> => {
    setError(null);
    if (!form.current?.reportValidity()) return null;
    const j = await post<Started>("/api/pay/start", { slug, order: order.current, provider, bumps: picked, sp, ...who });
    order.current = j.order;
    return j;
  };

  return (
    <div className={big ? "mt-10 space-y-10" : "mt-6 space-y-6"}>
      <form ref={form} onSubmit={(e) => e.preventDefault()} className="space-y-3">
        <h2 className={head}>{big ? "Enter your details" : "Your details"}</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className={labelCls}>First name<input required autoComplete="given-name" className={field} value={who.first} onChange={(e) => setWho({ ...who, first: e.target.value })} /></label>
          <label className={labelCls}>Last name<input autoComplete="family-name" className={field} value={who.last} onChange={(e) => setWho({ ...who, last: e.target.value })} /></label>
        </div>
        <label className={labelCls}>Email<input required type="email" autoComplete="email" inputMode="email" className={field} value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} /></label>
        <label className={labelCls}>Mobile phone<input type="tel" autoComplete="tel" inputMode="tel" className={field} value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} /></label>
        <p className={`text-[12px] ${light ? "text-[#7a7266]" : "text-[#6a6a6a]"}`}>{emailNote}</p>
      </form>

      <div className="space-y-3">
        <h2 className={head}>{big ? "Add your payment info" : "Payment"}</h2>
        {stripePromise ? (
          // key: a fresh payment form when she switches option (monthly and one-time payments work differently); her details stay
          <Elements key={slug} stripe={stripePromise} options={{ mode: monthly ? "subscription" : "payment", amount: total, currency: "usd", appearance: light ? lightAppearance : appearance }}>
            <Pay who={who} payLabel={label} paypal={!!paypalId} start={start} onError={setError} light={light}
              extra={bumps.length > 0 && (
                <div className="!mt-6 space-y-3">
                  {bumpsIntro && <p className={`text-[14px] leading-relaxed ${light ? "text-[#4a4a4a]" : "text-dim"}`}>{inline(bumpsIntro, light ? "text-[#d9480f]" : "text-accent")}</p>}
                  {bumps.map((b) => {
                    const on = picked.includes(b.id);
                    return (
                      <label key={b.id} className={`block cursor-pointer rounded-2xl border-2 border-dashed p-3 transition ${light
                        ? on ? "border-[#E93D3D] bg-[#FFF1D6]" : "border-[#E93D3D]/60 bg-[#FFF8E6]"
                        : on ? "border-accent bg-[#2a1f0a]" : "border-accent/50 bg-[#1a1408]"}`}>
                        <span className="flex items-start gap-3">
                          <input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((x) => x !== b.id) : [...picked, b.id])} className="peer sr-only" />
                          {/* a drawn box: phones show an empty native checkbox as a dark square that looks ticked */}
                          <span aria-hidden className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border-2 text-[16px] font-bold leading-none peer-focus-visible:ring-2 ${light
                            ? on ? "border-[#E93D3D] bg-[#E93D3D] text-white" : "border-[#E93D3D] bg-white"
                            : on ? "border-accent bg-accent text-black" : "border-accent bg-[#141414]"}`}>{on ? "✓" : ""}</span>
                          <span className="min-w-0 flex-1">
                            <span className={`block text-[16px] font-bold leading-snug ${light ? "text-[#E93D3D]" : "text-accent"}`}>{b.title}</span>
                            {b.image && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={b.image} alt="" className="float-right mb-1 ml-3 mt-2 w-[38%] max-w-[160px] rounded-lg" loading="lazy" />
                            )}
                            <span className={`mt-1.5 block text-[14px] leading-relaxed ${light ? "text-[#2b2b2b]" : "text-[#d8d8d8]"}`}>{inline(b.text, light ? "text-[#d9480f]" : "text-accent")}</span>
                          </span>
                        </span>
                      </label>
                    );
                  })}
                  {picked.length > 0 && <p className={`text-right text-[15px] font-semibold ${light ? "text-[#1d1d1d]" : "text-white"}`}>Total today: {dollars(total)}</p>}
                </div>
              )}
              under={under} />
          </Elements>
        ) : <p className="text-[14px] text-[#ff6b6b]">Payments aren&apos;t set up yet. Please contact Michael.</p>}
        {error && <p className={`text-[14px] ${light ? "text-[#c92a2a]" : "text-[#ff6b6b]"}`}>{error}</p>}
      </div>
    </div>
  );
}

/**
 * Every way to pay in one list: Stripe's choices (card, Apple Pay, Google Pay, Affirm, Klarna, Afterpay...) and,
 * right under them in the same style, PayPal. One Pay button underneath for all of them.
 */
function Pay({ who, payLabel, paypal, start, onError, extra, under, light = false }: {
  who: Who; payLabel: string; paypal: boolean; start: (p: "stripe" | "paypal") => Promise<Started | null>; onError: (m: string | null) => void;
  extra?: React.ReactNode; under?: string; light?: boolean; // January 1: add-ons above the button, words under it
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [usePaypal, setUsePaypal] = useState(false);

  function pickPaypal() {
    setUsePaypal(true);
    elements?.getElement("payment")?.collapse(); // un-picks the Stripe choice, like any other row in the list
  }

  async function pay() {
    setBusy(true); onError(null);
    try {
      if (usePaypal) {
        const started = await start("paypal");
        if (!started) return;
        const { url } = await post<{ url: string }>("/api/pay/paypal", { order: started.order });
        window.location.assign(url); // PayPal's page; it sends her back to /buy/done
        return;
      }
      if (!stripe || !elements) return;
      const { error: formError } = await elements.submit(); // checks the card / payment fields first
      if (formError) { onError(formError.message ?? "Check your payment details."); return; }
      const started = await start("stripe");
      if (!started) return;
      if (!started.clientSecret) throw new Error("Something went wrong starting the payment. Please try again.");
      const done = `${window.location.origin}/buy/done?o=${started.order}`;
      const { error } = await stripe.confirmPayment({
        elements, clientSecret: started.clientSecret, redirect: "if_required",
        confirmParams: {
          return_url: done,
          payment_method_data: { billing_details: { name: [who.first, who.last].filter(Boolean).join(" "), email: who.email.trim(), phone: who.phone.trim() || null } },
        },
      });
      if (error) { onError(error.message ?? "The payment didn't go through. Please try again."); return; }
      window.location.assign(done); // a full page load: /buy/done signs her in
    } catch (e) {
      onError((e as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      <PaymentElement
        onChange={(e) => { if (!e.collapsed) setUsePaypal(false); }}
        options={{
          layout: { type: "accordion", defaultCollapsed: false, radios: "always", spacedAccordionItems: true },
          fields: { billingDetails: { name: "never", email: "never", phone: "never" } },
          wallets: { link: "never" }, // no second "save my information" email box under the card
        }}
      />
      {paypal && (
        <button type="button" onClick={pickPaypal} aria-pressed={usePaypal}
          className={`w-full rounded-[12px] border px-4 text-left transition ${light ? `bg-white ${usePaypal ? "border-[#FF9406]" : "border-[#d9d3c7]"}` : `bg-[#141414] ${usePaypal ? "border-accent" : "border-[#2a2a2a]"}`}`}>
          <span className="flex min-h-[52px] items-center gap-3">
            <span className={`grid size-[18px] shrink-0 place-items-center rounded-full border-2 ${usePaypal ? (light ? "border-[#FF9406]" : "border-accent") : "border-[#6a6a6a]"}`}>
              {usePaypal && <span className={`size-2 rounded-full ${light ? "bg-[#FF9406]" : "bg-accent"}`} />}
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="https://www.paypalobjects.com/paypal-ui/logos/svg/paypal-mark-color.svg" alt="" width={20} height={20} className="size-5 rounded-[4px] bg-white p-[2px]" />
            <span className={`text-[15px] font-medium ${usePaypal ? (light ? "text-[#d9480f]" : "text-accent") : light ? "text-[#1d1d1d]" : "text-[#c8c8c8]"}`}>PayPal</span>
            <span className={`ml-auto text-[13px] ${light ? "text-[#6b6257]" : "text-[#a8a8a8]"}`}>Pay now or Pay Later</span>
          </span>
          {usePaypal && <span className={`block pb-4 text-[14px] leading-relaxed ${light ? "text-[#5b5b5b]" : "text-[#a8a8a8]"}`}>You&apos;ll go to PayPal to finish. You can pay in full or choose Pay Later there.</span>}
        </button>
      )}
      {extra}
      <button type="button" onClick={pay} disabled={busy || (!usePaypal && !stripe)} className={`!mt-5 min-h-[54px] w-full rounded-[14px] px-3 text-[17px] font-semibold disabled:opacity-60 ${light ? "bg-[#FF9406] text-[18px] font-bold text-white shadow-[0_4px_0_#d97706]" : "bg-accent text-black"}`}>
        {busy ? "Processing…" : usePaypal ? "Continue to PayPal" : payLabel}
      </button>
      {under && <div className={`space-y-2 text-center text-[13px] leading-relaxed ${light ? "text-[#4a4a4a]" : "text-dim"}`}>
        {under.split(/\n+/).map((l, i) => <p key={i}>{inline(l, light ? "text-[#d9480f]" : "text-accent")}</p>)}
      </div>}
    </div>
  );
}
