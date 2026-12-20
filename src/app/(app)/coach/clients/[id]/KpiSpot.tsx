"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setKpiSpot } from "./actions";

type Slot = { id: string; name: string };
/**
 * December 20 (Michael): her spot on the KPIs, right on her page: Online, or in person and her time slot. It's the
 * same record as on the KPIs page, so moving her to Leads later takes her slot off the KPIs too.
 */
export default function KpiSpot({ clientId, first, slots, slotId, linked, candidates }: {
  clientId: string; first: string; slots: Slot[]; slotId: string | null; linked: boolean; candidates: { id: string; name: string; slot: string | null; likely: boolean }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const [cur, setCur] = useState(slotId);
  const save = (v: { slotId?: string; link?: string }) => start(async () => {
    setErr("");
    const r = await setKpiSpot(clientId, v).catch(() => ({ error: "Couldn't save. Try again." }));
    if (r && "error" in r && r.error) { setErr(r.error); return; }
    if (v.slotId) setCur(v.slotId);
    router.refresh();
  });
  const online = slots.find((s) => /online/i.test(s.name));
  const inPerson = slots.filter((s) => s !== online);
  const isOnline = !!online && cur === online.id;
  const chip = (on: boolean) => `min-h-9 rounded-full border px-3 text-[13px] ${on ? "border-accent bg-accent font-semibold text-black" : "border-border text-text"} disabled:opacity-50`;

  if (!linked) {
    return (
      <div className="mt-3 space-y-2 rounded-xl border border-border p-2.5 text-[13px]">
        <p className="text-dim">{first} isn&apos;t linked to your KPIs yet.</p>
        <div className="flex flex-wrap items-center gap-2">
          <select disabled={pending} defaultValue="" onChange={(e) => e.target.value && save({ link: e.target.value })}
            className="min-h-9 max-w-full rounded-lg border border-border bg-bg px-2 text-[13px]" aria-label="Link her to a KPI client">
            <option value="">She&apos;s on my KPIs as…</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.likely ? "★ " : ""}{c.name}{c.slot ? ` (${c.slot})` : ""}</option>)}
          </select>
          <button type="button" disabled={pending} onClick={() => save({ link: "new", slotId: online?.id })} className="min-h-9 rounded-lg border border-border px-3">+ Add her to my KPIs</button>
        </div>
        {err && <p className="text-[var(--red)]">{err}</p>}
      </div>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="mr-1 text-[11px] uppercase tracking-[0.12em] text-dim">KPIs</span>
      {online && <button type="button" disabled={pending} onClick={() => save({ slotId: online.id })} className={chip(isOnline)} aria-pressed={isOnline}>Online</button>}
      <span className="mx-1 text-dim">In person:</span>
      {inPerson.map((s) => <button key={s.id} type="button" disabled={pending} onClick={() => save({ slotId: s.id })} className={chip(cur === s.id)} aria-pressed={cur === s.id}>{s.name}</button>)}
      {err && <span className="w-full text-[var(--red)]">{err}</span>}
    </div>
  );
}
