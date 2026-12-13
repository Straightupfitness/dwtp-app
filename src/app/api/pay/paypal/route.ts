import { NextResponse } from "next/server";
import { safeError } from "@/lib/supabase/admin";
import { orderById, paypalOrder, paypalPlan, type CheckoutLink } from "@/lib/pay";
import { adminClient } from "@/lib/supabase/admin";

/** She picked PayPal: a one-time PayPal order, or the plan for a monthly link. */
export async function POST(req: Request) {
  try {
    const { order: id } = (await req.json()) as { order?: string };
    const order = await orderById(String(id ?? ""));
    if (!order || order.status !== "started" || !order.link_id) return NextResponse.json({ error: "This checkout has expired. Please reload the page." }, { status: 400 });
    const { data: link } = await adminClient().from("checkout_links").select("*").eq("id", order.link_id).single();
    if (!link?.active) return NextResponse.json({ error: "This checkout isn't available." }, { status: 404 });
    const l = link as CheckoutLink;
    if (l.kind === "monthly") return NextResponse.json({ planId: await paypalPlan(l) });
    return NextResponse.json({ id: await paypalOrder(l, order) });
  } catch (e) {
    console.error("paypal start failed", safeError(e));
    return NextResponse.json({ error: "PayPal isn't available right now. Please use another way to pay." }, { status: 500 });
  }
}
