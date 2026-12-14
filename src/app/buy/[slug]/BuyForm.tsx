"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadStripe, type Appearance } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";

type PayPalButtons = { render: (el: HTMLElement) => Promise<void>; close?: () => void };
type PayPalSdk = { Buttons: (opts: Record<string, unknown>) => PayPalButtons };
declare global { interface Window { paypal?: PayPalSdk } }

type Who = { first: string; last: string; email: string; phone: string };
type Started = { order: string; clientSecret: string | null };

const input = "min-h-12 w-full rounded-xl border border-border bg-[#141414] px-3 text-[16px] outline-none focus:border-accent";
const appearance: Appearance = {
  theme: "night",
  variables: {
    colorPrimary: "#f5a623", colorBackground: "#141414", colorText: "#f5f5f5", colorTextSecondary: "#a8a8a8",
    colorDanger: "#ff6b6b", borderRadius: "12px", fontFamily: "Inter, system-ui, sans-serif", fontSizeBase: "16px",
  },
  rules: { ".Input": { border: "1px solid #2a2a2a" }, ".AccordionItem": { border: "1px solid #2a2a2a" } },
};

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
export default function BuyForm({ slug, monthly, amountCents, payLabel, stripeKey, paypalId }: {
  slug: string; monthly: boolean; amountCents: number; payLabel: string; stripeKey: string | null; paypalId: string | null;
}) {
  const [who, setWho] = useState<Who>({ first: "", last: "", email: "", phone: "" });
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const order = useRef<string | null>(null);
  const stripePromise = useMemo(() => (stripeKey ? loadStripe(stripeKey) : null), [stripeKey]);

  /** Checks her details (showing what's missing) and saves them; returns the order and, for Stripe, the payment secret. */
  const start = async (provider: "stripe" | "paypal"): Promise<Started | null> => {
    setError(null);
    if (!form.current?.reportValidity()) return null;
    const j = await post<Started>("/api/pay/start", { slug, order: order.current, provider, ...who });
    order.current = j.order;
    return j;
  };

  return (
    <div className="mt-6 space-y-6">
      <form ref={form} onSubmit={(e) => e.preventDefault()} className="space-y-3">
        <h2 className="text-[13px] uppercase tracking-[0.15em] text-dim">Your details</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[13px] text-dim">First name<input required autoComplete="given-name" className={input} value={who.first} onChange={(e) => setWho({ ...who, first: e.target.value })} /></label>
          <label className="block text-[13px] text-dim">Last name<input autoComplete="family-name" className={input} value={who.last} onChange={(e) => setWho({ ...who, last: e.target.value })} /></label>
        </div>
        <label className="block text-[13px] text-dim">Email<input required type="email" autoComplete="email" inputMode="email" className={input} value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} /></label>
        <label className="block text-[13px] text-dim">Mobile phone<input type="tel" autoComplete="tel" inputMode="tel" className={input} value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} /></label>
        <p className="text-[12px] text-[#6a6a6a]">Use the email you want for your DWTP app.</p>
      </form>

      <div className="space-y-3">
        <h2 className="text-[13px] uppercase tracking-[0.15em] text-dim">Payment</h2>
        {stripePromise ? (
          <Elements stripe={stripePromise} options={{ mode: monthly ? "subscription" : "payment", amount: amountCents, currency: "usd", appearance }}>
            <StripePay who={who} payLabel={payLabel} start={start} onError={setError} />
          </Elements>
        ) : !paypalId && <p className="text-[14px] text-[#ff6b6b]">Payments aren&apos;t set up yet. Please contact Michael.</p>}
        {error && <p className="text-[14px] text-[#ff6b6b]">{error}</p>}
      </div>

      {paypalId && (
        <div>
          {stripePromise && <p className="mb-3 text-center text-[13px] uppercase tracking-[0.15em] text-dim">Or</p>}
          <PayPal clientId={paypalId} monthly={monthly} start={start} onError={setError} />
        </div>
      )}
    </div>
  );
}

/** Stripe's payment form and the Pay button. */
function StripePay({ who, payLabel, start, onError }: { who: Who; payLabel: string; start: (p: "stripe") => Promise<Started | null>; onError: (m: string | null) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);

  async function pay() {
    if (!stripe || !elements) return;
    setBusy(true); onError(null);
    try {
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
    <div className="space-y-4">
      <PaymentElement options={{
        layout: { type: "accordion", defaultCollapsed: false, radios: "always", spacedAccordionItems: true },
        fields: { billingDetails: { name: "never", email: "never", phone: "never" } },
        wallets: { link: "never" }, // no second "save my information" email box under the card
      }} />
      <button type="button" onClick={pay} disabled={busy || !stripe} className="min-h-[54px] w-full rounded-[14px] bg-accent text-[17px] font-semibold text-black disabled:opacity-60">
        {busy ? "Processing…" : payLabel}
      </button>
    </div>
  );
}

/** PayPal's own button (and Pay Later), on his PayPal Business account. */
function PayPal({ clientId, monthly, start, onError }: { clientId: string; monthly: boolean; start: (p: "paypal") => Promise<Started | null>; onError: (m: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  // The newest start/onError, without redrawing PayPal's buttons on every keystroke.
  const latest = useRef({ start, onError });
  useEffect(() => { latest.current = { start, onError }; });

  useEffect(() => {
    const kind = monthly ? "sub" : "once";
    const src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&components=buttons&disable-funding=card${monthly ? "&vault=true&intent=subscription" : "&intent=capture"}`;
    let el = document.querySelector<HTMLScriptElement>(`script[data-paypal="${kind}"]`);
    const loaded = () => setReady(true);
    if (el && window.paypal) { queueMicrotask(loaded); return; }
    if (!el) {
      el = document.createElement("script");
      el.src = src; el.dataset.paypal = kind; el.async = true;
      document.head.appendChild(el);
    }
    el.addEventListener("load", loaded);
    return () => el?.removeEventListener("load", loaded);
  }, [clientId, monthly]);

  useEffect(() => {
    if (!ready || !box.current || !window.paypal) return;
    const target = box.current;
    target.innerHTML = "";
    let started: Promise<Started | null> | null = null;
    const fail = (e: unknown) => latest.current.onError((e as Error)?.message ?? "PayPal didn't work. Please try another way to pay.");
    const orderId = async () => {
      const s = await started;
      if (!s) throw new Error("Fill in your details above first.");
      return s.order;
    };
    const style = { layout: "vertical", color: "gold", shape: "rect", label: monthly ? "subscribe" : "paypal", height: 48 };
    // Before PayPal opens: her details must be filled in (otherwise the fields show what's missing).
    const onClick = (_: unknown, actions: { resolve: () => void; reject: () => void }) => {
      started = latest.current.start("paypal").catch((e) => { fail(e); return null; });
      return started.then((s) => (s ? actions.resolve() : actions.reject()));
    };
    const buttons = window.paypal.Buttons(monthly ? {
      style, onClick,
      createSubscription: async (_: unknown, actions: { subscription: { create: (o: Record<string, unknown>) => Promise<string> } }) => {
        const order = await orderId();
        const { planId } = await post<{ planId: string }>("/api/pay/paypal", { order });
        return actions.subscription.create({ plan_id: planId, custom_id: order, application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Straight-Up Fitness" } });
      },
      onApprove: async (data: { subscriptionID?: string }) => {
        const { next } = await post<{ next: string }>("/api/pay/paypal/confirm", { order: await orderId(), subscriptionId: data.subscriptionID });
        window.location.href = next;
      },
      onError: fail,
    } : {
      style, onClick,
      createOrder: async () => (await post<{ id: string }>("/api/pay/paypal", { order: await orderId() })).id,
      onApprove: async (data: { orderID?: string }) => {
        const { next } = await post<{ next: string }>("/api/pay/paypal/confirm", { order: await orderId(), orderId: data.orderID });
        window.location.href = next;
      },
      onError: fail,
    });
    buttons.render(target).catch(fail);
    return () => { buttons.close?.(); };
  }, [ready, monthly]);

  return <div ref={box} className="min-h-12" />;
}
