import { NextResponse } from "next/server";
import { adminClient, safeError } from "@/lib/supabase/admin";
import { offerOpen, orderById, paypalStart, type CheckoutLink } from "@/lib/pay";

/** She picked PayPal and tapped Pay: make the PayPal order (or monthly subscription) and send her to PayPal. */
export async function POST(req: Request) {
  try {
    const { order: id } = (await req.json()) as { order?: string };
    const order = await orderById(String(id ?? ""));
    if (!order || order.status !== "started" || !order.link_id) return NextResponse.json({ error: "This checkout has expired. Please reload the page." }, { status: 400 });
    const { data: link } = await adminClient().from("checkout_links").select("*").eq("id", order.link_id).single();
    if (!link || !offerOpen(link as CheckoutLink)) return NextResponse.json({ error: "This checkout isn't available." }, { status: 404 });
    const url = await paypalStart(link as CheckoutLink, order);
    if (!url) throw new Error("PayPal gave no approval link");
    return NextResponse.json({ url });
  } catch (e) {
    console.error("paypal start failed", safeError(e));
    return NextResponse.json({ error: "PayPal isn't available right now. Please use another way to pay." }, { status: 500 });
  }
}
