"use client";
/* eslint-disable @next/next/no-img-element -- pictures come from the private bucket through our own route */
import Link from "next/link";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { docToHtml, layoutFlow, nodeHeight, NODE_W, parseBubbl, plainText, MAX_LINES, type FlowChart, type FlowEdge, type FlowNode, type Side } from "@/lib/flow";
import { deleteChart, deleteItems, importChart, moveNodes, renameChart, saveItems } from "./actions";

type P = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };
type Sel = { t: "node" | "edge"; id: string } | null;
type Snap = { nodes: Record<string, FlowNode>; edges: Record<string, FlowEdge> };

const FONT_VAR: Record<string, string> = { bangers: "var(--f-bangers)", graduate: "var(--f-graduate)", titan_one: "var(--f-titan)", noto_sans: "var(--f-noto)", arial: "Arial, Helvetica, sans-serif" };
const SWATCHES = ["#ffffff", "#fff9b1", "#ffdc4a", "#f5d128", "#ff9d48", "#ff6464", "#ffcee0", "#adf0c7", "#2dc75c", "#93d275", "#a6ccf5", "#659df2", "#305bab", "#c6a2d2", "#1a1a1a", "transparent"];
const TEXT_COLORS = ["#1a1a1a", "#ffffff", "#305bab", "#ff6464", "#2dc75c", "#fe9f4d", "#6b6b6b"];

/** Where a bubble sits and how big it is (Bubbl bubbles have a fixed width and a height from their text). */
export const geo = (n: FlowNode): Rect => (n.kind ? { x: n.x, y: n.y, w: n.w ?? 200, h: n.h ?? 100 } : { x: n.x, y: n.y, w: NODE_W, h: nodeHeight(n.html) });

function anchor(r: Rect, side: Side): P & { nx: number; ny: number } {
  if (side === "top") return { x: r.x + r.w / 2, y: r.y, nx: 0, ny: -1 };
  if (side === "bottom") return { x: r.x + r.w / 2, y: r.y + r.h, nx: 0, ny: 1 };
  if (side === "left") return { x: r.x, y: r.y + r.h / 2, nx: -1, ny: 0 };
  return { x: r.x + r.w, y: r.y + r.h / 2, nx: 1, ny: 0 };
}
/** Pick sides when an arrow has none: bottom → top when the next bubble is below, else side to side. */
function autoSides(a: Rect, b: Rect): [Side, Side] {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + b.h / 2 - (a.y + a.h / 2);
  if (Math.abs(dy) > Math.abs(dx) * 0.6 || Math.abs(dx) < (a.w + b.w) / 2) return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
  return dx >= 0 ? ["right", "left"] : ["left", "right"];
}
function edgeGeom(a: Rect, b: Rect, fs?: Side | null, ts?: Side | null) {
  const [as, bs] = autoSides(a, b);
  const s = anchor(a, fs ?? as), e = anchor(b, ts ?? bs);
  const d = Math.max(60, Math.hypot(e.x - s.x, e.y - s.y) * 0.4);
  const c1 = { x: s.x + s.nx * d, y: s.y + s.ny * d }, c2 = { x: e.x + e.nx * d, y: e.y + e.ny * d };
  const mid = { x: 0.125 * s.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * e.x, y: 0.125 * s.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * e.y };
  return { d: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${e.x},${e.y}`, mid };
}

function boundsOf(src: Record<string, FlowNode>) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of Object.values(src)) { const g = geo(n); x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x + g.w); y1 = Math.max(y1, g.y + g.h); }
  return x0 === Infinity ? { x0: 0, y0: 0, x1: 1000, y1: 800 } : { x0, y0, x1, y1 };
}

const NodeView = memo(function NodeView({ n, selected, editing, connecting, fontsReady, onDown, onEdited }: {
  n: FlowNode; selected: boolean; editing: boolean; connecting: boolean; fontsReady: boolean;
  onDown: (e: React.PointerEvent, id: string, handle?: boolean) => void; onEdited: (id: string, html: string) => void;
}) {
  const g = geo(n);
  const text = useRef<HTMLDivElement>(null);
  const isDoc = n.kind === "doc" && n.html.startsWith("MD:");
  const html = isDoc ? docToHtml(n.html.slice(3)) : n.html;
  // Text shrinks to fit its box, like Miro (sticky notes with no set size start big).
  const pad = n.kind === "text" ? 0 : Math.max(4, Math.min(g.w, g.h) * 0.07);
  useLayoutEffect(() => {
    const el = text.current, box = el?.parentElement;
    if (!el || !box || !n.kind || n.kind === "image" || n.kind === "doc" || editing) return;
    const availH = box.clientHeight - 2 * pad;
    const fits = () => el.scrollHeight <= availH + 1 && el.scrollWidth <= el.clientWidth + 1;
    const max = n.font_size ?? Math.max(12, g.h / 2);
    el.style.fontSize = `${max}px`;
    if (fits()) return;
    let lo = 4, hi = max;
    for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; el.style.fontSize = `${mid}px`; if (fits()) lo = mid; else hi = mid; }
    el.style.fontSize = `${lo}px`;
  }, [n.kind, n.font_size, n.font, html, g.w, g.h, pad, editing, fontsReady]);
  useEffect(() => { if (editing && text.current) { text.current.focus(); const r = document.createRange(); r.selectNodeContents(text.current); r.collapse(false); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); } }, [editing]);

  const outline = selected ? "0 0 0 3px #2563eb" : connecting ? "0 0 0 3px #f59e0b" : undefined;
  const base: React.CSSProperties = { left: g.x, top: g.y, width: g.w, height: g.h, zIndex: n.z ?? 0, transform: n.rotation ? `rotate(${n.rotation}deg)` : undefined };
  const handle = selected && !editing && <span data-handle onPointerDown={(e) => onDown(e, n.id, true)} className="absolute -bottom-2 -right-2 z-10 size-5 cursor-nwse-resize rounded-sm border-2 border-white bg-[#2563eb]" />;

  if (n.kind === "image") return (
    <div data-node onPointerDown={(e) => onDown(e, n.id)} className="absolute select-none" style={{ ...base, boxShadow: outline }}>
      {n.img && <img src={`/api/coach/flow-image?p=${encodeURIComponent(n.img)}`} alt="" draggable={false} className="pointer-events-none size-full" />}
      {handle}
    </div>
  );
  if (!n.kind) {
    // A Bubbl bubble: fixed width, long text cut off (tap Read to see all of it).
    const long = plainText(n.html).split("\n").reduce((a, l) => a + Math.max(1, Math.ceil(l.length / 30)), 0) > MAX_LINES;
    return (
      <div data-node onPointerDown={(e) => onDown(e, n.id)} onDoubleClick={() => onEdited(n.id, "\u0000edit")}
        className="absolute select-none overflow-hidden rounded-xl border border-black/10 px-3 py-[10px] text-[13px] leading-[18px] shadow-sm [&_a]:underline [&_ul]:list-inside [&_ul]:list-[square]"
        style={{ ...base, background: n.bg ?? "#fff", color: n.fg ?? "#111", boxShadow: outline }}>
        <div ref={text} contentEditable={editing} suppressContentEditableWarning onBlur={(e) => editing && onEdited(n.id, e.currentTarget.innerHTML)}
          className={editing ? "cursor-text select-text outline-none" : "[&_a]:pointer-events-none"} dangerouslySetInnerHTML={{ __html: n.html || "&nbsp;" }} />
        {long && !editing && <span className="absolute inset-x-0 bottom-0 h-6" style={{ background: `linear-gradient(transparent, ${n.bg ?? "#fff"})` }} />}
        {handle}
      </div>
    );
  }
  const fs = n.font_size ?? (n.kind === "sticky" ? undefined : 24);
  const just = n.valign === "middle" ? "center" : n.valign === "bottom" ? "flex-end" : "flex-start";
  return (
    <div data-node onPointerDown={(e) => onDown(e, n.id)} onDoubleClick={() => onEdited(n.id, "\u0000edit")} className="absolute flex select-none flex-col"
      style={{
        ...base, justifyContent: just, padding: pad,
        background: n.bg ?? "transparent", color: n.fg ?? "#1a1a1a",
        // Miro draws the outline on the edge (half in, half out), so it doesn't eat into the text space.
        outline: n.stroke && n.stroke_w ? `${n.stroke_w}px ${n.dash ? "dashed" : "solid"} ${n.stroke}` : undefined,
        outlineOffset: n.stroke_w ? -n.stroke_w / 2 : undefined,
        borderRadius: n.kind === "ellipse" ? "50%" : n.radius ? Math.min(n.radius, g.h / 2) : n.kind === "doc" ? 6 : 0,
        boxShadow: [n.kind === "sticky" ? "0 4px 10px rgba(0,0,0,.15)" : "", outline ?? ""].filter(Boolean).join(",") || undefined,
        fontFamily: FONT_VAR[n.font ?? (n.kind === "sticky" || n.kind === "doc" ? "noto_sans" : "arial")] ?? FONT_VAR.arial,
      }}>
      <div ref={text} contentEditable={editing} suppressContentEditableWarning onBlur={(e) => editing && onEdited(n.id, e.currentTarget.innerHTML)}
        className={`max-h-full overflow-hidden break-words leading-[1.3] [&_ol]:list-inside [&_ol]:list-decimal [&_p]:m-0 [&_ul]:list-inside [&_ul]:list-disc ${editing ? "cursor-text select-text overflow-auto outline-none" : "[&_a]:pointer-events-none"}`}
        style={{ fontSize: fs, textAlign: (n.align as React.CSSProperties["textAlign"]) ?? (n.kind === "text" ? "left" : "center"), height: n.kind === "sticky" ? "100%" : undefined }}
        dangerouslySetInnerHTML={{ __html: html || (editing ? "" : "&nbsp;") }} />
      {handle}
    </div>
  );
});

/**
 * December 13 (Michael): one flowchart (a Bubbl map or his Miro board), editable. Drag the background to move
 * around (or scroll with two fingers), pinch or ⌘/Ctrl + scroll to zoom. Tap a bubble to select it (then drag it,
 * resize it from the blue corner, change its colors or text, draw an arrow from it); double-tap to type.
 */
export default function FlowView({ charts, chart, nodes: initNodes, edges: initEdges, onPick, onChanged }: {
  charts: FlowChart[]; chart: FlowChart | null; nodes: FlowNode[]; edges: FlowEdge[];
  /** December 13: inside Plan (no page of its own): switch charts / reload without changing the address. */
  onPick?: (id: string) => void; onChanged?: (id?: string) => void;
}) {
  const router = useRouter();
  const [nodes, setNodes] = useState<Record<string, FlowNode>>(() => Object.fromEntries(initNodes.map((n) => [n.id, n])));
  const [edges, setEdges] = useState<Record<string, FlowEdge>>(() => Object.fromEntries(initEdges.map((e) => [e.id, e])));
  const [sel, setSel] = useState<Sel>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [connect, setConnect] = useState<string | null>(null);
  const [open, setOpen] = useState<FlowNode | null>(null);
  const [msg, setMsg] = useState("");
  const [full, setFull] = useState(false);
  const [busy, start] = useTransition();
  // The board fonts arrive a moment after the page; text is fitted again once they're in.
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => { let on = true; Promise.all(["Bangers", "Graduate", "Titan One", "Noto Sans"].map((f) => document.fonts?.load(`20px "${f}"`))).catch(() => {}).then(() => { if (on) setFontsReady(true); }); return () => { on = false; }; }, []);
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const view = useRef({ x: 20, y: 20, k: 0.6 });
  const list = useMemo(() => Object.values(nodes).sort((a, b) => (a.z ?? 0) - (b.z ?? 0)), [nodes]);
  const live = useRef({ nodes, edges });
  useEffect(() => { live.current = { nodes, edges }; }, [nodes, edges]);

  // ── Saving: whatever changed goes up a moment later; undo keeps the last 50 states. ──
  const dirtyN = useRef(new Set<string>()), dirtyE = useRef(new Set<string>()), goneN = useRef(new Set<string>()), goneE = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = () => {
    if (!chart) return;
    const { nodes: N, edges: E } = live.current;
    const ns = [...dirtyN.current].map((i) => N[i]).filter(Boolean), es = [...dirtyE.current].map((i) => E[i]).filter(Boolean);
    const gn = [...goneN.current], ge = [...goneE.current];
    dirtyN.current.clear(); dirtyE.current.clear(); goneN.current.clear(); goneE.current.clear();
    (async () => {
      if (ge.length || gn.length) { const r = await deleteItems(chart.id, gn, ge); if (r?.error) { setMsg(r.error); return; } }
      if (ns.length || es.length) { const r = await saveItems(chart.id, ns, es); if (r?.error) { setMsg(r.error); return; } }
      setMsg("");
    })();
  };
  const queue = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 600); setMsg("Saving…"); };
  const past = useRef<Snap[]>([]), future = useRef<Snap[]>([]);
  const [hist, setHist] = useState({ u: 0, r: 0 });
  const syncHist = () => setHist({ u: past.current.length, r: future.current.length });
  const snapshot = () => { past.current.push({ nodes: live.current.nodes, edges: live.current.edges }); if (past.current.length > 50) past.current.shift(); future.current = []; syncHist(); };
  /** Change bubbles/arrows: upserts and deletions, saved and undoable. */
  const change = (nUp: FlowNode[], eUp: FlowEdge[] = [], nDel: string[] = [], eDel: string[] = [], undoable = true) => {
    if (undoable) snapshot();
    const N = { ...live.current.nodes }, E = { ...live.current.edges };
    for (const n of nUp) { N[n.id] = n; dirtyN.current.add(n.id); goneN.current.delete(n.id); }
    for (const id of nDel) { delete N[id]; goneN.current.add(id); dirtyN.current.delete(id); for (const e of Object.values(E)) if (e.from_id === id || e.to_id === id) { delete E[e.id]; goneE.current.add(e.id); dirtyE.current.delete(e.id); } }
    for (const e of eUp) { E[e.id] = e; dirtyE.current.add(e.id); goneE.current.delete(e.id); }
    for (const id of eDel) { delete E[id]; goneE.current.add(id); dirtyE.current.delete(id); }
    live.current = { nodes: N, edges: E }; setNodes(N); setEdges(E); queue();
  };
  const restore = (to: Snap, push: Snap[]) => {
    push.push({ nodes: live.current.nodes, edges: live.current.edges });
    const N = live.current.nodes, E = live.current.edges;
    for (const id of Object.keys(N)) if (!to.nodes[id]) goneN.current.add(id);
    for (const id of Object.keys(E)) if (!to.edges[id]) goneE.current.add(id);
    for (const [id, n] of Object.entries(to.nodes)) if (N[id] !== n) { dirtyN.current.add(id); goneN.current.delete(id); }
    for (const [id, e] of Object.entries(to.edges)) if (E[id] !== e) { dirtyE.current.add(id); goneE.current.delete(id); }
    live.current = to; setNodes(to.nodes); setEdges(to.edges); setSel(null); setEditing(null); queue(); syncHist();
  };
  const undo = () => { const s = past.current.pop(); if (s) restore(s, future.current); };
  const redo = () => { const s = future.current.pop(); if (s) restore(s, past.current); };
  // Leaving the page: send what's left.
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Moving around ──
  const apply = () => { const v = view.current; if (inner.current) inner.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`; };
  const bounds = () => boundsOf(live.current.nodes);
  const fit = (whole = false) => {
    const el = box.current; if (!el) return;
    const b = bounds(), W = el.clientWidth, Hh = el.clientHeight;
    const k = Math.min(1, Math.max(0.02, Math.min((W - 40) / (b.x1 - b.x0), whole ? (Hh - 40) / (b.y1 - b.y0) : 1)));
    view.current = { k, x: (W - (b.x1 - b.x0) * k) / 2 - b.x0 * k, y: whole ? (Hh - (b.y1 - b.y0) * k) / 2 - b.y0 * k : 20 - b.y0 * k };
    apply();
  };
  const zoomAt = (f: number, cx: number, cy: number) => {
    const v = view.current, k = Math.min(3, Math.max(0.02, v.k * f));
    view.current = { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    apply();
  };
  // Boards open showing everything; Bubbl charts open at the top.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fit(chart?.kind === "board"); }, [chart?.id, full]);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (editing) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else { view.current.x -= e.deltaX; view.current.y -= e.deltaY; apply(); }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });
  const pts = useRef(new Map<number, P>());
  const pinch = useRef<{ d: number } | null>(null);
  const onBgDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-node], [data-edge], button, a, input")) return;
    if (editing) { (document.activeElement as HTMLElement | null)?.blur(); return; }
    setSel(null); setConnect(null);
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

  /** A Bubbl bubble becomes a regular box the first time it's resized or restyled (so its size is kept). */
  const asBox = (n: FlowNode): FlowNode => n.kind ? n : { ...n, kind: "box", w: NODE_W, h: nodeHeight(n.html), font_size: 13, align: "left", valign: "top", radius: 12, stroke: "#e5e5e5", stroke_w: 1, bg: n.bg ?? "#ffffff", fg: n.fg ?? "#111111" };

  // Bubble: tap selects (or finishes an arrow), drag moves, the blue corner resizes.
  const onNodeDown = (e: React.PointerEvent, id: string, handle = false) => {
    if (e.button !== 0 || editing === id) return;
    e.stopPropagation();
    if (connect && !handle) {
      if (connect !== id) change([], [{ id: crypto.randomUUID(), chart_id: chart!.id, from_id: connect, to_id: id, arrow: "end", color: "#333333", width: 2 }]);
      setConnect(null); setSel({ t: "node", id }); return;
    }
    if (editing) (document.activeElement as HTMLElement | null)?.blur();
    setSel({ t: "node", id });
    const n0 = live.current.nodes[id]; if (!n0) return;
    const g0 = geo(n0), sx = e.clientX, sy = e.clientY;
    let moved = false, snapped = false;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / view.current.k, dy = (ev.clientY - sy) / view.current.k;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!snapped) { snapshot(); snapped = true; }
      moved = true;
      const cur = live.current.nodes[id]; if (!cur) return;
      let next: FlowNode;
      if (handle) {
        const b = asBox(cur); const w = Math.max(30, g0.w + dx); let h = Math.max(20, g0.h + dy);
        if (b.kind === "image") h = w * (g0.h / g0.w);
        next = { ...b, w: Math.round(w), h: Math.round(h) };
      } else next = { ...cur, x: Math.round(g0.x + dx), y: Math.round(g0.y + dy) };
      const N = { ...live.current.nodes, [id]: next };
      live.current = { ...live.current, nodes: N }; setNodes(N);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      if (moved) { dirtyN.current.add(id); queue(); }
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  const onEdited = (id: string, html: string) => {
    if (html === "\u0000edit") { setSel({ t: "node", id }); setEditing(id); return; }
    setEditing(null);
    const n = live.current.nodes[id]; if (!n) return;
    const isDoc = n.kind === "doc" && n.html.startsWith("MD:");
    if ((isDoc ? docToHtml(n.html.slice(3)) : n.html) === html) return;
    change([{ ...n, html, ...(isDoc ? { kind: "box" as const } : {}) }]);
  };

  const selNode = sel?.t === "node" ? nodes[sel.id] : null, selEdge = sel?.t === "edge" ? edges[sel.id] : null;
  const patch = (p: Partial<FlowNode>) => { if (selNode) change([{ ...asBox(selNode), ...p }]); };
  const removeSel = () => {
    if (selNode) { change([], [], [selNode.id]); setSel(null); }
    else if (selEdge) { change([], [], [], [selEdge.id]); setSel(null); }
  };
  const maxZ = () => Math.max(0, ...Object.values(live.current.nodes).map((n) => n.z ?? 0));
  const duplicate = () => {
    if (!selNode) return;
    const g = geo(selNode), id = crypto.randomUUID();
    change([{ ...asBox(selNode), id, x: g.x + 40, y: g.y + 40, z: maxZ() + 1 }]); setSel({ t: "node", id });
  };
  // Keys: Delete, Escape, ⌘Z / ⇧⌘Z, ⌘D duplicate.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || (e.target as HTMLElement).closest?.("input, textarea, [contenteditable=true]")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === "d" && sel?.t === "node") { e.preventDefault(); duplicate(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); removeSel(); }
      else if (e.key === "Escape") { setSel(null); setConnect(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const center = (): P => { const el = box.current!, v = view.current; return { x: (el.clientWidth / 2 - v.x) / v.k, y: (el.clientHeight / 2 - v.y) / v.k }; };
  const add = (kind: "box" | "sticky" | "text" | "ellipse") => {
    if (!chart) return;
    const c = center(), id = crypto.randomUUID(), k = view.current.k, s = Math.min(4, Math.max(1, 0.6 / k));
    const w = (kind === "text" ? 300 : kind === "sticky" ? 220 : 260) * s, h = (kind === "text" ? 60 : kind === "sticky" ? 220 : kind === "ellipse" ? 260 : 140) * s;
    const base: FlowNode = { id, chart_id: chart.id, html: "", bg: null, fg: "#1a1a1a", x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2), kind, w: Math.round(w), h: Math.round(h), z: maxZ() + 1, font: kind === "sticky" ? "noto_sans" : "arial", font_size: kind === "sticky" ? null : Math.round(24 * s), align: kind === "text" ? "left" : "center", valign: kind === "text" ? "top" : "middle" };
    const n: FlowNode = kind === "sticky" ? { ...base, bg: "#fff9b1" } : kind === "text" ? base : { ...base, bg: "#ffffff", stroke: "#1a1a1a", stroke_w: Math.round(3 * s), radius: kind === "box" ? Math.round(12 * s) : 0 };
    change([n]); setSel({ t: "node", id }); setEditing(id);
  };
  async function addPicture(f: File | undefined) {
    if (!f || !chart) return;
    setMsg("Uploading the picture…");
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
    const path = `up/${crypto.randomUUID()}.webp`;
    const r = await fetch("/api/coach/flow-image", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: data, path }) });
    if (!r.ok) { setMsg((await r.json().catch(() => ({}))).error ?? "Upload failed"); return; }
    const img = new Image(); img.src = data; await img.decode().catch(() => {});
    const c = center(), w = Math.min(800, (img.naturalWidth || 400)) / Math.max(0.3, view.current.k * 2), h = w * ((img.naturalHeight || 300) / (img.naturalWidth || 400));
    const id = crypto.randomUUID();
    change([{ id, chart_id: chart.id, html: "", bg: null, fg: null, kind: "image", img: path, x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2), w: Math.round(w), h: Math.round(h), z: maxZ() + 1 }]);
    setSel({ t: "node", id }); setMsg("");
  }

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
    if (onChanged) { onChanged(lastId); return; }
    router.push(`/coach/flowcharts?c=${lastId}`);
    router.refresh();
  }
  const tidy = () => {
    if (!chart || !confirm("Rearrange every bubble in this chart automatically (top to bottom)? Bubbles you placed by hand move too. You can undo it.")) return;
    const all = Object.values(live.current.nodes);
    const p = layoutFlow(all, Object.values(live.current.edges).map((e) => ({ from: e.from_id, to: e.to_id })));
    change(all.map((n) => ({ ...n, ...(p.get(n.id) ?? {}) })));
    start(async () => { const r = await moveNodes(chart.id, [...p].map(([id, v]) => ({ id, ...v }))); if (r?.error) setMsg(r.error); });
    requestAnimationFrame(() => fit());
  };
  const rename = () => {
    if (!chart) return;
    const name = prompt("Chart name", chart.name);
    if (name && name !== chart.name) start(async () => { const r = await renameChart(chart.id, name); if (r?.error) setMsg(r.error); if (onChanged) onChanged(); else router.refresh(); });
  };
  const remove = () => {
    if (!chart || !confirm(`Delete the whole chart "${chart.name}" and everything on it? This can't be undone.`)) return;
    start(async () => { const r = await deleteChart(chart.id); if (r?.error) { setMsg(r.error); return; } if (onChanged) { onChanged(""); return; } router.push("/coach/flowcharts"); router.refresh(); });
  };

  const btn = "inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 text-[13px] font-semibold disabled:opacity-40";
  const tool = "inline-flex min-h-9 items-center rounded-lg px-2.5 text-[13px] font-semibold text-[#111] hover:bg-black/5 disabled:opacity-40";
  const b = boundsOf(nodes);
  const edgeList = Object.values(edges);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {charts.map((c) => {
          const cls = `inline-flex min-h-9 items-center rounded-full border px-3 text-[13px] ${c.id === chart?.id ? "border-accent text-accent" : "border-border text-dim"}`;
          return onPick
            ? <button key={c.id} type="button" onClick={() => { if (timer.current) { clearTimeout(timer.current); flush(); } onPick(c.id); }} className={cls}>{c.name}</button>
            : <Link key={c.id} href={`/coach/flowcharts?c=${c.id}`} className={cls}>{c.name}</Link>;
        })}
        <label className={`${btn} cursor-pointer`}>
          + Bring in Bubbl maps
          <input type="file" accept=".html,.htm,text/html" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      {!chart ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center text-[14px] text-dim">
          No flowcharts yet. In Bubbl.us, open a map → Export → HTML, then tap <b className="text-text">+ Bring in Bubbl maps</b> and pick the files (you can pick several at once).
        </div>
      ) : (
        <div className={full ? "fixed inset-0 z-50 flex flex-col bg-bg p-2" : ""}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-[13px] text-dim">{Object.keys(nodes).length} items · {edgeList.length} arrows{msg ? ` · ${msg}` : ""}</span>
            <button type="button" className={btn} onClick={undo} disabled={!hist.u} aria-label="Undo">↶</button>
            <button type="button" className={btn} onClick={redo} disabled={!hist.r} aria-label="Redo">↷</button>
            <button type="button" className={btn} onClick={() => { const r = box.current!.getBoundingClientRect(); zoomAt(1 / 1.25, r.width / 2, r.height / 2); }} aria-label="Zoom out">−</button>
            <button type="button" className={btn} onClick={() => { const r = box.current!.getBoundingClientRect(); zoomAt(1.25, r.width / 2, r.height / 2); }} aria-label="Zoom in">+</button>
            <button type="button" className={btn} onClick={() => fit(true)}>See all</button>
            {chart.kind !== "board" && <button type="button" className={btn} onClick={tidy} disabled={busy}>Tidy up</button>}
            <button type="button" className={btn} onClick={rename} disabled={busy}>Rename</button>
            <button type="button" className={btn} onClick={remove} disabled={busy}>Delete chart</button>
            <button type="button" className={btn} onClick={() => setFull((f) => !f)}>{full ? "Close full screen" : "Full screen"}</button>
          </div>
          <div ref={box} onPointerDown={onBgDown} onPointerMove={onBgMove} onPointerUp={onBgUp} onPointerCancel={onBgUp}
            className={`relative touch-none overflow-hidden rounded-2xl border border-border ${full ? "flex-1" : "h-[calc(100dvh-230px)] min-h-[420px]"}`}
            style={{ background: "#f2f2f2", backgroundImage: "radial-gradient(#d4d4d8 1px, transparent 1px)", backgroundSize: "22px 22px" }}>
            <div ref={inner} className="absolute left-0 top-0 origin-top-left" style={{ transform: "translate(20px, 20px) scale(0.6)" }}>
              <svg className="pointer-events-none absolute overflow-visible" style={{ left: 0, top: 0, zIndex: 0 }} width={Math.max(1, b.x1)} height={Math.max(1, b.y1)}>
                <defs>
                  <marker id="fa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" markerUnits="strokeWidth" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke" /></marker>
                </defs>
                {edgeList.map((e) => {
                  const a = nodes[e.from_id], c = nodes[e.to_id]; if (!a || !c) return null;
                  const g = edgeGeom(geo(a), geo(c), e.from_side, e.to_side), on = sel?.t === "edge" && sel.id === e.id;
                  const w = Math.max(2, e.width ?? 2);
                  return (
                    <g key={e.id}>
                      <path d={g.d} fill="none" stroke="transparent" strokeWidth={40} className="pointer-events-auto cursor-pointer" data-edge
                        onPointerDown={(ev) => { ev.stopPropagation(); setSel({ t: "edge", id: e.id }); setConnect(null); }} />
                      <path d={g.d} fill="none" stroke={on ? "#2563eb" : e.color ?? "#333333"} strokeWidth={on ? w + 2 : w} strokeDasharray={e.dash ? `${w * 4},${w * 3}` : undefined}
                        markerEnd={e.arrow === "end" || e.arrow === "both" || !e.arrow ? "url(#fa)" : undefined} markerStart={e.arrow === "start" || e.arrow === "both" ? "url(#fa)" : undefined} />
                      {e.label && (
                        <foreignObject x={g.mid.x - 200} y={g.mid.y - 20} width={400} height={40} className="overflow-visible">
                          <div className="flex h-full items-center justify-center"><span className="rounded bg-white px-2 text-[20px] leading-tight text-[#333] [&_p]:m-0" dangerouslySetInnerHTML={{ __html: e.label }} /></div>
                        </foreignObject>
                      )}
                    </g>
                  );
                })}
              </svg>
              {list.map((n) => <NodeView key={n.id} n={n} selected={sel?.t === "node" && sel.id === n.id} editing={editing === n.id} connecting={connect === n.id} fontsReady={fontsReady} onDown={onNodeDown} onEdited={onEdited} />)}
            </div>

            {/* Add things */}
            <div className="absolute left-2 top-2 z-[5] flex flex-col gap-1 rounded-xl bg-white/95 p-1 shadow-md">
              <button type="button" className={tool} onClick={() => add("box")} title="Add a box">▭ Box</button>
              <button type="button" className={tool} onClick={() => add("ellipse")} title="Add a circle">◯ Circle</button>
              <button type="button" className={tool} onClick={() => add("sticky")} title="Add a sticky note">🗒 Sticky</button>
              <button type="button" className={tool} onClick={() => add("text")} title="Add text">T Text</button>
              <label className={`${tool} cursor-pointer`} title="Add a picture">🖼 Picture<input type="file" accept="image/*" className="hidden" onChange={(e) => { addPicture(e.target.files?.[0]); e.target.value = ""; }} /></label>
            </div>

            {/* What you can do with the selected bubble or arrow */}
            {(selNode || selEdge) && !editing && (
              <div className="absolute inset-x-2 bottom-2 z-[5] flex flex-wrap items-center gap-1 rounded-xl bg-white/95 p-1.5 text-[#111] shadow-lg">
                {connect ? <span className="px-2 text-[13px] font-semibold">Tap the bubble the arrow should point to… <button type="button" className="underline" onClick={() => setConnect(null)}>Cancel</button></span>
                  : selNode ? (<>
                    {selNode.kind !== "image" && <button type="button" className={tool} onClick={() => setEditing(selNode.id)}>✎ Text</button>}
                    <button type="button" className={tool} onClick={() => setOpen(selNode)}>Read</button>
                    <button type="button" className={tool} onClick={() => setConnect(selNode.id)}>→ Arrow</button>
                    {selNode.kind !== "image" && (<>
                      <span className="mx-1 flex flex-wrap gap-0.5" aria-label="Fill color">
                        {SWATCHES.map((c) => <button key={c} type="button" title={c === "transparent" ? "No fill" : c} onClick={() => patch({ bg: c === "transparent" ? null : c })}
                          className="size-6 rounded-full border border-black/20" style={{ background: c === "transparent" ? "repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 50%/8px 8px" : c }} />)}
                      </span>
                      <span className="mx-1 flex gap-0.5" aria-label="Text color">
                        {TEXT_COLORS.map((c) => <button key={c} type="button" title={`Text ${c}`} onClick={() => patch({ fg: c })} className="grid size-6 place-items-center rounded border border-black/20 bg-white text-[13px] font-bold" style={{ color: c }}>A</button>)}
                      </span>
                      <button type="button" className={tool} onClick={() => patch({ font_size: Math.max(6, Math.round((asBox(selNode).font_size ?? 24) / 1.2)) })}>A−</button>
                      <button type="button" className={tool} onClick={() => patch({ font_size: Math.round((asBox(selNode).font_size ?? 24) * 1.2) })}>A+</button>
                      <button type="button" className={tool} onClick={() => { const k = asBox(selNode).kind; patch({ kind: k === "box" ? "ellipse" : k === "ellipse" ? "sticky" : "box" }); }}>Shape</button>
                    </>)}
                    <button type="button" className={tool} onClick={() => patch({ z: maxZ() + 1 })}>Front</button>
                    <button type="button" className={tool} onClick={() => patch({ z: Math.min(0, ...Object.values(nodes).map((x) => x.z ?? 0)) - 1 })}>Back</button>
                    <button type="button" className={tool} onClick={duplicate}>Copy</button>
                    <button type="button" className={`${tool} text-[#c0392b]`} onClick={removeSel}>Delete</button>
                  </>) : selEdge ? (<>
                    <button type="button" className={tool} onClick={() => { const t = prompt("Arrow label (leave empty for none)", plainText(selEdge.label ?? "")); if (t !== null) change([], [{ ...selEdge, label: t.trim() ? `<p>${t.replace(/[<>&]/g, "")}</p>` : null }]); }}>Label</button>
                    <button type="button" className={tool} onClick={() => change([], [{ ...selEdge, dash: !selEdge.dash }])}>{selEdge.dash ? "Solid" : "Dashed"}</button>
                    <button type="button" className={tool} onClick={() => change([], [{ ...selEdge, from_id: selEdge.to_id, to_id: selEdge.from_id, from_side: selEdge.to_side, to_side: selEdge.from_side }])}>Flip</button>
                    <button type="button" className={`${tool} text-[#c0392b]`} onClick={removeSel}>Delete arrow</button>
                  </>) : null}
              </div>
            )}
          </div>
          <p className="mt-1 text-[12px] text-dim">Drag to move around · pinch or ⌘ + scroll to zoom · tap to select, drag to move, blue corner to resize · double-tap to type · ⌘Z undo</p>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={() => setOpen(null)} role="dialog" aria-modal="true">
          <div className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-2xl p-4 text-[15px] leading-6 shadow-xl [&_a]:underline [&_p]:m-0 [&_ul]:list-inside [&_ul]:list-disc"
            style={{ background: open.bg ?? "#fff", color: open.fg ?? "#111" }} onClick={(e) => e.stopPropagation()}>
            {open.kind === "image" && open.img
              ? <img src={`/api/coach/flow-image?p=${encodeURIComponent(open.img)}`} alt="" className="w-full" />
              : <div dangerouslySetInnerHTML={{ __html: open.kind === "doc" && open.html.startsWith("MD:") ? docToHtml(open.html.slice(3)) : open.html }} />}
            <div className="mt-3 text-right"><button type="button" onClick={() => setOpen(null)} className="rounded-lg bg-black/80 px-3 py-1.5 text-[13px] font-semibold text-white">Close</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
