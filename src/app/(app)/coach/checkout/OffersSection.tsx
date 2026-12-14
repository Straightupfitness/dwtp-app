import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/invite";
import { laNow, type CheckoutLink, type CheckoutOrder, type CheckoutProduct } from "@/lib/pay";
import CheckoutAdmin from "./CheckoutAdmin";

/** December 13 (Michael): Admin → Offers (his checkout pages, grouped by product), with every sale. */
export default async function OffersSection({ paid }: { paid: string | null }) {
  const supabase = await createClient();
  const [{ data: products }, { data: links }, { data: orders }] = await Promise.all([
    supabase.from("checkout_products").select("*").order("position"),
    supabase.from("checkout_links").select("*").order("created_at", { ascending: false }),
    supabase.from("checkout_orders").select("*").order("created_at", { ascending: false }).limit(300),
  ]);
  const env = {
    stripe: !!process.env.STRIPE_SECRET_KEY && !!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    stripeTest: (process.env.STRIPE_SECRET_KEY ?? "").includes("_test_"),
    webhook: !!process.env.STRIPE_WEBHOOK_SECRET,
    paypal: !!process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID && !!process.env.PAYPAL_CLIENT_SECRET,
    paypalLive: process.env.PAYPAL_LIVE === "1",
  };
  const cutoff = new Date(new Date().getTime() - 30 * 60_000).toISOString();
  return (
    <CheckoutAdmin products={(products ?? []) as CheckoutProduct[]} links={(links ?? []) as CheckoutLink[]} orders={(orders ?? []) as CheckoutOrder[]}
      base={`${appUrl()}/buy/`} env={env} paid={paid} cutoff={cutoff} today={laNow().date} />
  );
}
