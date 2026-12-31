import type { Metadata } from "next";
import { dollars, linkBySlug, offerOpen, priceLine } from "@/lib/pay";
import BuyChoice from "./BuyChoice";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const link = await linkBySlug((await params).slug);
  return { title: link && offerOpen(link) ? `${link.name} · Straight-Up Fitness` : "Straight-Up Fitness", robots: { index: false } };
}

/** December 13 (Michael): one checkout page per link, one price per page. Replaces his SamCart pages. */
export default async function BuyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ or?: string }> }) {
  const link = await linkBySlug((await params).slug);
  // December 31 (Michael): /buy/<slug>?or=<other-slug> shows both prices on one page (e.g. monthly or 6 months up front).
  const orSlugs = String((await searchParams).or ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 2);
  const others = (await Promise.all(orSlugs.map(linkBySlug))).filter((l): l is NonNullable<typeof l> => !!l && offerOpen(l) && l.id !== link?.id);
  if (!link || !offerOpen(link)) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase">This page isn&apos;t available</h1>
        <p className="text-[15px] text-[#a8a8a8]">The link may have expired. Text or email Michael and he&apos;ll send you a new one.</p>
        <a href="mailto:michael@straightupfitness.com" className="mx-auto mt-2 inline-grid min-h-12 place-items-center rounded-xl bg-accent px-6 font-semibold text-black">Email Michael</a>
      </main>
    );
  }
  const test = (process.env.STRIPE_SECRET_KEY ?? "").includes("_test_") || (!!process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID && process.env.PAYPAL_LIVE !== "1");
  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-16 pt-8">
      {test && <p className="mb-4 rounded-lg bg-[#7c3aed] px-3 py-2 text-center text-[13px] text-white">Test mode: no real money is charged.</p>}
      <p className="text-xs uppercase tracking-[0.15em] text-accent">Straight-Up Fitness</p>
      {others.length === 0 && (
        <>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-3xl uppercase leading-tight">{link.name}</h1>
          <p className="mt-2 text-2xl font-semibold">{priceLine(link)}</p>
        </>
      )}
      <BuyChoice
        options={[link, ...others].map((l) => ({
          slug: l.slug, name: l.name, price: priceLine(l), monthly: l.kind === "monthly", amountCents: l.amount_cents,
          payLabel: l.kind === "monthly" ? `Subscribe · ${dollars(l.amount_cents)} a month` : `Pay ${dollars(l.amount_cents)}`,
        }))}
        stripeKey={process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || null}
        paypalId={process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID?.trim() || null}
      />
      <p className="mt-10 text-center text-[12px] text-[#6a6a6a]">© {new Date().getFullYear()} Straight-Up Fitness, LLC · Payments are processed securely by Stripe and PayPal.</p>
    </main>
  );
}
