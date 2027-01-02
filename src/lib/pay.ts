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
  stripe_product_id?: string | null; product_id?: string | null; note?: string | null; ends_on?: string | null;
  page?: OrderPage | null; bump_ids?: string[] | null; // January 1, 2027 (migration 0091)
};
/**
 * January 1, 2027 (Michael): the words and look of an offer's order page (/buy/<slug>), written in Admin → Offers.
 * Text uses a little formatting (see PageText): "# Headline", "- list", "> quote", "![picture](/f/name.jpg)", **bold**.
 * The bump_* fields are what shows next to the checkbox when this offer is an add-on on another offer's page.
 */
export type OrderPage = {
  look?: "dark" | "cream"; top?: string; price_note?: string; button?: string; under?: string; bumps_intro?: string; bottom?: string;
  bump_title?: string; bump_text?: string; bump_image?: string;
};
/** December 31: a checkout page for one person (/hi/<slug>): "Hi <first name>!", his video, then her offers. */
export type CheckoutPage = {
  id: string; slug: string; first_name: string; full_name: string | null; link_ids: string[];
  video_path: string | null; video_portrait: boolean | null; created_at: string;
  script?: string | null; // December 31: the script for his video (teleprompter: Coach → Videos → Record → Personal pages)
};
export type CheckoutProduct = { id: string; name: string; weeks: number | null; position: number; created_at: string };

/** Today's date and the minute of the day in Michael's time zone (Los Angeles). */
export function laNow(d = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute), day: Number(parts.day) };
}
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** An offer past its end date is closed. */
export const offerOpen = (l: Pick<CheckoutLink, "active" | "ends_on">) => l.active && (!l.ends_on || l.ends_on >= laNow().date);
export type CheckoutOrder = {
  id: string; link_id: string | null; first_name: string | null; last_name: string | null; email: string; phone: string | null;
  amount_cents: number; bump_ids?: string[] | null; status: "started" | "paid" | "refunded"; provider: "stripe" | "paypal" | null; provider_ref: string | null;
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
export async function pageBySlug(slug: string) {
  const { data } = await adminClient().from("checkout_pages").select("*").eq("slug", slug).maybeSingle();
  return (data as CheckoutPage | null) ?? null;
}
export async function linksByIds(ids: string[]) {
  if (!ids.length) return [];
  const { data } = await adminClient().from("checkout_links").select("*").in("id", ids);
  const byId = new Map(((data ?? []) as CheckoutLink[]).map((l) => [l.id, l]));
  return ids.map((id) => byId.get(id)).filter((l): l is CheckoutLink => !!l);
}
export async function orderById(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data } = await adminClient().from("checkout_orders").select("*").eq("id", id).maybeSingle();
  return (data as CheckoutOrder | null) ?? null;
}

/* ---------------- Stripe ---------------- */

/**
 * December 13 (Michael wants one screen, like SamCart): the page shows Stripe's payment form straight away; when she
 * taps Pay, this makes the Stripe payment (or monthly subscription) for her order and returns the secret the page
 * uses to finish it.
 */
export async function stripeIntent(link: CheckoutLink, order: CheckoutOrder) {
  const s = stripe();
  const db = adminClient();
  const name = [order.first_name, order.last_name].filter(Boolean).join(" ");
  const meta = { dwtp_order: order.id, dwtp_link: link.id };
  const customer = await s.customers.create({ email: order.email, name: name || undefined, phone: order.phone || undefined, metadata: meta });
  if (link.kind === "once") {
    const pi = await s.paymentIntents.create({
      // January 1: with add-ons the order's amount is the total
      amount: order.amount_cents, currency: "usd", customer: customer.id, description: await orderLabel(link, order), receipt_email: order.email,
      automatic_payment_methods: { enabled: true }, metadata: meta,
    });
    await db.from("checkout_orders").update({ provider: "stripe", provider_ref: pi.id }).eq("id", order.id);
    return pi.client_secret!;
  }
  // Monthly: one Stripe product per page, made the first time.
  let product = (link as CheckoutLink & { stripe_product_id?: string | null }).stripe_product_id ?? null;
  if (!product) {
    product = (await s.products.create({ name: link.name, metadata: { dwtp_link: link.id } })).id;
    await db.from("checkout_links").update({ stripe_product_id: product }).eq("id", link.id);
  }
  let cancelAt: number | undefined;
  if (link.payments) { // stop after the last payment
    const end = new Date(); end.setUTCMonth(end.getUTCMonth() + link.payments - 1); end.setUTCDate(end.getUTCDate() + 3);
    cancelAt = Math.floor(end.getTime() / 1000);
  }
  const sub = await s.subscriptions.create({
    customer: customer.id, description: link.name, metadata: meta, cancel_at: cancelAt,
    items: [{ price_data: { currency: "usd", product, unit_amount: link.amount_cents, recurring: { interval: "month" } } }],
    payment_behavior: "default_incomplete", payment_settings: { save_default_payment_method: "on_subscription" },
    expand: ["latest_invoice.confirmation_secret"],
  });
  await db.from("checkout_orders").update({ provider: "stripe", provider_ref: sub.id }).eq("id", order.id);
  const inv = sub.latest_invoice as Stripe.Invoice | null;
  return inv?.confirmation_secret?.client_secret ?? null;
}

/** Check with Stripe whether an order is paid, and if so finish it. */
export async function confirmStripe(order: CheckoutOrder) {
  const ref = order.provider === "stripe" ? order.provider_ref : null;
  if (order.status !== "started" || !ref) return order;
  const s = stripe();
  let pm: Stripe.PaymentMethod | null = null;
  if (ref.startsWith("pi_")) {
    const pi = await s.paymentIntents.retrieve(ref, { expand: ["payment_method"] });
    if (pi.metadata?.dwtp_order !== order.id || pi.status !== "succeeded") return order;
    pm = pi.payment_method as Stripe.PaymentMethod | null;
  } else if (ref.startsWith("sub_")) {
    const sub = await s.subscriptions.retrieve(ref, { expand: ["default_payment_method", "latest_invoice"] });
    // The first invoice paid counts even if Stripe hasn't switched the subscription to "active" yet (a second or two).
    const firstPaid = (sub.latest_invoice as Stripe.Invoice | null)?.status === "paid";
    if (sub.metadata?.dwtp_order !== order.id || !(["active", "trialing"].includes(sub.status) || firstPaid)) return order;
    pm = sub.default_payment_method as Stripe.PaymentMethod | null;
    const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
    if (!pm?.type) pm = (await s.customers.listPaymentMethods(customerId, { limit: 1 }).catch(() => null))?.data[0] ?? null;
  } else return order;
  return markPaid(order, { method: pm?.type ?? null, phone: null });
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

/**
 * December 13 (Michael): PayPal is a choice in the same list as Klarna and Afterpay. Tapping Pay sends her to PayPal
 * (where she can pay now or pick Pay Later); PayPal sends her back to /buy/done, which takes the payment.
 * Returns the PayPal page to send her to.
 */
export async function paypalStart(link: CheckoutLink, order: CheckoutOrder) {
  const back = `${appUrl()}/buy/done?o=${order.id}`, cancel = `${appUrl()}/buy/${link.slug}`;
  const db = adminClient();
  type Links = { links?: { rel: string; href: string }[] };
  if (link.kind === "monthly") {
    const plan = await paypalPlan(link);
    const sub = await paypal<{ id: string } & Links>("/v1/billing/subscriptions", { method: "POST", body: {
      plan_id: plan, custom_id: order.id,
      subscriber: { email_address: order.email, name: { given_name: order.first_name ?? undefined, surname: order.last_name ?? undefined } },
      application_context: { brand_name: "Straight-Up Fitness", shipping_preference: "NO_SHIPPING", user_action: "SUBSCRIBE_NOW", return_url: back, cancel_url: cancel },
    } });
    await db.from("checkout_orders").update({ provider: "paypal", provider_ref: sub.id }).eq("id", order.id);
    return sub.links?.find((l) => l.rel === "approve")?.href ?? null;
  }
  const o = await paypal<{ id: string } & Links>("/v2/checkout/orders", { method: "POST", body: {
    intent: "CAPTURE",
    purchase_units: [{ custom_id: order.id, description: (await orderLabel(link, order)).slice(0, 127), amount: { currency_code: "USD", value: (order.amount_cents / 100).toFixed(2) } }],
    payment_source: { paypal: {
      email_address: order.email,
      experience_context: { shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW", brand_name: "Straight-Up Fitness", return_url: back, cancel_url: cancel },
    } },
  } });
  await db.from("checkout_orders").update({ provider: "paypal", provider_ref: o.id }).eq("id", order.id);
  return o.links?.find((l) => l.rel === "payer-action")?.href ?? null;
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

/** The add-on offers she ticked (January 1). */
export async function orderBumps(order: Pick<CheckoutOrder, "bump_ids">) {
  return order.bump_ids?.length ? linksByIds(order.bump_ids) : [];
}
/** "The Blinking Method + 40 g Protein Breakfasts + The No-Nap Nap" (her receipt and Michael's sale notice). */
async function orderLabel(link: CheckoutLink, order: CheckoutOrder) {
  return [link.name, ...(await orderBumps(order)).map((b) => b.name)].join(" + ");
}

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

  const { data: link } = o.link_id ? await db.from("checkout_links").select("*").eq("id", o.link_id).maybeSingle() : { data: null };
  // December 30: a low-ticket page (the $27 Blinking Method) makes a buyer account, not a program client.
  const lto = (link as { lto_product_id?: string | null } | null)?.lto_product_id ?? null;

  let clientId: string | null = null, isNew = false;
  const { data: existing } = await db.from("profiles").select("id").ilike("email", like).limit(1).maybeSingle();
  if (existing) clientId = existing.id as string;
  else {
    const { data: created, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name } });
    if (created?.user) {
      clientId = created.user.id; isNew = true;
      await db.from("profiles").upsert({ id: clientId, email, full_name: name, role: lto ? "buyer" : "client", status: lto ? "active" : "onboarding", program_start: null, phone: o.phone });
      await sendWelcome(clientId, email, name, lto ? "challenge" : "program").catch((e) => console.error("checkout welcome failed", safeError(e)));
    } else {
      console.error("checkout createUser failed", safeError(error));
      const { data: again } = await db.from("profiles").select("id").ilike("email", like).limit(1).maybeSingle();
      clientId = (again?.id as string | undefined) ?? null;
    }
  }
  await db.from("checkout_orders").update({ client_id: clientId, new_client: isNew }).eq("id", o.id);
  // January 1: the add-ons she ticked, and (with the Blinking Method) its free bonus, the 7 Mornings Map.
  const bumps = await orderBumps(o);
  const grant = [lto, ...bumps.map((b) => (b as { lto_product_id?: string | null }).lto_product_id ?? null)].filter((x): x is string => !!x);
  if (lto) {
    const { data: front } = await db.from("lto_products").select("role").eq("id", lto).maybeSingle();
    if (front?.role === "front") grant.push(...((await db.from("lto_products").select("id").eq("role", "bonus")).data ?? []).map((p) => p.id as string));
  }
  if (clientId && grant.length) {   // her Day 0 starts now (buying it again later keeps her first start)
    const rows = [...new Set(grant)].map((product_id) => ({ user_id: clientId, product_id, order_id: o.id }));
    const { error: aErr } = await db.from("lto_access").upsert(rows, { onConflict: "user_id,product_id", ignoreDuplicates: true });
    if (aErr) console.error("checkout: challenge access failed", safeError(aErr));
  }

  if (link) await recordSale({ ...o, client_id: clientId }, link as CheckoutLink, name, bumps).catch((e) => console.error("checkout: KPI/calendar record failed", safeError(e)));
  const what = link ? `${[link.name, ...bumps.map((b) => b.name)].join(" + ")} (${bumps.length ? dollars(o.amount_cents) : priceLine(link as CheckoutLink)})` : dollars(o.amount_cents);
  // January 1, 2027 (Michael, used to SamCart's sale emails): every sale also comes by email, push or not.
  const how = ({ card: "Card", paypal: "PayPal", affirm: "Affirm", klarna: "Klarna", afterpay_clearpay: "Afterpay", link: "Link", cashapp: "Cash App", amazon_pay: "Amazon Pay" } as Record<string, string>)[o.method ?? ""] ?? o.method ?? o.provider ?? "";
  await notify(await coachIds(), {
    title: `💳 New sale: ${dollars(o.amount_cents)}`,
    body: `${name} bought ${what}${isNew ? ". Her app account is ready." : "."}`,
    url: clientId ? `/coach/clients/${clientId}` : "/coach/training?offers=1",
    dedupeKey: `sale:${o.id}`,
    email: {
      subject: `💳 New sale: ${dollars(o.amount_cents)} from ${name}`,
      text: [
        `${name} just bought ${what}.`,
        [`Paid: ${dollars(o.amount_cents)}${how ? ` (${how})` : ""}`, `Email: ${o.email}`, o.phone ? `Phone: ${o.phone}` : null,
          isNew ? "Her app account was just made and her welcome email is on its way." : "She already had an app account."].filter(Boolean).join("\n"),
      ].join("\n\n"),
    },
  }).catch(() => {});
  return { ...o, client_id: clientId, new_client: isNew };
}

/**
 * December 13 (Michael): every sale goes into his KPIs and onto his calendar.
 * - Monthly offer: her row on the online client list pays that much a month (payment day = today).
 * - Pay in full for a program (the product has a length in weeks): her row is "paid in full" for those weeks.
 * - Anything else (e.g. a month of private training): a one-time payment.
 * - Calendar (Plan → Schedule): "💳 Sale" at the time it happened.
 */
async function recordSale(o: CheckoutOrder, link: CheckoutLink, name: string, bumps: CheckoutLink[] = []) {
  const db = adminClient();
  const now = laNow();
  const { data: product } = link.product_id ? await db.from("checkout_products").select("*").eq("id", link.product_id).maybeSingle() : { data: null };
  const weeks = (product as CheckoutProduct | null)?.weeks ?? null;

  // Her KPI row: by app account first, then by exact name.
  let kc: { id: string } | null = null;
  if (o.client_id) kc = (await db.from("kpi_clients").select("id").eq("profile_id", o.client_id).limit(1).maybeSingle()).data;
  if (!kc) kc = (await db.from("kpi_clients").select("id").ilike("name", name.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(1).maybeSingle()).data;
  const { data: slots } = await db.from("kpi_slots").select("id, name");
  const online = (slots ?? []).find((s) => /online/i.test(s.name as string))?.id ?? null;

  if (link.kind === "monthly" || weeks) {
    const row: Record<string, unknown> = link.kind === "monthly"
      ? { monthly: link.amount_cents / 100, pay_day: now.day, paid_amount: null, paid_weeks: null, expires_on: link.payments ? addDays(now.date, Math.round(link.payments * 30.44)) : null }
      : { monthly: null, paid_amount: link.amount_cents / 100, paid_weeks: weeks, expires_on: addDays(now.date, 7 * weeks!), pay_day: null };
    row.started_on = now.date;
    if (o.client_id) row.profile_id = o.client_id;
    if (kc) await db.from("kpi_clients").update(row).eq("id", kc.id);
    else await db.from("kpi_clients").insert({ ...row, name, slot_id: online, notes: `Signed up through "${link.name}"` });
  } else {
    await db.from("kpi_payments").insert({ name, client_id: kc?.id ?? null, amount: link.amount_cents / 100, paid_on: now.date, notes: link.name });
  }
  // January 1: each add-on she ticked is its own one-time payment in KPIs.
  if (bumps.length) await db.from("kpi_payments").insert(bumps.map((b) => ({ name, client_id: kc?.id ?? null, amount: b.amount_cents / 100, paid_on: now.date, notes: `${b.name} (add-on)` })));

  await db.from("kpi_events").insert({
    title: `💳 Sale: ${name} · ${bumps.length ? `${dollars(o.amount_cents)} (with ${bumps.length} add-on${bumps.length > 1 ? "s" : ""})` : priceLine(link)}`, kind: "once", on_date: now.date, start_min: Math.min(now.min, 1439 - 15), minutes: 15,
    icon: "💳", note: link.name,
  });
}
