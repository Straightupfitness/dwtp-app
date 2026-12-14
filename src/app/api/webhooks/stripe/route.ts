import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { adminClient, safeError } from "@/lib/supabase/admin";
import { confirmStripe, orderById, stripe, type CheckoutOrder } from "@/lib/pay";

/**
 * Stripe's notices (December 13). Her browser usually gets there first (/buy/done); this makes sure the sale is
 * recorded even if she closes the page. Events: payment_intent.succeeded (pay in full) and invoice.paid (monthly).
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }
  try {
    let order: CheckoutOrder | null = null;
    if (event.type === "payment_intent.succeeded") {
      const id = event.data.object.metadata?.dwtp_order;
      if (id) order = await orderById(id);
    } else if (event.type === "invoice.paid") {
      const sub = event.data.object.parent?.subscription_details?.subscription;
      const subId = typeof sub === "string" ? sub : sub?.id;
      if (subId) {
        const { data } = await adminClient().from("checkout_orders").select("*").eq("provider_ref", subId).maybeSingle();
        order = data as CheckoutOrder | null;
      }
    }
    if (order) await confirmStripe(order);
  } catch (e) {
    console.error("stripe webhook failed", safeError(e));
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
