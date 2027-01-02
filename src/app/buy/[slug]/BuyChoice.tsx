"use client";
import { useState } from "react";
import BuyForm from "./BuyForm";

export type BuyOption = { slug: string; name: string; price: string; monthly: boolean; amountCents: number; payLabel: string };

/**
 * December 31 (Michael): a page can offer two or three prices (e.g. $197 a month, or $1,000 for 6 months up front).
 * She picks one at the top; the details and payment form underneath are the same as on any checkout page.
 */
export default function BuyChoice({ options, stripeKey, paypalId, emailNote, heading = true, big = false, sp = null }: {
  options: BuyOption[]; stripeKey: string | null; paypalId: string | null; emailNote?: string; heading?: boolean; big?: boolean;
  sp?: string | null; // January 1, 2027: the sales page version she came from
}) {
  const [pick, setPick] = useState(options[0].slug);
  const o = options.find((x) => x.slug === pick) ?? options[0];
  return (
    <>
      {options.length > 1 && (
        <div className="mt-4 space-y-3" role="radiogroup" aria-label="Choose an option">
          {heading && <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase leading-tight">Choose your option</h1>}
          {options.map((x) => {
            const on = x.slug === pick;
            return (
              <button key={x.slug} type="button" role="radio" aria-checked={on} onClick={() => setPick(x.slug)}
                className={`flex w-full items-center gap-3 rounded-2xl border bg-[#141414] px-4 py-4 text-left transition ${on ? "border-accent" : "border-border"}`}>
                <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-accent" : "border-[#6a6a6a]"}`}>
                  {on && <span className="size-2.5 rounded-full bg-accent" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[16px] font-semibold leading-snug ${on ? "text-white" : "text-[#c8c8c8]"}`}>{x.name}</span>
                  <span className={`mt-0.5 block text-[20px] font-semibold ${on ? "text-accent" : "text-[#a8a8a8]"}`}>{x.price}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <BuyForm big={big} sp={sp} emailNote={emailNote} slug={o.slug} monthly={o.monthly} amountCents={o.amountCents} payLabel={o.payLabel} stripeKey={stripeKey} paypalId={paypalId} />
    </>
  );
}
