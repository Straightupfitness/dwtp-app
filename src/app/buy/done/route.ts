import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient, safeError } from "@/lib/supabase/admin";
import { confirmPaypal, confirmStripe, orderById } from "@/lib/pay";

/**
 * Where every checkout ends (December 13, Michael): a new client is signed in and starts the program (/start);
 * someone who already has the app goes to her home screen. The automatic sign-in works once, within an hour of
 * paying, and only for an account this payment just made.
 */
export async function GET(req: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  const id = req.nextUrl.searchParams.get("o") ?? "";
  let order = await orderById(id);
  if (!order) return to("/login");
  try {
    if (order.status === "started" && order.provider === "stripe") order = await confirmStripe(order);
    // Back from PayPal: take the payment (PayPal subscriptions have ids starting "I-").
    if (order.status === "started" && order.provider === "paypal" && order.provider_ref)
      order = await confirmPaypal(order, order.provider_ref.startsWith("I-") ? { subscriptionId: order.provider_ref } : { orderId: order.provider_ref });
  } catch (e) { console.error("checkout done: payment check failed", safeError(e)); }
  if (order.status !== "paid") return to(`/buy/thanks?o=${order.id}`);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (me?.role === "coach") return to(`/coach/training?paid=${order.id}`); // Michael testing his own page
    if (user.id === order.client_id) return to(order.new_client ? await firstScreen(order.client_id!) : "/");
  }
  if (!order.new_client) return to("/"); // she already has the app: her home screen (sign in if needed)

  const fresh = order.paid_at && Date.now() - Date.parse(order.paid_at) < 3_600_000;
  const db = adminClient();
  const { data: claim } = fresh
    ? await db.from("checkout_orders").update({ signed_in: true }).eq("id", order.id).eq("signed_in", false).select("id").maybeSingle()
    : { data: null };
  if (!claim) return to(`/buy/thanks?o=${order.id}`); // the welcome email has her sign-in link
  const { data: p } = await db.from("profiles").select("email").eq("id", order.client_id!).single();
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: p!.email! });
  if (error || !data?.properties?.hashed_token) { console.error("checkout sign-in failed", safeError(error)); return to(`/buy/thanks?o=${order.id}`); }
  if (user) await supabase.auth.signOut({ scope: "local" });
  const { error: vErr } = await supabase.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  return to(vErr ? `/buy/thanks?o=${order.id}` : await firstScreen(order.client_id!)); // ?paid=1: confetti on Start here
}

/** A new program client starts at /start; a Blinking Method buyer at her challenge, with the thank-you video on top. */
async function firstScreen(userId: string) {
  const { data } = await adminClient().from("profiles").select("role").eq("id", userId).maybeSingle();
  return data?.role === "buyer" ? "/challenge?paid=1" : "/start?paid=1";
}
