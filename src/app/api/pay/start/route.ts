import { NextResponse } from "next/server";
import { adminClient, safeError } from "@/lib/supabase/admin";
import { linkBySlug, linksByIds, offerOpen, orderById, stripe, stripeIntent } from "@/lib/pay";
import type Stripe from "stripe";

/**
 * She tapped Pay (or PayPal): save her details (so an unfinished checkout can be followed up) and, for Stripe, make
 * the payment the page then finishes. December 13: everything is on one screen now.
 */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { slug?: string; first?: string; last?: string; email?: string; phone?: string; order?: string; provider?: string; bumps?: unknown; sp?: string };
    const link = await linkBySlug(String(b.slug ?? ""));
    if (!link || !offerOpen(link)) return NextResponse.json({ error: "This checkout isn't available." }, { status: 404 });
    const first = String(b.first ?? "").trim().slice(0, 60), last = String(b.last ?? "").trim().slice(0, 60);
    const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200), phone = String(b.phone ?? "").trim().slice(0, 30) || null;
    if (!first) return NextResponse.json({ error: "Enter your first name." }, { status: 400 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
    const provider = b.provider === "paypal" ? "paypal" : "stripe";
    // January 1: the add-ons she ticked, only ones this page offers (one-time and open). The total is worked out here.
    const asked = new Set(Array.isArray(b.bumps) ? b.bumps.map(String) : []);
    const bumps = link.kind === "once" && asked.size
      ? (await linksByIds((link.bump_ids ?? []).filter((x) => asked.has(x)))).filter((x) => x.kind === "once" && offerOpen(x)) : [];
    const bumpIds = bumps.map((x) => x.id);
    const total = link.amount_cents + bumps.reduce((a, x) => a + x.amount_cents, 0);
    // January 1: the sales page version she came from (migration 0092; left out if that isn't run yet)
    const sp = /^[a-z0-9-]{1,60}\.[A-Z]$/.test(String(b.sp ?? "")) ? String(b.sp) : null;
    const extra: Record<string, unknown> = { ...(bumpIds.length ? { bump_ids: bumpIds } : {}), ...(sp ? { sp } : {}) };
    const same = (o: { amount_cents: number; bump_ids?: string[] | null }) => o.amount_cents === total && (o.bump_ids ?? []).join() === bumpIds.join();
    const db = adminClient();
    const prev = b.order ? await orderById(b.order) : null;

    // Tapping Pay again after a declined card: reuse the same Stripe payment if nothing changed.
    if (provider === "stripe" && prev && prev.status === "started" && prev.link_id === link.id && prev.email === email
      && prev.provider === "stripe" && prev.provider_ref && same(prev)) {
      try {
        const s = stripe();
        let secret: string | null = null;
        if (prev.provider_ref.startsWith("pi_")) {
          const pi = await s.paymentIntents.retrieve(prev.provider_ref);
          if (["requires_payment_method", "requires_confirmation", "requires_action"].includes(pi.status)) secret = pi.client_secret;
        } else if (prev.provider_ref.startsWith("sub_")) {
          const sub = await s.subscriptions.retrieve(prev.provider_ref, { expand: ["latest_invoice.confirmation_secret"] });
          if (sub.status === "incomplete") secret = (sub.latest_invoice as Stripe.Invoice | null)?.confirmation_secret?.client_secret ?? null;
        }
        if (secret) {
          await db.from("checkout_orders").update({ first_name: first, last_name: last || null, phone }).eq("id", prev.id);
          return NextResponse.json({ order: prev.id, clientSecret: secret });
        }
      } catch { /* make a new one below */ }
    }

    let id: string;
    if (prev && prev.status === "started" && prev.link_id === link.id) {
      id = prev.id;
      const row = { first_name: first, last_name: last || null, email, phone, provider: null, provider_ref: null, amount_cents: total, ...(bumpIds.length || prev.bump_ids?.length ? { bump_ids: bumpIds } : {}) };
      const { error: uErr } = await db.from("checkout_orders").update({ ...row, ...(sp ? { sp } : {}) }).eq("id", id);
      if (uErr && sp) await db.from("checkout_orders").update(row).eq("id", id);
    } else {
      const base = { link_id: link.id, first_name: first, last_name: last || null, email, phone, amount_cents: total };
      let { data, error } = await db.from("checkout_orders").insert({ ...base, ...extra }).select("id").single();
      if (error && sp) ({ data, error } = await db.from("checkout_orders").insert({ ...base, ...(bumpIds.length ? { bump_ids: bumpIds } : {}) }).select("id").single());
      if (error) throw error;
      id = data!.id as string;
    }
    const order = (await orderById(id))!;
    const clientSecret = provider === "stripe" ? await stripeIntent(link, order) : null;
    return NextResponse.json({ order: id, clientSecret });
  } catch (e) {
    console.error("checkout start failed", safeError(e));
    return NextResponse.json({ error: "Something went wrong starting the payment. Please try again." }, { status: 500 });
  }
}
