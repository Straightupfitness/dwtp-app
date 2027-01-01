import type { Metadata } from "next";
import { dollars, linksByIds, offerOpen, pageBySlug, priceLine, type CheckoutLink } from "@/lib/pay";
import { adminClient } from "@/lib/supabase/admin";
import { videoPublicUrl } from "@/lib/videos";
import BuyChoice from "../../buy/[slug]/BuyChoice";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await pageBySlug((await params).slug);
  return { title: page ? `Hi ${page.first_name}! · Straight-Up Fitness` : "Straight-Up Fitness", robots: { index: false, follow: false } };
}

/**
 * December 31 (Michael): a checkout page for one person. "Hi John!", a line, a glowing arrow down to Michael's short
 * video for him, then "Choose your option" with his offers and the usual payment form.
 */
export default async function PersonalPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = await pageBySlug((await params).slug);
  const links = page ? (await linksByIds(page.link_ids)).filter(offerOpen) : [];
  if (!page || !links.length) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase">This page isn&apos;t available</h1>
        <p className="text-[15px] text-[#a8a8a8]">The link may have expired. Text Michael and he&apos;ll send you a new one.</p>
      </main>
    );
  }
  const test = (process.env.STRIPE_SECRET_KEY ?? "").includes("_test_");
  // December 31 (Michael): on these pages a monthly offer is just "Monthly", and paying in full says what it saves
  // against paying monthly for the same length ("Save $185 when paying in full").
  const productIds = [...new Set(links.map((l) => l.product_id).filter((x): x is string => !!x))];
  const { data: products } = productIds.length ? await adminClient().from("checkout_products").select("id, weeks").in("id", productIds) : { data: [] };
  const weeksOf = new Map((products ?? []).map((p) => [p.id as string, p.weeks as number | null]));
  const monthly = links.find((l) => l.kind === "monthly");
  const label = (l: CheckoutLink) => {
    if (l.kind === "monthly") return "Monthly";
    const weeks = l.product_id ? weeksOf.get(l.product_id) : null;
    const months = weeks ? Math.round(weeks / (52 / 12)) : 0;
    const save = monthly && months ? monthly.amount_cents * months - l.amount_cents : 0;
    return save > 0 ? `Save ${dollars(save)} when paying in full` : l.name;
  };
  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-16 pt-8">
      {test && <p className="mb-4 rounded-lg bg-[#7c3aed] px-3 py-2 text-center text-[13px] text-white">Test mode: no real money is charged.</p>}
      <p className="text-xs uppercase tracking-[0.15em] text-accent">Straight-Up Fitness</p>
      <h1 className="mt-1 font-[family-name:var(--font-display)] text-[44px] uppercase leading-none">Hi {page.first_name}!</h1>
      <p className="mt-3 text-[18px] leading-snug text-[#d8d8d8]">Here&apos;s a quick video for you with your options for continuing:</p>

      <div className="flex justify-center py-2" aria-hidden>
        <svg viewBox="0 0 60 90" className="h-[72px] w-12 animate-bounce text-[#ffb52e] [filter:drop-shadow(0_0_6px_#ffb52e)_drop-shadow(0_0_14px_#ff8a00)]">
          <path d="M30 4 V74 M10 54 L30 78 L50 54" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      {page.video_path ? (
        <video src={videoPublicUrl(page.video_path)} controls playsInline preload="metadata"
          className={`mx-auto block w-full rounded-2xl border border-border bg-black shadow-[0_0_28px_rgba(255,160,40,0.25)] ${page.video_portrait === false ? "aspect-video" : "max-h-[78dvh] w-auto"}`} />
      ) : (
        <div className="grid aspect-[9/12] place-items-center rounded-2xl border border-border bg-[#141414] text-[15px] text-[#8a8a8a]">Michael&apos;s video is on its way.</div>
      )}

      <h2 className="mt-10 font-[family-name:var(--font-display)] text-3xl uppercase leading-tight">Choose your option</h2>
      <BuyChoice
        heading={false}
        big
        options={links.map((l) => ({
          slug: l.slug, name: label(l), price: priceLine(l), monthly: l.kind === "monthly", amountCents: l.amount_cents,
          payLabel: l.kind === "monthly" ? `Subscribe · ${dollars(l.amount_cents)} a month` : `Pay ${dollars(l.amount_cents)}`,
        }))}
        emailNote="Use the email you use for the app."
        stripeKey={process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || null}
        paypalId={process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID?.trim() || null}
      />
      <p className="mt-10 text-center text-[12px] text-[#6a6a6a]">© {new Date().getFullYear()} Straight-Up Fitness, LLC · Payments are processed securely by Stripe and PayPal.</p>
    </main>
  );
}
