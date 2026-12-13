import { NextResponse } from "next/server";
import { safeError } from "@/lib/supabase/admin";
import { confirmStripe, orderById, stripe } from "@/lib/pay";

/**
 * Stripe's notice that a checkout finished (December 13). Her browser usually gets there first (/buy/done); this
 * makes sure the sale is recorded even if she closes the page.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const body = await req.text();
  let event;
  try {
    event = stripe().webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }
  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object;
      const order = session.client_reference_id ? await orderById(session.client_reference_id) : null;
      if (order) await confirmStripe(order, session.id);
    }
  } catch (e) {
    console.error("stripe webhook failed", safeError(e));
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
