"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import PlanView from "./PlanView";
import Outline from "../outline/Outline";
import FlowView from "../flowcharts/FlowView";
import type { CalEvent, DayNumbers, PlanItem } from "../kpis/items";
import type { OItem } from "../outline/actions";
import type { FlowChart, FlowEdge, FlowNode } from "@/lib/flow";

/**
 * December 13 (Michael): Plan has three collapsible sections, all closed when the page opens. A section's data is
 * only fetched the first time it's opened, so the tab itself opens fast (Workflowy alone is 16,000+ bullets).
 */
function Lazy({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  const [seen, setSeen] = useState(false);
  return (
    <details data-drawer className="group/big" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setSeen(true); }}>
      <summary className="flex cursor-pointer list-none items-end gap-2 pb-1">
        <span>
          <span className="block text-[11px] uppercase tracking-[0.15em] text-accent">{eyebrow}</span>
          <span className="mt-1 block font-[family-name:var(--font-display)] text-[30px] font-semibold uppercase leading-none">{title}</span>
        </span>
        <span className="pb-0.5 text-[22px] text-dim transition group-open/big:rotate-180">⌄</span>
      </summary>
      <div className="mt-3 space-y-4">{seen ? children : <Loading />}</div>
    </details>
  );
}
const Loading = () => <p className="py-6 text-center text-[14px] text-dim">Loading…</p>;
const Note = ({ t }: { t: string }) => <p className="rounded-xl border border-[#3a2f12] bg-[#1a150a] p-3 text-[14px] text-[#e7d3a8]">{t}</p>;

/** Fetch JSON when the section first opens (and again if the address changes, e.g. another chart). */
function useJson<T>(url: string) {
  const [st, setSt] = useState<{ u: string; d: T | null; e: string }>({ u: "", d: null, e: "" });
  useEffect(() => {
    let on = true;
    fetch(url).then((r) => r.json()).then((j) => { if (on) setSt({ u: url, d: j.error ? null : j, e: j.error ?? "" }); })
      .catch((e) => { if (on) setSt({ u: url, d: null, e: String(e) }); });
    return () => { on = false; };
  }, [url]);
  return st.u === url ? { data: st.d, err: st.e } : { data: null, err: "" };
}

function Schedule() {
  const { data, err } = useJson<{ items: PlanItem[]; events: CalEvent[]; daily?: DayNumbers[]; sales?: Record<string, number> }>("/api/coach/plan-data");
  if (err) return <Note t={err} />;
  return data ? <PlanView items={data.items} events={data.events} daily={data.daily} sales={data.sales} /> : <Loading />;
}
type Packed = [string, string | null, string, string | null, number, boolean, boolean][];
/** Workflowy straight from the database (one call, SQL 0068), skipping the app's server; falls back to the server. */
function Workflowy() {
  const [st, setSt] = useState<{ rows: OItem[] | null; err: string }>({ rows: null, err: "" });
  useEffect(() => {
    let on = true;
    const unpack = (p: Packed) => p.map(([id, parent_id, text, note, position, done, collapsed]) => ({ id, parent_id, text, note, position, done, collapsed }));
    (async () => {
      const { data, error } = await createClient().rpc("outline_dump");
      if (!error && typeof data === "string") return unpack(JSON.parse(data) as Packed);
      const j = await (await fetch("/api/coach/outline")).json();
      if (j.error) throw new Error(j.error);
      return (j.rows as OItem[]) ?? unpack(j.packed as Packed);
    })().then((rows) => { if (on) setSt({ rows, err: "" }); }).catch((e) => { if (on) setSt({ rows: null, err: e instanceof Error ? e.message : String(e) }); });
    return () => { on = false; };
  }, []);
  if (st.err) return <Note t={st.err} />;
  return st.rows ? <Outline initial={st.rows} embedded /> : <Loading />;
}
function Flowcharts() {
  const [c, setC] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const url = `/api/coach/flow?c=${c ?? ""}&n=${n}`;
  const { data, err } = useJson<{ charts: FlowChart[]; chart: FlowChart | null; nodes: FlowNode[]; edges: FlowEdge[] }>(url);
  if (err) return <Note t={err} />;
  if (!data) return <Loading />;
  return <FlowView key={`${data.chart?.id}-${n}`} charts={data.charts} chart={data.chart} nodes={data.nodes} edges={data.edges}
    onPick={(id) => setC(id)} onChanged={(id) => { if (id) setC(id); setN((x) => x + 1); }} />;
}

export default function PlanSections() {
  return (
    <>
      <Lazy eyebrow="Your week" title="Schedule"><Schedule /></Lazy>
      <Lazy eyebrow="Your outline" title="Workflowy"><Workflowy /></Lazy>
      <Lazy eyebrow="Your funnels" title="Flowcharts"><Flowcharts /></Lazy>
    </>
  );
}
