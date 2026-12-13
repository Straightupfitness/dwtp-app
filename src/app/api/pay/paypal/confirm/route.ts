import { NextResponse } from "next/server";
import { safeError } from "@/lib/supabase/admin";
import { confirmPaypal, orderById } from "@/lib/pay";

/** PayPal approved: take the payment (or check the subscription) and finish her order. */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { order?: string; orderId?: string; subscriptionId?: string };
    const order = await orderById(String(b.order ?? ""));
    if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    const done = await confirmPaypal(order, { orderId: b.orderId, subscriptionId: b.subscriptionId });
    if (done.status !== "paid") return NextResponse.json({ error: "PayPal didn't complete the payment. Please try again." }, { status: 402 });
    return NextResponse.json({ next: `/buy/done?o=${order.id}` });
  } catch (e) {
    console.error("paypal confirm failed", safeError(e));
    return NextResponse.json({ error: "PayPal didn't complete the payment. Please try again." }, { status: 500 });
  }
}
