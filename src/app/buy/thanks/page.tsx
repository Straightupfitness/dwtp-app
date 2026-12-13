import Link from "next/link";
import { orderById } from "@/lib/pay";

/** After paying, when she can't be taken straight in (still processing, or the sign-in link is in her email). */
export default async function Thanks({ searchParams }: { searchParams: Promise<{ o?: string }> }) {
  const { o = "" } = await searchParams;
  const order = await orderById(o);
  const paid = order?.status === "paid";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 text-center">
      <p className="text-xs uppercase tracking-[0.15em] text-accent">Driven Woman Transformation Program</p>
      <h1 className="font-[family-name:var(--font-display)] text-4xl uppercase">{paid ? "You're in" : "Almost there"}</h1>
      <p className="text-[15px] leading-relaxed text-[#a8a8a8]">
        {paid
          ? order?.new_client
            ? <>Thank you{order?.first_name ? `, ${order.first_name}` : ""}. Your payment went through. I just emailed you a link to open your app. Check your inbox (and spam) for the email from DWTP.</>
            : <>Thank you{order?.first_name ? `, ${order.first_name}` : ""}. Your payment went through.</>
          : <>Your payment is still being confirmed. This page will be ready in a moment. If it doesn&apos;t update, check your email: you&apos;ll get a link as soon as it goes through.</>}
      </p>
      {paid && !order?.new_client && <Link href="/" className="mx-auto mt-2 inline-grid min-h-12 place-items-center rounded-xl bg-accent px-6 font-semibold text-black">Open my app</Link>}
      {!paid && order && <a href={`/buy/done?o=${order.id}`} className="mx-auto mt-2 inline-grid min-h-12 place-items-center rounded-xl bg-accent px-6 font-semibold text-black">Check again</a>}
    </main>
  );
}
