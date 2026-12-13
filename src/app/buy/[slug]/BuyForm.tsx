"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";

type PayPalButtons = { render: (el: HTMLElement) => Promise<void>; close?: () => void };
type PayPalSdk = { Buttons: (opts: Record<string, unknown>) => PayPalButtons };
declare global { interface Window { paypal?: PayPalSdk } }

const input = "min-h-12 w-full rounded-xl border border-border bg-[#141414] px-3 text-[16px] outline-none focus:border-accent";

/**
 * December 13 (Michael): step 1 her details (like SamCart), step 2 how to pay: Stripe's form (card, Apple Pay,
 * Google Pay, Affirm, Klarna, Afterpay) and the PayPal button.
 */
export default function BuyForm({ slug, monthly, stripeKey, paypalId }: { slug: string; monthly: boolean; stripeKey: string | null; paypalId: string | null }) {
  const [step, setStep] = useState<"details" | "pay">("details");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [who, setWho] = useState({ first: "", last: "", email: "", phone: "" });
  const stripePromise = useMemo(() => (stripeKey ? loadStripe(stripeKey) : null), [stripeKey]);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/pay/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, order, ...who }) });
      const j = (await r.json()) as { order?: string; clientSecret?: string | null; error?: string };
      if (!r.ok || !j.order) throw new Error(j.error ?? "Something went wrong. Please try again.");
      setOrder(j.order); setSecret(j.clientSecret ?? null); setStep("pay");
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  if (step === "details") {
    return (
      <form onSubmit={start} className="mt-6 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[13px] text-dim">First name<input required autoComplete="given-name" className={input} value={who.first} onChange={(e) => setWho({ ...who, first: e.target.value })} /></label>
          <label className="block text-[13px] text-dim">Last name<input autoComplete="family-name" className={input} value={who.last} onChange={(e) => setWho({ ...who, last: e.target.value })} /></label>
        </div>
        <label className="block text-[13px] text-dim">Email<input required type="email" autoComplete="email" inputMode="email" className={input} value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} /></label>
        <label className="block text-[13px] text-dim">Mobile phone<input type="tel" autoComplete="tel" inputMode="tel" className={input} value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} /></label>
        {error && <p className="text-[14px] text-[#ff6b6b]">{error}</p>}
        <button disabled={busy} className="min-h-[54px] w-full rounded-[14px] bg-accent text-[17px] font-semibold text-black disabled:opacity-60">{busy ? "One moment…" : "Continue to payment"}</button>
        <p className="text-center text-[12px] text-[#6a6a6a]">Use the email you want for your DWTP app.</p>
      </form>
    );
  }

  return (
    <div className="mt-6 space-y-5">
      <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-[14px]">
        <span className="min-w-0 truncate">{[who.first, who.last].filter(Boolean).join(" ")} · {who.email}</span>
        <button type="button" className="shrink-0 pl-3 text-accent underline" onClick={() => { setStep("details"); setSecret(null); }}>Edit</button>
      </div>
      {error && <p className="text-[14px] text-[#ff6b6b]">{error}</p>}
      {stripePromise && secret && (
        <div className="overflow-hidden rounded-2xl">
          <EmbeddedCheckoutProvider key={secret} stripe={stripePromise} options={{ clientSecret: secret }}>
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
        </div>
      )}
      {paypalId && order && (
        <div>
          <p className="mb-3 text-center text-[13px] uppercase tracking-[0.15em] text-dim">{stripePromise && secret ? "Or" : "Pay with"}</p>
          <PayPal clientId={paypalId} order={order} monthly={monthly} onError={setError} />
        </div>
      )}
      {!secret && !paypalId && <p className="text-[14px] text-[#ff6b6b]">Payments aren&apos;t set up yet. Please contact Michael.</p>}
    </div>
  );
}

/** PayPal's own button (and Pay Later), on his PayPal Business account. */
function PayPal({ clientId, order, monthly, onError }: { clientId: string; order: string; monthly: boolean; onError: (m: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&components=buttons&disable-funding=card${monthly ? "&vault=true&intent=subscription" : "&intent=capture"}`;
    let el = document.querySelector<HTMLScriptElement>(`script[data-paypal="${monthly ? "sub" : "once"}"]`);
    const loaded = () => setReady(true);
    if (el && window.paypal) { queueMicrotask(loaded); return; }
    if (!el) {
      el = document.createElement("script");
      el.src = src; el.dataset.paypal = monthly ? "sub" : "once"; el.async = true;
      document.head.appendChild(el);
    }
    el.addEventListener("load", loaded);
    return () => el?.removeEventListener("load", loaded);
  }, [clientId, monthly]);

  useEffect(() => {
    if (!ready || !box.current || !window.paypal) return;
    const target = box.current;
    target.innerHTML = "";
    const post = async (url: string, body: unknown) => {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "PayPal didn't work. Please try another way to pay.");
      return j;
    };
    const fail = (e: unknown) => onError((e as Error)?.message ?? "PayPal didn't work. Please try another way to pay.");
    const style = { layout: "vertical", color: "gold", shape: "rect", label: monthly ? "subscribe" : "paypal", height: 48 };
    const buttons = window.paypal.Buttons(monthly ? {
      style,
      createSubscription: async (_: unknown, actions: { subscription: { create: (o: Record<string, unknown>) => Promise<string> } }) => {
        const { planId } = await post("/api/pay/paypal", { order });
        return actions.subscription.create({ plan_id: planId, custom_id: order, application_context: { shipping_preference: "NO_SHIPPING", brand_name: "Straight-Up Fitness" } });
      },
      onApprove: async (data: { subscriptionID?: string }) => {
        const { next } = await post("/api/pay/paypal/confirm", { order, subscriptionId: data.subscriptionID });
        window.location.href = next;
      },
      onError: fail,
    } : {
      style,
      createOrder: async () => (await post("/api/pay/paypal", { order })).id as string,
      onApprove: async (data: { orderID?: string }) => {
        const { next } = await post("/api/pay/paypal/confirm", { order, orderId: data.orderID });
        window.location.href = next;
      },
      onError: fail,
    });
    buttons.render(target).catch(fail);
    return () => { buttons.close?.(); };
  }, [ready, order, monthly, onError]);

  return <div ref={box} className="min-h-12" />;
}
