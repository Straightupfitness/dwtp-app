"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveClientToLeads } from "./actions";

/**
 * December 20 (Michael): "No longer a client" → she goes back to Leads (Source: Former client) and off his Clients
 * list. One tap, then a yes. On her page (top and bottom) and on the Clients list when she's the one picked.
 */
export default function MoveToLeads({ clientId, first, className = "", onDone }: { clientId: string; first: string; className?: string; onDone?: () => void }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const go = () => start(async () => {
    setErr("");
    const r = await moveClientToLeads(clientId).catch(() => ({ error: "Something went wrong. Try again." }));
    if (r && "error" in r && r.error) { setErr(r.error); return; }
    onDone?.(); router.push("/coach/leads"); router.refresh();
  });
  if (!sure) return <button type="button" onClick={() => setSure(true)} className={className || "inline-flex min-h-10 items-center rounded-lg border border-[#5a2a2a] px-3 text-[13px] font-semibold text-[#ff8a7e]"}>Move to Leads</button>;
  return (
    <span className="inline-flex max-w-sm shrink-0 flex-wrap items-center gap-2 rounded-lg border border-[#5a2a2a] bg-[#1a0f0f] p-2 text-[13px]">
      <span className="text-[#ffb4ab]">Move {first} to Leads as a former client? She comes off your Clients list and your KPIs (her time slot opens up) and can&apos;t open the app. Nothing is deleted.</span>
      <button type="button" onClick={() => setSure(false)} className="min-h-9 rounded-lg border border-border px-3">Cancel</button>
      <button type="button" disabled={pending} onClick={go} className="min-h-9 rounded-lg bg-[#b3261e] px-3 font-semibold text-white disabled:opacity-50">{pending ? "Moving…" : `Yes, move ${first}`}</button>
      {err && <span className="w-full text-[var(--red)]">{err}</span>}
    </span>
  );
}
