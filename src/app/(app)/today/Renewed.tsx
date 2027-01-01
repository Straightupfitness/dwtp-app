"use client";
import { useEffect, useState } from "react";
import { confettiShower } from "@/lib/celebrate";

/**
 * December 31 (Michael): a client who already had the app just paid to keep going (his personal "Hi John!" pages).
 * The first time she opens the app afterwards: confetti and "Congratulations on continuing!" (once per payment).
 */
export default function Renewed({ orderId, first }: { orderId: string; first: string | null }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const key = `dwtp-renewed-${orderId}`;
    let seen = false;
    try { seen = !!localStorage.getItem(key); } catch { /* private mode */ }
    if (seen) return;
    const t = setTimeout(() => {
      setShow(true);
      confettiShower();
      try { localStorage.setItem(key, "1"); } catch { /* private mode */ }
    }, 350);
    return () => clearTimeout(t);
  }, [orderId]);
  if (!show) return null;
  return (
    <div className="relative rounded-[18px] border border-accent bg-[#1f1708] px-4 py-4 text-center">
      <button type="button" aria-label="Close" onClick={() => setShow(false)} className="absolute right-2 top-1 grid size-9 place-items-center text-[20px] text-dim">×</button>
      <p className="text-[34px] leading-none">🎉</p>
      <h2 className="mt-2 font-[family-name:var(--font-display)] text-[28px] uppercase leading-tight">Congratulations on continuing!</h2>
      <p className="mt-1 text-[15px] text-[#d8d8d8]">Thank you{first ? `, ${first}` : ""}. See you at training =)</p>
    </div>
  );
}
