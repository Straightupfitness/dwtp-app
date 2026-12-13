/**
 * December 13 (Michael): his own checkout, replacing SamCart. One page per link (/buy/<slug>), one price per page.
 * Stripe: card, Apple Pay, Google Pay, Affirm, Klarna, Afterpay (whichever are on in his Stripe settings).
 * PayPal: straight to his PayPal Business account (PayPal through Stripe is Europe-only).
 * Keys live only in Vercel: STRIPE_SECRET_KEY, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET,
 * NEXT_PUBLIC_PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_LIVE=1 once he switches PayPal to live.
 */
import "server-only";
import Stripe from "stripe";
import { adminClient, safeError } from "./supabase/admin";
import { appUrl, sendWelcome } from "./invite";
import { coachIds, notify } from "./notify";
import { dollars, priceLine } from "./price";

export type CheckoutLink = {
  id: string; slug: string; name: string; kind: "once" | "monthly"; amount_cents: number; payments: number | null;
  active: boolean; paypal_plan_id: string | null; created_at: string;
};
export type CheckoutOrder = {
  id: string; link_id: string | null; first_name: string | null; last_name: string | null; email: string; phone: string | null;
  amount_cents: number; status: "started" | "paid" | "refunded"; provider: "stripe" | "paypal" | null; provider_ref: string | null;
  method: string | null; client_id: string | null; new_client: boolean; signed_in: boolean; paid_at: string | null; created_at: string;
};

export { dollars, priceLine };

export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY?.replace(/\s+/g, "");
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set in Vercel.");
  return new Stripe(key);
}
export const stripeTestMode = () => (process.env.STRIPE_SECRET_KEY ?? "").includes("_test_");

export async function linkBySlug(slug: string) {
  const { data } = await adminClient().from("checkout_links").select("*").eq("slug", slug).maybeSingle();
  return (data as CheckoutLink | null) ?? null;
}
export async function orderById(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data } = await adminClient().from("checkout_orders").select("*").eq("id", id).maybeSingle();
  return (data as CheckoutOrder | null) ?? null;
}

/* ---------------- Stripe ---------------- */

/** The Stripe checkout for one order (embedded on his page). */
export async function stripeSession(link: CheckoutLink, order: CheckoutOrder) {
  const s = stripe();
  const name = [order.first_name, order.last_name].filter(Boolean).join(" ");
  const customer = await s.customers.create({ email: order.email, name: name || undefined, phone: order.phone || undefined, metadata: { dwtp_order: order.id } });
  const session = await s.checkout.sessions.create({
    ui_mode: "embedded_page",
    mode: link.kind === "monthly" ? "subscription" : "payment",
    customer: customer.id,
    client_reference_id: order.id,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "usd", unit_amount: link.amount_cents, product_data: { name: link.name },
        ...(link.kind === "monthly" ? { recurring: { interval: "month" as const } } : {}),
      },
    }],
    metadata: { dwtp_order: order.id, dwtp_link: link.id },
    ...(link.kind === "monthly"
      ? { subscription_data: { metadata: { dwtp_order: order.id, dwtp_link: link.id } } }
      : { payment_intent_data: { metadata: { dwtp_order: order.id, dwtp_link: link.id } } }),
    return_url: `${appUrl()}/buy/done?o=${order.id}`,
  });
  await adminClient().from("checkout_orders").update({ provider: "stripe", provider_ref: session.id }).eq("id", order.id);
  return session.client_secret!;
}

/** Check with Stripe whether an order's checkout is paid, and if so finish it. */
export async function confirmStripe(order: CheckoutOrder, sessionId?: string) {
  const id = sessionId ?? (order.provider === "stripe" ? order.provider_ref : null);
  if (order.status !== "started" || !id) return order;
  const s = stripe();
  const session = await s.checkout.sessions.retrieve(id, { expand: ["payment_intent.payment_method", "subscription.default_payment_method"] });
  if (session.client_reference_id !== order.id) return order;
  if (sessionId && order.provider_ref !== sessionId) await adminClient().from("checkout_orders").update({ provider: "stripe", provider_ref: sessionId }).eq("id", order.id);
  if (session.status !== "complete" || !["paid", "no_payment_required"].includes(session.payment_status)) return order;
  let pm = (typeof session.payment_intent === "object" ? session.payment_intent?.payment_method
    : typeof session.subscription === "object" ? session.subscription?.default_payment_method : null) as Stripe.PaymentMethod | null;
  // Monthly: Stripe may keep the card on the customer instead of the subscription.
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  if (!pm?.type && customerId) pm = (await s.customers.listPaymentMethods(customerId, { limit: 1 }).catch(() => null))?.data[0] ?? null;
  // Monthly with a set number of payments: stop after the last one.
  const link = order.link_id ? (await adminClient().from("checkout_links").select("*").eq("id", order.link_id).maybeSingle()).data as CheckoutLink | null : null;
  if (link?.kind === "monthly" && link.payments && typeof session.subscription === "object" && session.subscription && !session.subscription.cancel_at) {
    const start = new Date(session.subscription.start_date * 1000);
    const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + link.payments - 1); end.setUTCDate(end.getUTCDate() + 3);
    await s.subscriptions.update(session.subscription.id, { cancel_at: Math.floor(end.getTime() / 1000) }).catch((e) => console.error("stripe cancel_at failed", safeError(e)));
  }
  return markPaid(order, { method: pm?.type ?? null, phone: session.customer_details?.phone ?? null });
}

/* ---------------- PayPal ---------------- */

const paypalBase = () => (process.env.PAYPAL_LIVE === "1" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
async function paypalToken() {
  const id = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID?.trim(), secret = process.env.PAYPAL_CLIENT_SECRET?.replace(/\s+/g, "");
  if (!id || !secret) throw new Error("PayPal keys are not set in Vercel.");
  const r = await fetch(`${paypalBase()}/v1/oauth2/token`, {
    method: "POST", body: "grant_type=client_credentials",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
  });
  if (!r.ok) throw new Error(`PayPal sign-in failed (${r.status}). Check the PayPal keys in Vercel.`);
  return ((await r.json()) as { access_token: string }).access_token;
}
async function paypal<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`${paypalBase()}${path}`, {
    method: init.method ?? "GET", body: init.body ? JSON.stringify(init.body) : undefined,
    headers: { Authorization: `Bearer ${await paypalToken()}`, "Content-Type": "application/json", Prefer: "return=representation" },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`PayPal ${path} failed (${r.status}): ${JSON.stringify(j).slice(0, 300)}`);
  return j as T;
}

/** A one-time PayPal order for this checkout. */
export async function paypalOrder(link: CheckoutLink, order: CheckoutOrder) {
  const o = await paypal<{ id: string }>("/v2/checkout/orders", { method: "POST", body: {
    intent: "CAPTURE",
    purchase_units: [{ custom_id: order.id, description: link.name.slice(0, 127), amount: { currency_code: "USD", value: (link.amount_cents / 100).toFixed(2) } }],
    payment_source: { paypal: { experience_context: { shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW", brand_name: "Straight-Up Fitness" } } },
  } });
  await adminClient().from("checkout_orders").update({ provider: "paypal", provider_ref: o.id }).eq("id", order.id);
  return o.id;
}

/** The PayPal monthly plan for a link (made once, the first time someone picks PayPal). */
export async function paypalPlan(link: CheckoutLink) {
  if (link.paypal_plan_id) return link.paypal_plan_id;
  const product = await paypal<{ id: string }>("/v1/catalogs/products", { method: "POST", body: { name: link.name.slice(0, 127), type: "SERVICE" } });
  const plan = await paypal<{ id: string }>("/v1/billing/plans", { method: "POST", body: {
    product_id: product.id, name: link.name.slice(0, 127),
    billing_cycles: [{ frequency: { interval_unit: "MONTH", interval_count: 1 }, tenure_type: "REGULAR", sequence: 1, total_cycles: link.payments ?? 0,
      pricing_scheme: { fixed_price: { value: (link.amount_cents / 100).toFixed(2), currency_code: "USD" } } }],
    payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 2 },
  } });
  await adminClient().from("checkout_links").update({ paypal_plan_id: plan.id }).eq("id", link.id);
  return plan.id;
}

/** After PayPal approves: capture the one-time payment or check the subscription, then finish the order. */
export async function confirmPaypal(order: CheckoutOrder, ref: { orderId?: string; subscriptionId?: string }) {
  if (order.status !== "started") return order;
  const db = adminClient();
  if (ref.orderId) {
    if (order.provider_ref !== ref.orderId) return order;
    let o = await paypal<{ status: string }>(`/v2/checkout/orders/${encodeURIComponent(ref.orderId)}`);
    if (o.status === "APPROVED") o = await paypal<{ status: string }>(`/v2/checkout/orders/${encodeURIComponent(ref.orderId)}/capture`, { method: "POST", body: {} });
    if (o.status !== "COMPLETED") return order;
    return markPaid(order, { method: "paypal", phone: null });
  }
  if (ref.subscriptionId) {
    const sub = await paypal<{ status: string; custom_id?: string; plan_id: string }>(`/v1/billing/subscriptions/${encodeURIComponent(ref.subscriptionId)}`);
    if (sub.custom_id !== order.id || !["ACTIVE", "APPROVED"].includes(sub.status)) return order;
    const { error } = await db.from("checkout_orders").update({ provider: "paypal", provider_ref: ref.subscriptionId }).eq("id", order.id);
    if (error) return order;
    return markPaid({ ...order, provider: "paypal", provider_ref: ref.subscriptionId }, { method: "paypal", phone: null });
  }
  return order;
}

/* ---------------- After payment ---------------- */

/**
 * Paid: mark the order (once, even if Stripe's notice and her browser arrive together), find her account by email
 * or make one, and tell Michael.
 */
async function markPaid(order: CheckoutOrder, extra: { method: string | null; phone: string | null }) {
  const db = adminClient();
  const { data: claimed } = await db.from("checkout_orders")
    .update({ status: "paid", paid_at: new Date().toISOString(), method: extra.method, phone: order.phone ?? extra.phone })
    .eq("id", order.id).eq("status", "started").select("*").maybeSingle();
  if (!claimed) return (await orderById(order.id)) ?? order; // already done by the other one
  const o = claimed as CheckoutOrder;
  const email = o.email.trim().toLowerCase();
  const like = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const name = [o.first_name, o.last_name].filter(Boolean).join(" ").trim() || email;

  let clientId: string | null = null, isNew = false;
  const { data: existing } = await db.from("profiles").select("id").ilike("email", like).limit(1).maybeSingle();
  if (existing) clientId = existing.id as string;
  else {
    const { data: created, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name } });
    if (created?.user) {
      clientId = created.user.id; isNew = true;
      await db.from("profiles").upsert({ id: clientId, email, full_name: name, role: "client", status: "onboarding", program_start: null, phone: o.phone });
      await sendWelcome(clientId, email, name).catch((e) => console.error("checkout welcome failed", safeError(e)));
    } else {
      console.error("checkout createUser failed", safeError(error));
      const { data: again } = await db.from("profiles").select("id").ilike("email", like).limit(1).maybeSingle();
      clientId = (again?.id as string | undefined) ?? null;
    }
  }
  await db.from("checkout_orders").update({ client_id: clientId, new_client: isNew }).eq("id", o.id);

  const { data: link } = o.link_id ? await db.from("checkout_links").select("name, kind, amount_cents, payments").eq("id", o.link_id).maybeSingle() : { data: null };
  const what = link ? `${link.name} (${priceLine(link as CheckoutLink)})` : dollars(o.amount_cents);
  await notify(await coachIds(), {
    title: `💳 New sale: ${dollars(o.amount_cents)}`,
    body: `${name} bought ${what}${isNew ? ". Her app account is ready." : "."}`,
    url: clientId ? `/coach/clients/${clientId}` : "/coach/checkout",
  }).catch(() => {});
  return { ...o, client_id: clientId, new_client: isNew };
}
