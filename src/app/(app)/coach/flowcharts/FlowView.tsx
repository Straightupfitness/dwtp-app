"use client";
import Link from "next/link";
import { memo, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { layoutFlow, nodeHeight, NODE_W, parseBubbl, plainText, MAX_LINES, type FlowChart, type FlowEdge, type FlowNode } from "@/lib/flow";
import { deleteChart, importChart, moveNodes, renameChart } from "./actions";

type P = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

/** Where an arrow leaves one bubble and enters the next (bottom → top when the next is below, else side to side). */
function arrowPath(a: Rect, b: Rect) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
  const dx = bx - ax, dy = by - ay;
  let s: P, e: P, c1: P, c2: P;
  if (Math.abs(dy) > Math.abs(dx) * 0.6 || Math.abs(dx) < (a.w + b.w) / 2) {
    const down = dy >= 0;
    s = { x: ax, y: down ? a.y + a.h : a.y }; e = { x: bx, y: down ? b.y : b.y + b.h };
    const k = Math.max(30, Math.abs(e.y - s.y) / 2) * (down ? 1 : -1);
    c1 = { x: s.x, y: s.y + k }; c2 = { x: e.x, y: e.y - k };
  } else {
    const right = dx >= 0;
    s = { x: right ? a.x + a.w : a.x, y: ay }; e = { x: right ? b.x : b.x + b.w, y: by };
    const k = Math.max(30, Math.abs(e.x - s.x) / 2) * (right ? 1 : -1);
    c1 = { x: s.x + k, y: s.y }; c2 = { x: e.x - k, y: e.y };
  }
  return `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${e.x},${e.y}`;
}

const Bubble = memo(function Bubble({ n, p, onDown }: { n: FlowNode; p: P; onDown: (e: React.PointerEvent, id: string) => void }) {
  const h = nodeHeight(n.html);
  const long = plainText(n.html).split("\n").reduce((a, l) => a + Math.max(1, Math.ceil(l.length / 30)), 0) > MAX_LINES;
  return (
    <div data-node onPointerDown={(e) => onDown(e, n.id)}
      className="absolute cursor-grab select-none overflow-hidden rounded-xl border border-black/10 px-3 py-[10px] text-[13px] leading-[18px] shadow-sm active:cursor-grabbing [&_a]:pointer-events-none [&_a]:underline [&_ul]:list-inside [&_ul]:list-[square]"
      style={{ left: p.x, top: p.y, width: NODE_W, height: h, background: n.bg ?? "#fff", color: n.fg ?? "#111" }}>
      <div dangerouslySetInnerHTML={{ __html: n.html || "&nbsp;" }} />
      {long && <span className="absolute inset-x-0 bottom-0 h-6" style={{ background: `linear-gradient(transparent, ${n.bg ?? "#fff"})` }} />}
    </div>
  );
});

/**
 * December 13 (Michael): one flowchart. Drag the background to move around (or scroll with two fingers), pinch or
 * ⌘/Ctrl + scroll to zoom, drag a bubble to move it, tap a bubble to read all of it.
 */
export default function FlowView({ charts, chart, nodes, edges }: { charts: FlowChart[]; chart: FlowChart | null; nodes: FlowNode[]; edges: FlowEdge[] }) {
  const router = useRouter();
  const [pos, setPos] = useState<Record<string, P>>(() => Object.fromEntries(nodes.map((n) => [n.id, { x: n.x, y: n.y }])));
  const [open, setOpen] = useState<FlowNode | null>(null);
  const [msg, setMsg] = useState("");
  const [full, setFull] = useState(false);
  const [busy, start] = useTransition();
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const view = useRef({ x: 20, y: 20, k: 0.6 });
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const apply = () => { const v = view.current; if (inner.current) inner.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`; };
  const bounds = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes) { const p = pos[n.id]; if (!p) continue; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + NODE_W); y1 = Math.max(y1, p.y + nodeHeight(n.html)); }
    return x0 === Infinity ? { x0: 0, y0: 0, x1: 1000, y1: 800 } : { x0, y0, x1, y1 };
  };
  // Show the top of the chart, sized so its widest part fits (a tall chart scrolls down from there).
  const fit = (whole = false) => {
    const el = box.current; if (!el) return;
    const b = bounds(), W = el.clientWidth, Hh = el.clientHeight;
    const k = Math.min(1, Math.max(0.08, Math.min((W - 40) / (b.x1 - b.x0), whole ? (Hh - 40) / (b.y1 - b.y0) : 1)));
    view.current = { k, x: (W - (b.x1 - b.x0) * k) / 2 - b.x0 * k, y: 20 - b.y0 * k };
    apply();
  };
  const zoomAt = (f: number, cx: number, cy: number) => {
    const v = view.current, k = Math.min(2.5, Math.max(0.05, v.k * f));
    view.current = { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    apply();
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fit(); }, [chart?.id, full]);

  // Trackpad: two-finger scroll moves around; pinch (or ⌘/Ctrl + scroll) zooms.
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else { view.current.x -= e.deltaX; view.current.y -= e.deltaY; apply(); }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // Background: one finger (or the mouse) moves around, two fingers pinch to zoom.
  const pts = useRef(new Map<number, P>());
  const pinch = useRef<{ d: number } | null>(null);
  const onBgDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-node], button, a, input")) return;
    box.current?.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) }; }
  };
  const onBgMove = (e: React.PointerEvent) => {
    const prev = pts.current.get(e.pointerId); if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    pts.current.set(e.pointerId, now);
    if (pts.current.size >= 2 && pinch.current) {
      const [a, b] = [...pts.current.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = box.current!.getBoundingClientRect();
      zoomAt(d / pinch.current.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      pinch.current.d = d;
    } else { view.current.x += now.x - prev.x; view.current.y += now.y - prev.y; apply(); }
  };
  const onBgUp = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; };

  // A bubble: drag to move it (saved when let go), or tap to read it.
  const onNodeDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, p0 = pos[id] ?? { x: 0, y: 0 };
    let moved = false, last = p0;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / view.current.k, dy = (ev.clientY - sy) / view.current.k;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      moved = true; last = { x: Math.round(p0.x + dx), y: Math.round(p0.y + dy) };
      setPos((cur) => ({ ...cur, [id]: last }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      if (!moved) { setOpen(byId.get(id) ?? null); return; }
      if (chart) moveNodes(chart.id, [{ id, ...last }]).then((r) => { if (r?.error) setMsg(r.error); });
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };

  const rect = (id: string): Rect | null => { const n = byId.get(id), p = pos[id]; return n && p ? { ...p, w: NODE_W, h: nodeHeight(n.html) } : null; };
  const b = bounds();

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    let lastId = "";
    for (const [i, f] of [...files].entries()) {
      setMsg(`Bringing in ${f.name} (${i + 1} of ${files.length})…`);
      try {
        const parsed = parseBubbl(await f.text());
        if (!parsed.nodes.length) { setMsg(`${f.name}: no bubbles found. Is it a Bubbl.us HTML export?`); return; }
        const p = layoutFlow(parsed.nodes, parsed.edges);
        const r = await importChart(parsed.name, f.name, parsed.nodes.map((n) => ({ ...n, ...(p.get(n.id) ?? { x: 0, y: 0 }) })), parsed.edges);
        if (r.error) { setMsg(`${f.name}: ${r.error}`); return; }
        lastId = r.id!;
      } catch (err) { setMsg(`${f.name}: ${(err as Error).message}`); return; }
    }
    setMsg(`Brought in ${files.length} chart${files.length === 1 ? "" : "s"}.`);
    router.push(`/coach/flowcharts?c=${lastId}`);
    router.refresh();
  }
  const tidy = () => {
    if (!chart || !confirm("Rearrange every bubble in this chart automatically? Bubbles you moved by hand move too.")) return;
    const p = layoutFlow(nodes, edges.map((e) => ({ from: e.from_id, to: e.to_id })));
    const next = Object.fromEntries([...p].map(([id, v]) => [id, v]));
    setPos(next);
    start(async () => { const r = await moveNodes(chart.id, [...p].map(([id, v]) => ({ id, ...v }))); setMsg(r?.error ?? "Tidied up."); });
    requestAnimationFrame(() => fit());
  };
  const rename = () => {
    if (!chart) return;
    const name = prompt("Chart name", chart.name);
    if (name && name !== chart.name) start(async () => { const r = await renameChart(chart.id, name); if (r?.error) setMsg(r.error); router.refresh(); });
  };
  const remove = () => {
    if (!chart || !confirm(`Delete "${chart.name}" and all its bubbles? This can't be undone.`)) return;
    start(async () => { const r = await deleteChart(chart.id); if (r?.error) { setMsg(r.error); return; } router.push("/coach/flowcharts"); router.refresh(); });
  };
  const btn = "inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 text-[13px] font-semibold disabled:opacity-40";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {charts.map((c) => (
          <Link key={c.id} href={`/coach/flowcharts?c=${c.id}`}
            className={`inline-flex min-h-9 items-center rounded-full border px-3 text-[13px] ${c.id === chart?.id ? "border-accent text-accent" : "border-border text-dim"}`}>{c.name}</Link>
        ))}
        <label className={`${btn} cursor-pointer`}>
          + Bring in Bubbl maps
          <input type="file" accept=".html,.htm,text/html" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      {msg && <p className="text-[13px] text-dim">{msg}</p>}
      {!chart ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center text-[14px] text-dim">
          No flowcharts yet. In Bubbl.us, open a map → Export → HTML, then tap <b className="text-text">+ Bring in Bubbl maps</b> and pick the files (you can pick several at once).
        </div>
      ) : (
        <div className={full ? "fixed inset-0 z-50 flex flex-col bg-bg p-2" : ""}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-[13px] text-dim">{nodes.length} bubbles · {edges.length} arrows</span>
            <button type="button" className={btn} onClick={() => { const r = box.current!.getBoundingClientRect(); zoomAt(1 / 1.25, r.width / 2, r.height / 2); }} aria-label="Zoom out">−</button>
            <button type="button" className={btn} onClick={() => { const r = box.current!.getBoundingClientRect(); zoomAt(1.25, r.width / 2, r.height / 2); }} aria-label="Zoom in">+</button>
            <button type="button" className={btn} onClick={() => fit(true)}>See all</button>
            <button type="button" className={btn} onClick={tidy} disabled={busy}>Tidy up</button>
            <button type="button" className={btn} onClick={rename} disabled={busy}>Rename</button>
            <button type="button" className={btn} onClick={remove} disabled={busy}>Delete</button>
            <button type="button" className={btn} onClick={() => setFull((f) => !f)}>{full ? "Close full screen" : "Full screen"}</button>
          </div>
          <div ref={box} onPointerDown={onBgDown} onPointerMove={onBgMove} onPointerUp={onBgUp} onPointerCancel={onBgUp}
            className={`relative touch-none overflow-hidden rounded-2xl border border-border ${full ? "flex-1" : "h-[calc(100dvh-230px)] min-h-[420px]"}`}
            style={{ background: "#f3f4f6", backgroundImage: "radial-gradient(#d4d4d8 1px, transparent 1px)", backgroundSize: "22px 22px" }}>
            <div ref={inner} className="absolute left-0 top-0 origin-top-left" style={{ transform: "translate(20px, 20px) scale(0.6)" }}>
              <svg className="pointer-events-none absolute overflow-visible" style={{ left: 0, top: 0 }} width={Math.max(1, b.x1)} height={Math.max(1, b.y1)}>
                <defs><marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#6b7280" /></marker></defs>
                {edges.map((e) => { const a = rect(e.from_id), c = rect(e.to_id); return a && c ? <path key={e.id} d={arrowPath(a, c)} fill="none" stroke="#6b7280" strokeWidth={1.6} markerEnd="url(#flow-arrow)" /> : null; })}
              </svg>
              {nodes.map((n) => <Bubble key={n.id} n={n} p={pos[n.id] ?? { x: n.x, y: n.y }} onDown={onNodeDown} />)}
            </div>
          </div>
          <p className="mt-1 text-[12px] text-dim">Drag to move around · pinch or ⌘ + scroll to zoom · drag a bubble to move it · tap a bubble to read all of it</p>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={() => setOpen(null)} role="dialog" aria-modal="true">
          <div className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-2xl p-4 text-[15px] leading-6 shadow-xl [&_a]:underline [&_ul]:list-inside [&_ul]:list-[square]"
            style={{ background: open.bg ?? "#fff", color: open.fg ?? "#111" }} onClick={(e) => e.stopPropagation()}>
            <div dangerouslySetInnerHTML={{ __html: open.html }} />
            <div className="mt-3 text-right"><button type="button" onClick={() => setOpen(null)} className="rounded-lg bg-black/80 px-3 py-1.5 text-[13px] font-semibold text-white">Close</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
