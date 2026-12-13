import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/invite";
import type { CheckoutLink, CheckoutOrder } from "@/lib/pay";
import CheckoutAdmin from "./CheckoutAdmin";

/** December 13 (Michael): his checkout pages (replacing SamCart) and every sale and unfinished checkout. */
export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") redirect("/today");
  const { paid } = await searchParams;
  const [{ data: links }, { data: orders }] = await Promise.all([
    supabase.from("checkout_links").select("*").order("created_at", { ascending: false }),
    supabase.from("checkout_orders").select("*").order("created_at", { ascending: false }).limit(300),
  ]);
  const cutoff = new Date(new Date().getTime() - 30 * 60_000).toISOString();
  const env = {
    stripe: !!process.env.STRIPE_SECRET_KEY && !!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    stripeTest: (process.env.STRIPE_SECRET_KEY ?? "").includes("_test_"),
    webhook: !!process.env.STRIPE_WEBHOOK_SECRET,
    paypal: !!process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID && !!process.env.PAYPAL_CLIENT_SECRET,
    paypalLive: process.env.PAYPAL_LIVE === "1",
  };
  return (
    <section className="space-y-5">
      <header>
        <p className="text-xs uppercase tracking-[0.15em] text-accent">Coach</p>
        <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase">Checkout</h1>
        <p className="text-sm text-dim">Your checkout pages. Each link shows one price.</p>
      </header>
      <CheckoutAdmin links={(links ?? []) as CheckoutLink[]} orders={(orders ?? []) as CheckoutOrder[]} base={`${appUrl()}/buy/`} env={env} paid={paid ?? null} cutoff={cutoff} />
    </section>
  );
}
