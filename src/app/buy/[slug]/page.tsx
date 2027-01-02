import type { Metadata } from "next";
import { dollars, linkBySlug, linksByIds, offerOpen, priceLine, type CheckoutLink } from "@/lib/pay";
import BuyChoice from "./BuyChoice";
import BuyForm, { type Bump } from "./BuyForm";
import PageText from "./PageText";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const link = await linkBySlug((await params).slug);
  return { title: link && offerOpen(link) ? `${link.name} · Straight-Up Fitness` : "Straight-Up Fitness", robots: { index: false } };
}

/** December 13 (Michael): one checkout page per link, one price per page. Replaces his SamCart pages. */
export default async function BuyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ or?: string; sp?: string }> }) {
  const link = await linkBySlug((await params).slug);
  // January 1, 2027: the sales page version she came from ("blinking-method.A"), kept on her order
  const spRaw = String((await searchParams).sp ?? "");
  const sp = /^[a-z0-9-]{1,60}\.[A-Z]$/.test(spRaw) ? spRaw : null;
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
  const page = link.page ?? null;
  if (page && others.length === 0) return <OrderPage link={link} test={test} sp={sp} />;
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
        sp={sp}
      />
      <p className="mt-10 text-center text-[12px] text-[#6a6a6a]">© {new Date().getFullYear()} Straight-Up Fitness, LLC · Payments are processed securely by Stripe and PayPal.</p>
    </main>
  );
}

/**
 * January 1, 2027 (Michael): an order page written in Admin → Offers (his Blinking Method order page, moved off Go
 * High Level): his words on top, the order box with the add-ons he picked, then more words underneath. "cream" is
 * the look of his Blinking Method sales page (cream, orange, Playfair Display).
 */
async function OrderPage({ link, test, sp }: { link: CheckoutLink; test: boolean; sp: string | null }) {
  const page = link.page!;
  const light = page.look === "cream";
  const bumps: Bump[] = link.kind === "once"
    ? (await linksByIds(link.bump_ids ?? [])).filter((b) => b.kind === "once" && offerOpen(b)).map((b) => ({
      id: b.id, title: b.page?.bump_title || `Yes, add "${b.name}" to my order for ${dollars(b.amount_cents)}`,
      text: b.page?.bump_text ?? "", image: b.page?.bump_image || null, cents: b.amount_cents,
    }))
    : [];
  const wrap = light ? "bg-[#FAF8F3] text-[#1d1d1d] font-[family-name:var(--font-order-body)] text-[17px] sm:text-[19px]" : "";
  const card = light ? "rounded-3xl border border-[#eadfca] bg-white p-4 shadow-[0_10px_30px_rgba(120,90,40,0.12)] sm:p-6" : "rounded-3xl border border-border p-4 sm:p-6";
  return (
    <div className={`min-h-dvh ${wrap}`} style={light ? { ["--font-order-head" as string]: "'Playfair Display', Georgia, serif", ["--font-order-body" as string]: "'Noto Serif Georgian', Georgia, serif" } : undefined}>
      {/* eslint-disable-next-line @next/next/no-page-custom-font -- only his cream order pages use these fonts */}
      {light && <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Noto+Serif+Georgian:wght@500;700&display=swap" precedence="default" />}
      {light && <div className="h-3 bg-[#FFCC75]" />}
      <main className="mx-auto max-w-[680px] px-4 pb-16 pt-6 sm:pt-10">
        {test && <p className="mb-4 rounded-lg bg-[#7c3aed] px-3 py-2 text-center text-[13px] text-white">Test mode: no real money is charged.</p>}
        <PageText text={page.top} light={light} />
        <section id="order" className={`mt-8 ${card}`}>
          <div className="text-center">
            <p className={light ? "font-[family-name:var(--font-order-head)] text-[24px] font-bold leading-tight sm:text-[30px]" : "font-[family-name:var(--font-display)] text-3xl uppercase leading-tight"}>{link.name}</p>
            <p className={`mt-1 text-[34px] font-bold ${light ? "text-[#1f9d55]" : "text-accent"}`}>{priceLine(link)}</p>
            {page.price_note && <p className={`text-[14px] ${light ? "text-[#5b5b5b]" : "text-dim"}`}>{page.price_note}</p>}
          </div>
          <BuyForm light={light} slug={link.slug} monthly={link.kind === "monthly"} amountCents={link.amount_cents}
            payLabel={link.kind === "monthly" ? `Subscribe · ${dollars(link.amount_cents)} a month` : `Pay ${dollars(link.amount_cents)}`}
            stripeKey={process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || null} paypalId={process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID?.trim() || null}
            emailNote="Use the email you want for your app login." bumps={bumps} bumpsIntro={page.bumps_intro} button={page.button} under={page.under} sp={sp} />
        </section>
        {page.bottom && <div className="mt-10"><PageText text={page.bottom} light={light} /></div>}
        <p className={`mt-12 text-center text-[12px] ${light ? "text-[#8a8275]" : "text-[#6a6a6a]"}`}>© {new Date().getFullYear()} Straight-Up Fitness, LLC · Payments are processed securely by Stripe and PayPal.</p>
      </main>
    </div>
  );
}
