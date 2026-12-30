"use client";
import { useActionState, useTransition } from "react";
import { grantAccess, removeAccess, restartWeek, setKickoffUrl, setOfferProduct } from "./actions";

const input = "min-h-11 w-full rounded-xl border border-border bg-[#101010] px-3 text-[15px] outline-none focus:border-accent";
const btn = "min-h-11 rounded-xl bg-accent px-4 font-semibold text-black disabled:opacity-50";

export function GrantForm({ products }: { products: { id: string; name: string }[] }) {
  const [state, act, pending] = useActionState(grantAccess, null);
  return (
    <form action={act} className="flex flex-wrap items-end gap-2">
      <label className="min-w-[200px] flex-1 space-y-1"><span className="text-[13px] text-dim">Her email (she needs an app account)</span><input name="email" type="email" className={input} /></label>
      <label className="space-y-1"><span className="text-[13px] text-dim">Product</span>
        <select name="product" className={input}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <button disabled={pending} className={btn}>{pending ? "Giving…" : "Give access"}</button>
      {state && "error" in state && <p className="w-full text-[13px] text-[#ff8a80]">{state.error}</p>}
      {state && "ok" in state && <p className="w-full text-[13px] text-[#7ee2a8]">Done. Her Day 0 is open now.</p>}
    </form>
  );
}

export function KickoffForm({ url }: { url: string }) {
  const [state, act, pending] = useActionState(setKickoffUrl, null);
  return (
    <form action={act} className="flex flex-wrap items-end gap-2">
      <label className="min-w-[240px] flex-1 space-y-1"><span className="text-[13px] text-dim">Tuesday Kickoff Call Zoom link (buyers tap it from their challenge)</span>
        <input name="url" defaultValue={url} placeholder="https://us02web.zoom.us/j/…" className={input} /></label>
      <button disabled={pending} className={btn}>Save</button>
      {state && "error" in state && <p className="w-full text-[13px] text-[#ff8a80]">{state.error}</p>}
      {state && "ok" in state && <p className="w-full text-[13px] text-[#7ee2a8]">Saved.</p>}
    </form>
  );
}

export function OfferProduct({ linkId, value, products }: { linkId: string; value: string; products: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <select defaultValue={value} disabled={pending} onChange={(e) => { const v = e.target.value; start(async () => { await setOfferProduct(linkId, v); }); }}
      className="min-h-10 rounded-lg border border-border bg-[#101010] px-2 text-[14px]">
      <option value="">Program (a new client)</option>
      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

export function BuyerTools({ userId, productId }: { userId: string; productId: string }) {
  const [pending, start] = useTransition();
  return (
    <span className="flex gap-3 text-[13px]">
      <button type="button" disabled={pending} onClick={() => start(async () => { await restartWeek(userId, productId); })} className="font-semibold text-dim hover:text-text">Restart her week</button>
      <button type="button" disabled={pending} onClick={() => { if (window.confirm("Take the Blinking Method away from her?")) start(async () => { await removeAccess(userId, productId); }); }} className="font-semibold text-[#ff8a80]">Remove</button>
    </span>
  );
}
