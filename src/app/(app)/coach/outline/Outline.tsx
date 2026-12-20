"use client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDnd } from "@/components/useDnd";
import { cleanHtml, parseIndented, plain } from "@/lib/outline";
import { deleteOutline, saveOutline, type OItem } from "./actions";

/**
 * December 12 (Michael): his Workflowy, in the app, working like Workflowy.
 * - Click a bullet to zoom in; the path at the top (or Alt+←) zooms back out. The browser's back button works too.
 * - Enter: new bullet (splits the line if the cursor is in the middle) · Shift+Enter: note · Tab / Shift+Tab: indent /
 *   outdent · ⌘/Ctrl+Enter: complete · ⌘/Ctrl+↑ / ↓: collapse / expand · ⌘/Ctrl+Shift+↑ / ↓ (or Alt+Shift): move ·
 *   ⌘/Ctrl+Shift+Backspace: delete with everything under it · ⌘/Ctrl+B / I / U: bold / italic / underline ·
 *   ⌘/Ctrl+Shift+H: highlight · ⌘/Ctrl+K: link · Alt+→ / ←: zoom in / out · ⌘/Ctrl+Z, ⇧⌘Z: undo, redo.
 * - Search filters the outline to matching bullets and the bullets above them. Click a #tag or @name to search for it.
 * - On a phone: a toolbar above the keyboard, and swipe a bullet right to complete it.
 * Everything shows right away and saves a moment later.
 */

type Item = OItem;
type Row = { item: Item; depth: number; hasKids: boolean };
type Change = Map<string, Item | null>;
const uid = () => crypto.randomUUID();
const byPos = (a: Item, b: Item) => a.position - b.position;
const W = () => window as Window & { __dwtpPlannerAt?: number; __dwtpPlannerSaving?: boolean };

// ── caret helpers ───────────────────────────────────────────
function caretRange(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  return el.contains(r.startContainer) ? r : null;
}
function textBefore(el: HTMLElement) {
  const r = caretRange(el); if (!r) return "";
  const pre = document.createRange(); pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset); return pre.toString();
}
function textAfter(el: HTMLElement) {
  const r = caretRange(el); if (!r) return "";
  const post = document.createRange(); post.selectNodeContents(el); post.setStart(r.endContainer, r.endOffset); return post.toString();
}
function onFirstLine(el: HTMLElement) {
  const r = caretRange(el); if (!r) return true;
  const rect = r.getClientRects()[0]; if (!rect) return !textBefore(el).includes("\n");
  return rect.top - el.getBoundingClientRect().top < 14;
}
function onLastLine(el: HTMLElement) {
  const r = caretRange(el); if (!r) return true;
  const rect = r.getClientRects()[0]; if (!rect) return true;
  return el.getBoundingClientRect().bottom - rect.bottom < 14;
}
function placeCaret(el: HTMLElement, where: "start" | "end" | number) {
  el.focus();
  const sel = window.getSelection(); if (!sel) return;
  const r = document.createRange();
  if (where === "start" || where === "end") { r.selectNodeContents(el); r.collapse(where === "start"); }
  else {
    let left = where; const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n: Node | null; let set = false;
    while ((n = walk.nextNode())) { const len = n.textContent?.length ?? 0; if (left <= len) { r.setStart(n, left); r.collapse(true); set = true; break; } left -= len; }
    if (!set) { r.selectNodeContents(el); r.collapse(false); }
  }
  sel.removeAllRanges(); sel.addRange(r);
}

/** December 20: where the caret is across the screen, so ↑ / ↓ land in the same column on the next bullet. */
function caretX(el: HTMLElement) {
  const r = caretRange(el); const rect = r?.getClientRects()[0];
  return rect ? rect.left : null;
}
/** Put the caret in a bullet at screen column x, on its first or last line (Workflowy-style ↑ / ↓). */
function placeAtX(el: HTMLElement, x: number | null, line: "first" | "last") {
  el.scrollIntoView({ block: "nearest" });
  el.focus();
  const sel = window.getSelection(); if (!sel) return;
  if (x === null) { placeCaret(el, line === "first" ? "start" : "end"); return; }
  const b = el.getBoundingClientRect();
  const y = line === "first" ? b.top + 11 : b.bottom - 11;
  const cx = Math.min(Math.max(x, b.left + 1), b.right - 2);
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  let r: Range | null = null;
  if (d.caretPositionFromPoint) { const p = d.caretPositionFromPoint(cx, y); if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); } }
  else if (d.caretRangeFromPoint) r = d.caretRangeFromPoint(cx, y);
  if (r && el.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r); }
  else placeCaret(el, line === "first" ? "start" : "end");
}

/** Put the caret in a bullet where the mouse clicked (falls back to the end). */
function placeAtPoint(el: HTMLElement, x: number, y: number) {
  el.focus();
  const sel = window.getSelection(); if (!sel) return;
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  let r: Range | null = null;
  if (d.caretPositionFromPoint) { const p = d.caretPositionFromPoint(x, y); if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); } }
  else if (d.caretRangeFromPoint) r = d.caretRangeFromPoint(x, y);
  if (r && el.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r); } else placeCaret(el, "end");
}

// ── showing a bullet: tags and bare links become clickable (only while she isn't typing in it) ──
const TAG = /(^|[\s(])([#@][\w-]+)/g;
const URL_RE = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"']/g;
function decorate(el: HTMLElement) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = []; let n: Node | null;
  while ((n = walk.nextNode())) if (!(n.parentElement?.closest("a"))) nodes.push(n as Text);
  for (const t of nodes) {
    const s = t.textContent ?? "";
    if (!TAG.test(s) && !URL_RE.test(s)) continue;
    TAG.lastIndex = 0; URL_RE.lastIndex = 0;
    const html = s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(URL_RE, (u) => `<a data-auto href="${u}">${u}</a>`)
      .replace(TAG, (_m, pre: string, tag: string) => `${pre}<span data-tag="${tag}">${tag}</span>`);
    const span = document.createElement("span"); span.innerHTML = html;
    t.replaceWith(...Array.from(span.childNodes));
  }
}
/** What she typed, as Workflowy-style HTML (the decorations come back off). */
function readHtml(el: HTMLElement) {
  const c = el.cloneNode(true) as HTMLElement;
  c.querySelectorAll("[data-tag], a[data-auto]").forEach((x) => x.replaceWith(...Array.from(x.childNodes)));
  return cleanHtml(c.innerHTML.replace(/&nbsp;/g, " "));
}

export default function Outline({ initial, embedded = false }: { initial: Item[]; embedded?: boolean }) {
  const [items, setItems] = useState<Map<string, Item>>(() => new Map(initial.map((i) => [i.id, i])));
  const latest = useRef(items);
  useEffect(() => { latest.current = items; }, [items]);
  const kids = useMemo(() => {
    const m = new Map<string | null, Item[]>();
    for (const i of items.values()) { const k = i.parent_id && items.has(i.parent_id) ? i.parent_id : null; (m.get(k) ?? m.set(k, []).get(k)!).push(i); }
    for (const l of m.values()) l.sort(byPos);
    return m;
  }, [items]);
  const kidsRef = useRef(kids);
  useEffect(() => { kidsRef.current = kids; }, [kids]);

  // ── saving ──
  const dirty = useRef(new Set<string>()); const gone = useRef(new Set<string>());
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    const m = latest.current;
    const rows = [...dirty.current].map((id) => m.get(id)).filter((x): x is Item => !!x);
    const del = [...gone.current].filter((id) => !m.has(id));
    dirty.current.clear(); gone.current.clear();
    if (!rows.length && !del.length) return;
    setStatus("Saving…"); W().__dwtpPlannerSaving = true;
    const a = del.length ? await deleteOutline(del) : { ok: true as const };
    const b = rows.length ? await saveOutline(rows) : { ok: true as const };
    W().__dwtpPlannerSaving = false;
    const err = ("error" in a && a.error) || ("error" in b && b.error);
    setStatus(err ? String(err) : "Saved");
  }, []);
  const later = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 700); }, [flush]);
  useEffect(() => {
    const out = () => void flush();
    window.addEventListener("pagehide", out);
    return () => { window.removeEventListener("pagehide", out); out(); };
  }, [flush]);

  // ── every change goes through here (so undo works) ──
  const past = useRef<{ before: Change; after: Change; typing?: string; at: number }[]>([]);
  const future = useRef<typeof past.current>([]);
  const applyRaw = useCallback((ch: Change) => {
    setItems((prev) => {
      const m = new Map(prev);
      for (const [id, v] of ch) { if (v) { m.set(id, v); dirty.current.add(id); } else { m.delete(id); gone.current.add(id); } }
      latest.current = m;
      return m;
    });
    later();
  }, [later]);
  const commit = useCallback((upserts: Item[], removeIds: string[] = [], typing?: string) => {
    const m = latest.current, k = kidsRef.current;
    const before: Change = new Map(), after: Change = new Map();
    for (const u of upserts) { before.set(u.id, m.get(u.id) ?? null); after.set(u.id, u); }
    const all = (id: string) => { const out: string[] = []; const st = [id]; while (st.length) { const x = st.pop()!; out.push(x); for (const c of k.get(x) ?? []) st.push(c.id); } return out; };
    for (const r of removeIds) for (const id of all(r)) { if (!m.has(id)) continue; before.set(id, m.get(id)!); after.set(id, null); }
    const now = Date.now(), last = past.current.at(-1);
    if (typing && last?.typing === typing && now - last.at < 1500 && after.size === 1) { last.after.set(typing, after.get(typing)!); last.at = now; }
    else { past.current.push({ before, after, typing, at: now }); if (past.current.length > 300) past.current.shift(); }
    future.current = [];
    W().__dwtpPlannerAt = now;
    applyRaw(after);
  }, [applyRaw]);
  // The bullet she's typing in doesn't redraw on its own, so undo/redo puts its text back by hand.
  const refreshActive = (ch: Change) => {
    const a = document.activeElement as HTMLElement | null; const id = a?.dataset.ot; const v = id ? ch.get(id) : undefined;
    if (a && v) { a.innerHTML = v.text; placeCaret(a, "end"); }
  };
  const undo = useCallback(() => { const e = past.current.pop(); if (!e) return; future.current.push(e); applyRaw(e.before); refreshActive(e.before); }, [applyRaw]);
  const redo = useCallback(() => { const e = future.current.pop(); if (!e) return; past.current.push(e); applyRaw(e.after); refreshActive(e.after); }, [applyRaw]);

  // ── zoom (in the address, so the back button works) ──
  const [zoom, setZoomState] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { const z = new URLSearchParams(location.search).get("z"); setZoomState(z && latest.current.has(z) ? z : null); };
    read(); window.addEventListener("popstate", read); return () => window.removeEventListener("popstate", read);
  }, []);
  const setZoom = useCallback((id: string | null) => {
    setZoomState(id); history.pushState(null, "", id ? `?z=${id}` : location.pathname); window.scrollTo(0, 0);
  }, []);
  const crumbs = useMemo(() => { const out: Item[] = []; let p = zoom ? items.get(zoom) : undefined; while (p) { out.unshift(p); p = p.parent_id ? items.get(p.parent_id) : undefined; } return out; }, [zoom, items]);

  // ── what's on screen ──
  const [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(false);
  useEffect(() => { try { if (localStorage.getItem("dwtp-wf-done") === "1") setShowDone(true); } catch {} }, []); // eslint-disable-line react-hooks/set-state-in-effect -- read once
  const rows = useMemo(() => {
    const out: Row[] = []; const needle = q.trim().toLowerCase();
    const vis = (i: Item) => showDone || !i.done;
    if (!needle) {
      const walk = (pid: string | null, d: number) => { for (const i of kids.get(pid) ?? []) { if (!vis(i)) continue; const ks = (kids.get(i.id) ?? []).filter(vis); out.push({ item: i, depth: d, hasKids: ks.length > 0 }); if (!i.collapsed && ks.length) walk(i.id, d + 1); } };
      walk(zoom, 0);
      return out;
    }
    const keep = new Set<string>();
    const hit = (i: Item) => plain(i.text).toLowerCase().includes(needle) || (i.note ?? "").toLowerCase().includes(needle);
    const scan = (pid: string | null): boolean => { let any = false; for (const i of kids.get(pid) ?? []) { if (!vis(i)) continue; const sub = scan(i.id); if (sub || hit(i)) { keep.add(i.id); any = true; } } return any; };
    scan(zoom);
    const walk = (pid: string | null, d: number) => { for (const i of kids.get(pid) ?? []) { if (!keep.has(i.id)) continue; out.push({ item: i, depth: d, hasKids: (kids.get(i.id) ?? []).some((c) => keep.has(c.id)) }); walk(i.id, d + 1); } };
    walk(zoom, 0);
    return out;
  }, [kids, zoom, q, showDone]);
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);

  // ── December 20: selecting whole bullets (drag across them, Shift+click, or Shift+↑ / ↓) ──
  const [sel, setSel] = useState<{ anchor: string; focus: string } | null>(null);
  const selRef = useRef(sel);
  useEffect(() => { selRef.current = sel; }, [sel]);
  const selIds = useMemo(() => {
    if (!sel) return new Set<string>();
    const a = rows.findIndex((r) => r.item.id === sel.anchor), b = rows.findIndex((r) => r.item.id === sel.focus);
    if (a < 0 || b < 0) return new Set<string>();
    return new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.item.id));
  }, [sel, rows]);
  // The top ones only (a bullet's children move and delete with it), in on-screen order.
  const selRoots = useMemo(() => rows.filter((r) => {
    if (!selIds.has(r.item.id)) return false;
    for (let p = r.item.parent_id ? items.get(r.item.parent_id) : undefined; p; p = p.parent_id ? items.get(p.parent_id) : undefined) if (selIds.has(p.id)) return false;
    return true;
  }).map((r) => r.item.id), [rows, selIds, items]);
  const selIdsRef = useRef(selIds); const selRootsRef = useRef(selRoots);
  useEffect(() => { selIdsRef.current = selIds; selRootsRef.current = selRoots; }, [selIds, selRoots]);
  const box = useRef<{ id: string; active: boolean } | null>(null);
  const gdrag = useRef<{ x: number; y: number; live: boolean; id: string } | null>(null);
  const [gGhost, setGGhost] = useState<{ x: number; y: number } | null>(null);
  const [gOver, setGOver] = useState<string | null>(null);
  const justMoved = useRef(false);
  const clip = useRef<{ text: string; html: string; done?: boolean } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const mouseIsDown = useRef(false);

  // ── focus after a change ──
  const pending = useRef<{ id: string; at: "start" | "end" | number; note?: boolean } | null>(null);
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const focus = (id: string, at: "start" | "end" | number = "end", note = false) => { pending.current = { id, at, note }; };
  useLayoutEffect(() => {
    const p = pending.current; if (!p) return;
    const el = document.querySelector<HTMLElement>(`[data-o${p.note ? "n" : "t"}="${p.id}"]`);
    if (el) { pending.current = null; if (p.note) { el.focus(); const t = el as unknown as HTMLTextAreaElement; t.selectionStart = t.selectionEnd = t.value?.length ?? 0; } else placeCaret(el, p.at); }
  });

  // ── outline operations ──
  const sib = (i: Item) => kidsRef.current.get(i.parent_id && latest.current.has(i.parent_id) ? i.parent_id : null) ?? [];
  const posAfter = (i: Item) => { const s = sib(i); const k = s.findIndex((x) => x.id === i.id); const nx = s[k + 1]; return nx ? (i.position + nx.position) / 2 : i.position + 1; };
  const posBefore = (i: Item) => { const s = sib(i); const k = s.findIndex((x) => x.id === i.id); const pv = s[k - 1]; return pv ? (pv.position + i.position) / 2 : i.position - 1; };
  const lastPos = (pid: string | null) => (kidsRef.current.get(pid) ?? []).at(-1)?.position ?? 0;
  const blank = (parent_id: string | null, position: number, text = ""): Item => ({ id: uid(), parent_id, text, note: null, position, done: false, collapsed: false });

  const ops = {
    text(i: Item, html: string) { if (html !== i.text) commit([{ ...i, text: html }], [], i.id); },
    note(i: Item, note: string) { commit([{ ...i, note: note || null }], [], `n${i.id}`); },
    enter(i: Item, el: HTMLElement) {
      const before = textBefore(el), after = textAfter(el);
      const shownKids = !i.collapsed && (kidsRef.current.get(i.id) ?? []).some((c) => showDone || !c.done);
      if (!after && (before || !i.text)) { // at the end: a new bullet below (inside, if it's open with bullets under it)
        const n = shownKids ? blank(i.id, ((kidsRef.current.get(i.id) ?? [])[0]?.position ?? 1) - 1) : blank(i.parent_id, posAfter(i));
        commit([n]); focus(n.id, "start"); return;
      }
      if (!before) { const n = blank(i.parent_id, posBefore(i)); commit([n]); focus(i.id, "start"); return; } // at the start: a new bullet above
      // In the middle: split the line.
      const r = caretRange(el)!; const tail = document.createRange(); tail.setStart(r.endContainer, r.endOffset); tail.setEnd(el, el.childNodes.length);
      const frag = tail.extractContents(); const box = document.createElement("div"); box.appendChild(frag);
      const n = blank(i.parent_id, posAfter(i), cleanHtml(box.innerHTML));
      commit([{ ...i, text: readHtml(el) }, n]); focus(n.id, "start");
    },
    indent(i: Item) {
      const s = sib(i); const k = s.findIndex((x) => x.id === i.id); const prev = s.slice(0, k).reverse().find((x) => showDone || !x.done);
      if (!prev) return;
      commit([{ ...prev, collapsed: false }, { ...i, parent_id: prev.id, position: lastPos(prev.id) + 1 }]); focus(i.id, caretOffset(i.id));
    },
    outdent(i: Item) {
      if (!i.parent_id || i.parent_id === zoom) return;
      const p = latest.current.get(i.parent_id); if (!p) return;
      commit([{ ...i, parent_id: p.parent_id, position: posAfter(p) }]); focus(i.id, caretOffset(i.id));
    },
    move(i: Item, dir: -1 | 1) {
      const s = sib(i).filter((x) => showDone || !x.done); const k = s.findIndex((x) => x.id === i.id); const o = s[k + dir];
      if (o) { commit([{ ...i, position: o.position }, { ...o, position: i.position }]); focus(i.id, caretOffset(i.id)); return; }
      // At the top or bottom of its list: Workflowy moves it into the neighbouring list (the parent's previous / next sibling).
      const p = i.parent_id ? latest.current.get(i.parent_id) : undefined; if (!p || p.id === zoom) return;
      const ps = sib(p); const pk = ps.findIndex((x) => x.id === p.id); const np = ps[pk + dir]; if (!np) return;
      const target = dir < 0 ? lastPos(np.id) + 1 : ((kidsRef.current.get(np.id) ?? [])[0]?.position ?? 1) - 1;
      commit([{ ...np, collapsed: false }, { ...i, parent_id: np.id, position: target }]); focus(i.id, caretOffset(i.id));
    },
    complete(i: Item) {
      const k = rowsRef.current.findIndex((r) => r.item.id === i.id);
      commit([{ ...i, done: !i.done }]);
      if (!i.done && !showDone) { const nx = rowsRef.current[k + 1] ?? rowsRef.current[k - 1]; if (nx) focus(nx.item.id, "end"); }
      else focus(i.id, caretOffset(i.id));
    },
    remove(i: Item) {
      const k = rowsRef.current.findIndex((r) => r.item.id === i.id); const pv = rowsRef.current[k - 1];
      commit([], [i.id]); if (pv) focus(pv.item.id, "end");
    },
    backspace(i: Item, el: HTMLElement): boolean {
      const ks = kidsRef.current.get(i.id) ?? [];
      const k = rowsRef.current.findIndex((r) => r.item.id === i.id); const pv = rowsRef.current[k - 1]?.item;
      if (!plain(i.text).trim() && !ks.length) { commit([], [i.id]); if (pv) focus(pv.id, "end"); return true; }
      // At the start of a line with text: join it onto the bullet above, if that one has nothing under it.
      if (pv && !ks.length && !(kidsRef.current.get(pv.id) ?? []).length) {
        const at = plain(pv.text).length;
        commit([{ ...pv, text: cleanHtml(pv.text + readHtml(el)) }], [i.id]); focus(pv.id, at); return true;
      }
      return false;
    },
    collapse(i: Item, shut: boolean) { if ((kidsRef.current.get(i.id) ?? []).length && i.collapsed !== shut) commit([{ ...i, collapsed: shut }]); },
    // December 20: ↑ / ↓ move the caret straight away (to the same column), indented or not.
    up(i: Item, x: number | null) {
      const k = rowsRef.current.findIndex((r) => r.item.id === i.id); const id = k > 0 ? rowsRef.current[k - 1].item.id : k === 0 && zoom ? zoom : null;
      const el = id ? document.querySelector<HTMLElement>(`[data-ot="${id}"]`) : null;
      if (el) placeAtX(el, x, "last");
    },
    down(i: Item, x: number | null) {
      const k = i.id === zoom ? -1 : rowsRef.current.findIndex((r) => r.item.id === i.id); const nx = rowsRef.current[k + 1];
      const el = nx ? document.querySelector<HTMLElement>(`[data-ot="${nx.item.id}"]`) : null;
      if (el) placeAtX(el, x, "first");
    },
    // December 20: Shift+↑ / ↓ at the top or bottom of a bullet starts selecting whole bullets.
    extendFrom(i: Item, dir: -1 | 1) {
      const k = rowsRef.current.findIndex((r) => r.item.id === i.id); const o = rowsRef.current[k + dir]; if (!o) return;
      (document.activeElement as HTMLElement | null)?.blur(); window.getSelection()?.removeAllRanges();
      setSel({ anchor: i.id, focus: o.item.id });
    },
    extend(dir: -1 | 1) {
      const s = selRef.current; if (!s) return;
      const k = rowsRef.current.findIndex((r) => r.item.id === s.focus); const o = rowsRef.current[k + dir]; if (o) setSel({ ...s, focus: o.item.id });
    },
    deleteSel() {
      const ids = selRootsRef.current; if (!ids.length) return;
      const k = rowsRef.current.findIndex((r) => r.item.id === ids[0]); const pv = rowsRef.current[k - 1];
      commit([], ids); setSel(null); if (pv) focus(pv.item.id, "end");
    },
    // Move the selected bullets (and everything under them) in front of another bullet, or to the end.
    moveSel(before: string | null) {
      const ids = selRootsRef.current; if (!ids.length) return;
      const m = latest.current; const moving = new Set(ids);
      const b = before ? m.get(before) : null;
      if (before && !b) return;
      if (b) for (let p: Item | undefined = b; p; p = p.parent_id ? m.get(p.parent_id) : undefined) if (moving.has(p.id)) return; // not into themselves
      const parent = b ? (b.parent_id && m.has(b.parent_id) ? b.parent_id : null) : zoom;
      const list = (kidsRef.current.get(parent) ?? []).filter((x) => !moving.has(x.id));
      let lo: number, hi: number;
      if (b) { const k = list.findIndex((x) => x.id === b.id); lo = k > 0 ? list[k - 1].position : b.position - 1; hi = b.position; }
      else { lo = list.at(-1)?.position ?? 0; hi = lo + ids.length + 1; }
      const step = (hi - lo) / (ids.length + 1);
      commit(ids.map((id, n) => ({ ...m.get(id)!, parent_id: parent, position: lo + step * (n + 1) })));
    },
    // December 20: ⌘C / ⌘X on highlighted bullets. Copies them with everything under them, as an indented
    // list ("- " and two spaces per level, like Workflowy) plus a formatted version for Docs, Notes and email.
    copySel(cut: boolean) {
      const ids = selRootsRef.current; if (!ids.length) return;
      const m = latest.current, k = kidsRef.current; const vis = (i: Item) => showDone || !i.done;
      const txt: string[] = [];
      const html = (id: string, d: number): string => {
        const i = m.get(id); if (!i) return "";
        txt.push(`${"  ".repeat(d)}- ${plain(i.text)}`);
        if (i.note?.trim()) for (const l of i.note.split("\n")) txt.push(`${"  ".repeat(d + 1)}${l}`);
        const ks = (k.get(id) ?? []).filter(vis);
        const note = i.note?.trim() ? `<br><span style="color:#777">${i.note.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</span>` : "";
        return `<li>${i.text}${note}${ks.length ? `<ul>${ks.map((c) => html(c.id, d + 1)).join("")}</ul>` : ""}</li>`;
      };
      const h = `<ul>${ids.map((id) => html(id, 0)).join("")}</ul>`;
      clip.current = { text: txt.join("\n"), html: h };
      // A real (hidden) text selection, so the browser's own copy runs; the copy listener then fills in both versions.
      const el = document.createElement("div");
      el.textContent = clip.current.text; el.style.cssText = "position:fixed;left:-9999px;top:0;white-space:pre";
      document.body.appendChild(el);
      const r = document.createRange(); r.selectNodeContents(el); const ws = window.getSelection(); ws?.removeAllRanges(); ws?.addRange(r);
      setTimeout(() => {
        const c = clip.current; el.remove(); window.getSelection()?.removeAllRanges(); clip.current = null;
        if (c && !c.done) { // the browser didn't run its copy: write to the clipboard directly
          const cb = navigator.clipboard; if (!cb) return;
          const plainOnly = () => cb.writeText(c.text).catch(() => {});
          try { cb.write([new ClipboardItem({ "text/plain": new Blob([c.text], { type: "text/plain" }), "text/html": new Blob([c.html], { type: "text/html" }) })]).catch(plainOnly); } catch { plainOnly(); }
        }
      }, 0);
      setFlash(`${cut ? "Cut" : "Copied"} ${ids.length === 1 ? "1 bullet" : `${ids.length} bullets`}`);
      setTimeout(() => setFlash(null), 1600);
      if (cut) setTimeout(() => opsRef.current.deleteSel(), 0);
    },
    paste(i: Item, text: string) {
      const lines = parseIndented(text); if (!lines.length) return;
      const esc = (x: string) => cleanHtml(x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
      const out: Item[] = []; const stack: Item[] = []; const count = new Map<string, number>();
      const empty = !plain(i.text).trim();
      const base = i.position, step = (posAfter(i) - base) / (lines.length + 1);
      lines.forEach((l, k) => {
        const d = Math.min(l.depth, stack.length);
        if (k === 0 && empty) { const it = { ...i, text: esc(l.text) }; out.push(it); stack[0] = it; stack.length = 1; return; }
        const parent = d === 0 ? i.parent_id : stack[d - 1].id;
        const position = d === 0 ? base + step * (k + 1) : (count.set(parent!, (count.get(parent!) ?? 0) + 1), count.get(parent!)!);
        const n = blank(parent, position, esc(l.text)); out.push(n); stack[d] = n; stack.length = d + 1;
      });
      commit(out);
    },
    enterTitle(i: Item) { const n = blank(i.id, ((kidsRef.current.get(i.id) ?? [])[0]?.position ?? 1) - 1); commit([n]); focus(n.id, "start"); },
  };
  const caretOffset = (id: string) => { const el = document.querySelector<HTMLElement>(`[data-ot="${id}"]`); return el ? textBefore(el).length : "end"; };
  const opsRef = useRef(ops);
  useEffect(() => { opsRef.current = ops; });

  // ⌘Z / ⇧⌘Z for the whole outline (Workflowy's undo is for everything, typing included).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const t = e.target as HTMLElement | null;
      if (t?.matches("input:not([data-ot]), textarea:not([data-on])")) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo(); else undo();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [undo, redo]);

  // December 20: drag across bullets to select them; drag a selection to move it; keys for a selection.
  useEffect(() => {
    const rowAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-planner] [data-before]") ?? null;
    const inList = (x: number, y: number) => !!(document.elementFromPoint(x, y) as HTMLElement | null)?.closest("[data-planner] [data-drop='list']");
    const move = (e: PointerEvent) => {
      const g = gdrag.current;
      if (g) {
        if (!g.live && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
        if (!g.live) { g.live = true; document.body.style.userSelect = "none"; }
        e.preventDefault(); window.getSelection()?.removeAllRanges();
        setGGhost({ x: e.clientX, y: e.clientY });
        const r = rowAt(e.clientX, e.clientY);
        setGOver(r?.dataset.before ?? (inList(e.clientX, e.clientY) ? "__end" : null));
        return;
      }
      const b = box.current; if (!b) return;
      const r = rowAt(e.clientX, e.clientY); const id = r?.dataset.before;
      if (!id || (!b.active && id === b.id)) return;
      if (!b.active) { b.active = true; document.body.style.userSelect = "none"; (document.activeElement as HTMLElement | null)?.blur(); }
      e.preventDefault(); window.getSelection()?.removeAllRanges();
      setSel({ anchor: b.id, focus: id });
    };
    const up = (e: PointerEvent) => {
      const g = gdrag.current; gdrag.current = null;
      if (g?.live) {
        document.body.style.userSelect = ""; window.getSelection()?.removeAllRanges();
        justMoved.current = true; setTimeout(() => { justMoved.current = false; }, 60);
        const r = rowAt(e.clientX, e.clientY); const before = r?.dataset.before ?? null;
        setGGhost(null); setGOver(null);
        if (before && selIdsRef.current.has(before)) return;
        if (before || inList(e.clientX, e.clientY)) opsRef.current.moveSel(before);
        return;
      }
      if (g) { // December 20: a plain click inside the selection unselects and puts the cursor in that bullet
        setSel(null);
        const el = document.querySelector<HTMLElement>(`[data-ot="${g.id}"]`);
        if (el) placeAtPoint(el, e.clientX, e.clientY);
        return;
      }
      const b = box.current; box.current = null;
      if (b?.active) { document.body.style.userSelect = ""; window.getSelection()?.removeAllRanges(); justMoved.current = true; setTimeout(() => { justMoved.current = false; }, 60); }
    };
    const down = (e: PointerEvent) => { if (selRef.current && !(e.target as HTMLElement | null)?.closest("[data-planner] [data-before]")) setSel(null); };
    const key = (e: KeyboardEvent) => {
      if (!selRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t?.matches("input, textarea, [contenteditable=true]")) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === "c" || e.key.toLowerCase() === "x")) { opsRef.current.copySel(e.key.toLowerCase() === "x"); return; } // no preventDefault: the browser copies
      if (e.key === "Escape") { e.preventDefault(); setSel(null); return; }
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); opsRef.current.deleteSel(); return; }
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.shiftKey) { e.preventDefault(); opsRef.current.extend(e.key === "ArrowUp" ? -1 : 1); return; }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault(); const ids = selRootsRef.current; const id = e.key === "ArrowUp" ? ids[0] : rowsRef.current.filter((r) => selIdsRef.current.has(r.item.id)).at(-1)?.item.id;
        setSel(null); const el = id ? document.querySelector<HTMLElement>(`[data-ot="${id}"]`) : null; if (el) placeCaret(el, e.key === "ArrowUp" ? "start" : "end");
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    const copy = (e: ClipboardEvent) => {
      const c = clip.current; if (!c || !e.clipboardData) return;
      e.preventDefault(); e.clipboardData.setData("text/plain", c.text); e.clipboardData.setData("text/html", c.html); c.done = true;
    };
    document.addEventListener("copy", copy); document.addEventListener("cut", copy);
    // Highlighting text across two or more bullets (e.g. a drag that starts in the margin) becomes a bullet selection.
    const rowOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>("[data-planner] [data-before]")?.dataset.before;
    const selChange = () => {
      if (clip.current || gdrag.current || box.current?.active) return;
      const s = window.getSelection(); if (!s || s.isCollapsed || !s.anchorNode || !s.focusNode) return;
      const a = rowOf(s.anchorNode), f = rowOf(s.focusNode);
      if (!a || !f || a === f) return;
      setSel({ anchor: a, focus: f });
      if (mouseIsDown.current) { box.current = { id: a, active: true }; document.body.style.userSelect = "none"; }
      (document.activeElement as HTMLElement | null)?.blur(); s.removeAllRanges();
    };
    const md = () => { mouseIsDown.current = true; }, mu = () => { mouseIsDown.current = false; };
    document.addEventListener("selectionchange", selChange);
    window.addEventListener("mousedown", md, true); window.addEventListener("mouseup", mu, true);
    return () => {
      document.removeEventListener("copy", copy); document.removeEventListener("cut", copy);
      document.removeEventListener("selectionchange", selChange); window.removeEventListener("mousedown", md, true); window.removeEventListener("mouseup", mu, true);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key);
    };
  }, []);
  const onListPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const t = e.target as HTMLElement; const row = t.closest<HTMLElement>("[data-before]"); const id = row?.dataset.before;
    if (!id || t.closest("button[aria-label='Expand'], button[aria-label='Collapse'], textarea")) return;
    if (selIds.has(id)) { e.preventDefault(); e.stopPropagation(); gdrag.current = { x: e.clientX, y: e.clientY, live: false, id }; return; } // hold and drag moves the whole selection; a plain click goes into that bullet
    const active = (document.activeElement as HTMLElement | null)?.dataset.ot;
    if (e.shiftKey && (active || sel)) { e.preventDefault(); e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur(); setSel({ anchor: sel?.anchor ?? active!, focus: id }); return; }
    if (sel) setSel(null);
    if (!t.closest("[data-grip]")) box.current = { id, active: false };
  };

  // ── drag a bullet (by its dot) above another one ──
  const dnd = useDnd((id, _target, before) => {
    const m = latest.current; const it = m.get(id); const b = before ? m.get(before) : null;
    if (!it) return;
    if (!b) { commit([{ ...it, parent_id: zoom, position: lastPos(zoom) + 1 }]); return; }
    for (let p: Item | undefined = b; p; p = p.parent_id ? m.get(p.parent_id) : undefined) if (p.id === id) return; // not into itself
    commit([{ ...it, parent_id: b.parent_id, position: posBefore(b) }]);
  });

  // ── import from Workflowy ──
  const [importing, setImporting] = useState("");
  async function importOpml(file: File) {
    const doc = new DOMParser().parseFromString(await file.text(), "text/xml");
    let tops = Array.from(doc.querySelectorAll("body > outline"));
    if (tops.length === 1 && /^entire workflowy/i.test(tops[0].getAttribute("text") ?? "")) tops = Array.from(tops[0].children).filter((c) => c.tagName === "outline");
    const out: Item[] = [];
    const add = (els: Element[], parent: string | null, depth: number, base: number) => els.forEach((el, k) => {
      const ch = Array.from(el.children).filter((c) => c.tagName === "outline");
      const it: Item = { id: uid(), parent_id: parent, text: cleanHtml(el.getAttribute("text") ?? ""), note: el.getAttribute("_note") || null, position: base + k + 1, done: el.getAttribute("_complete") === "true", collapsed: depth >= 1 && ch.length > 0 };
      out.push(it); add(ch, it.id, depth + 1, 0);
    });
    add(tops, zoom, zoom ? 1 : 0, lastPos(zoom));
    if (!window.confirm(`Bring in ${out.length.toLocaleString()} bullets from ${file.name}?`)) return;
    W().__dwtpPlannerSaving = true;
    for (let i = 0; i < out.length; i += 1000) {
      setImporting(`Saving ${Math.min(out.length, i + 1000).toLocaleString()} of ${out.length.toLocaleString()}…`);
      const r = await saveOutline(out.slice(i, i + 1000));
      if ("error" in r && r.error) { setImporting(`Stopped: ${r.error}`); W().__dwtpPlannerSaving = false; return; }
    }
    W().__dwtpPlannerSaving = false;
    setItems((prev) => { const m = new Map(prev); for (const x of out) m.set(x.id, x); latest.current = m; return m; });
    setImporting(`Brought in ${out.length.toLocaleString()} bullets.`);
  }

  const zoomItem = zoom ? items.get(zoom) : undefined;
  const allUnder = (id: string | null) => { const out: Item[] = []; const st = [...(kids.get(id) ?? [])]; while (st.length) { const x = st.pop()!; out.push(x); st.push(...(kids.get(x.id) ?? [])); } return out; };
  const setAll = (shut: boolean) => commit(allUnder(zoom).filter((i) => (kids.get(i.id) ?? []).length && i.collapsed !== shut).map((i) => ({ ...i, collapsed: shut })));
  const focused = focusId ? items.get(focusId) : undefined;

  return (
    <div data-planner className={`${embedded ? "rounded-[18px] pb-10" : "-mx-4 -mt-2 min-h-[100dvh] pb-40 sm:mx-0 sm:rounded-[18px]"} bg-white px-4 pt-3 font-[-apple-system,BlinkMacSystemFont,'Helvetica_Neue',Helvetica,Arial,sans-serif] text-[#111] sm:px-8`}>
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-2 border-b border-[#ececec] bg-white/95 px-4 py-2 backdrop-blur sm:-mx-8 sm:px-8">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} placeholder="Search" aria-label="Search"
          className="min-h-9 min-w-[8rem] flex-1 rounded-lg border border-[#ddd] bg-white px-3 text-[14px] outline-none focus:border-[#999]" />
        {q && <button type="button" onClick={() => setQ("")} className="text-[12px] text-[#666] underline">Clear</button>}
        <button type="button" onClick={() => { setShowDone((x) => { try { localStorage.setItem("dwtp-wf-done", x ? "0" : "1"); } catch {} return !x; }); }} className="min-h-9 rounded-lg border border-[#ddd] px-2.5 text-[12px] text-[#555]">{showDone ? "Hide completed" : "Show completed"}</button>
        <button type="button" onClick={() => setAll(false)} className="min-h-9 rounded-lg border border-[#ddd] px-2.5 text-[12px] text-[#555]">Expand all</button>
        <button type="button" onClick={() => setAll(true)} className="min-h-9 rounded-lg border border-[#ddd] px-2.5 text-[12px] text-[#555]">Collapse all</button>
        <button type="button" onClick={undo} title="Undo (⌘Z)" className="min-h-9 rounded-lg border border-[#ddd] px-2.5 text-[12px] text-[#555]">↶</button>
        <button type="button" onClick={redo} title="Redo (⇧⌘Z)" className="min-h-9 rounded-lg border border-[#ddd] px-2.5 text-[12px] text-[#555]">↷</button>
        <span className={`text-[11px] ${status && status !== "Saving…" && status !== "Saved" ? "text-[#c62828]" : "text-[#999]"}`}>{status}</span>
      </div>

      {/* Where she is: Home › … › the bullet she zoomed into */}
      <nav className="mt-3 flex flex-wrap items-center gap-1 text-[13px] text-[#777]">
        <button type="button" onClick={() => setZoom(null)} className="hover:underline">🏠</button>
        {crumbs.slice(0, -1).map((c) => <span key={c.id} className="flex items-center gap-1"><span>›</span><button type="button" onClick={() => setZoom(c.id)} className="max-w-[14rem] truncate hover:underline">{plain(c.text) || "Untitled"}</button></span>)}
      </nav>
      {zoomItem && (
        <div className="mt-2">
          <Line item={zoomItem} depth={-1} hasKids={false} title ops={opsRef} dnd={null} setZoom={setZoom} setQ={setQ} noteOpen={noteOpen === zoomItem.id} setNoteOpen={setNoteOpen} onFocus={setFocusId} />
        </div>
      )}

      <div className="mt-2" data-drop="list" onPointerDownCapture={onListPointerDown} onClickCapture={(e) => { if (justMoved.current) { e.stopPropagation(); e.preventDefault(); } }}>
        {rows.map((r) => (
          <Line key={r.item.id} item={r.item} depth={r.depth} hasKids={r.hasKids} ops={opsRef} dnd={dnd} setZoom={setZoom} setQ={setQ}
            noteOpen={noteOpen === r.item.id} setNoteOpen={setNoteOpen} onFocus={setFocusId} selected={selIds.has(r.item.id)}
            over={(dnd.overBefore === r.item.id && dnd.dragging !== r.item.id) || (gOver === r.item.id && !selIds.has(r.item.id))} />
        ))}
        {gOver === "__end" && <div className="h-0.5 bg-[#111]" />}
        {items.size === 0 && (
          <label className="mt-4 flex cursor-pointer flex-col items-start gap-1 rounded-xl border border-dashed border-[#bbb] p-4 text-[14px] text-[#333]">
            <b>Bring in your Workflowy</b>
            <span className="text-[13px] text-[#777]">In Workflowy: ⋯ next to the top bullet → Export all → OPML. Then pick that file here.</span>
            <span className="mt-1 rounded-lg bg-[#111] px-3 py-1.5 text-[13px] font-semibold text-white">Choose the OPML file</span>
            <input type="file" accept=".opml,.xml,text/xml" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importOpml(f); }} />
            {importing && <span className="text-[13px] text-[#333]">{importing}</span>}
          </label>
        )}
        {!rows.length && !q && (
          <button type="button" onClick={() => { const n = blank(zoom, lastPos(zoom) + 1); commit([n]); focus(n.id); }} className="mt-2 text-[14px] text-[#888] hover:text-[#111]">+ Add a bullet</button>
        )}
        {!rows.length && q && <p className="mt-3 text-[13px] text-[#888]">Nothing matches “{q}”.</p>}
        {rows.length > 0 && !q && (
          <button type="button" onClick={() => { const n = blank(zoom, lastPos(zoom) + 1); commit([n]); focus(n.id); }} className="ml-6 mt-1 text-[18px] leading-none text-[#bbb] hover:text-[#111]" aria-label="Add a bullet">+</button>
        )}
      </div>
      {dnd.ghost}
      {gGhost && (
        <div className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-[#111] px-3 py-1.5 text-[13px] font-semibold text-white shadow-xl" style={{ left: gGhost.x, top: gGhost.y }}>
          {selRoots.length === 1 ? "1 bullet" : `${selRoots.length} bullets`}
        </div>
      )}
      {((sel && selIds.size > 0) || flash) && !gGhost && (
        <div className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[#111] px-4 py-2 text-[12px] text-white shadow-xl">
          {flash ?? `${selIds.size} selected · ⌘C copies · drag to move · Delete removes · Esc to cancel`}
        </div>
      )}

      <details className="mt-8 text-[12px] text-[#777]">
        <summary className="cursor-pointer">Keyboard shortcuts · import</summary>
        <p className="mt-1 leading-relaxed">Click a bullet to zoom in · Alt+→ / Alt+← zoom in / out · Enter new bullet (splits the line) · Shift+Enter note · Tab / Shift+Tab indent / outdent · ⌘/Ctrl+Enter complete · ⌘/Ctrl+↑ / ↓ collapse / expand · ⌘/Ctrl+Shift+↑ / ↓ (or Alt+Shift+↑ / ↓) move · ⌘/Ctrl+Shift+Backspace delete with everything under it · ⌘/Ctrl+B / I / U bold, italic, underline · ⌘/Ctrl+Shift+H highlight · ⌘/Ctrl+K link · ⌘/Ctrl+Z undo, ⇧⌘Z redo · Click a #tag or @name to search for it · Drag across bullets to select them, then drag the selection to move it (Shift+click or Shift+↑ / ↓ selects too; Delete removes them) · Drag a bullet by its dot · On a phone: swipe a bullet right to complete it.</p>
        <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#ddd] px-3 py-1.5 text-[13px] text-[#333]">
          Import a Workflowy export (OPML){zoomItem ? " here" : ""}
          <input type="file" accept=".opml,.xml,text/xml" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importOpml(f); }} />
        </label>
        {importing && <p className="mt-1 text-[13px] text-[#333]">{importing}</p>}
      </details>

      {/* Phone toolbar, above the keyboard while she's typing in a bullet */}
      {focused && (
        <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+60px)] z-30 flex justify-center gap-0.5 border-t border-[#e5e5e5] bg-white/95 p-1 backdrop-blur md:hidden">
          {/* eslint-disable-next-line react-hooks/refs -- these only run when a button is tapped */}
          {([["⇤", "Outdent", () => ops.outdent(focused)], ["⇥", "Indent", () => ops.indent(focused)], ["↑", "Move up", () => ops.move(focused, -1)], ["↓", "Move down", () => ops.move(focused, 1)],
            ["✓", "Complete", () => ops.complete(focused)], ["✎", "Note", () => { setNoteOpen(focused.id); focus(focused.id, "end", true); }],
            ["B", "Bold", () => document.execCommand("bold")], ["🖍", "Highlight", () => highlight()], ["↶", "Undo", undo]] as [string, string, () => void][]).map(([icon, label, fn]) => (
            <button key={label} type="button" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={fn} aria-label={label} className="min-h-10 min-w-9 rounded-lg px-1.5 text-[15px] text-[#333] active:bg-[#eee]">{icon}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Highlight the selected words (or take the highlight off). */
function highlight() {
  const sel = window.getSelection(); if (!sel || !sel.rangeCount || sel.isCollapsed) return;
  const r = sel.getRangeAt(0);
  const mark = (r.commonAncestorContainer instanceof Element ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement)?.closest("mark");
  const host = (r.commonAncestorContainer instanceof Element ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement)?.closest("[data-ot]");
  if (!host) return;
  if (mark) mark.replaceWith(...Array.from(mark.childNodes));
  else { const m = document.createElement("mark"); m.appendChild(r.extractContents()); r.insertNode(m); }
  host.dispatchEvent(new Event("input", { bubbles: true }));
}
function addLink() {
  const sel = window.getSelection(); if (!sel || !sel.rangeCount || sel.isCollapsed) return;
  const url = window.prompt("Link to (https://…)"); if (!url) return;
  document.execCommand("createLink", false, /^(https?:|mailto:)/i.test(url) ? url : `https://${url}`);
}

const Line = memo(function Line({ item, depth, hasKids, title = false, ops, dnd, setZoom, setQ, noteOpen, setNoteOpen, onFocus, over = false, selected = false }: {
  item: Item; depth: number; hasKids: boolean; title?: boolean; ops: React.RefObject<unknown>; dnd: ReturnType<typeof useDnd> | null;
  setZoom: (id: string | null) => void; setQ: (q: string) => void; noteOpen: boolean; setNoteOpen: (id: string | null) => void; onFocus: (id: string | null) => void; over?: boolean; selected?: boolean;
}) {
  const o = new Proxy({}, { get: (_t, k: string) => (ops as unknown as { current: Record<string, (...a: unknown[]) => unknown> }).current[k] }) as Record<string, (...a: unknown[]) => unknown>;
  const el = useRef<HTMLDivElement>(null);
  // Show the saved text (with clickable tags and links) unless she's typing in it right now.
  useLayoutEffect(() => {
    const e = el.current; if (!e || document.activeElement === e) return;
    e.innerHTML = item.text; decorate(e);
  }, [item.text]);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const showNote = noteOpen || !!item.note;

  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const t = e.currentTarget, mod = e.metaKey || e.ctrlKey, k = e.key;
    if (k === "Enter" && mod) { e.preventDefault(); o.complete(item); return; }
    if (k === "Enter" && e.shiftKey) { e.preventDefault(); setNoteOpen(item.id); requestAnimationFrame(() => (document.querySelector(`[data-on="${item.id}"]`) as HTMLTextAreaElement | null)?.focus()); return; }
    if (k === "Enter") { e.preventDefault(); if (title) o.enterTitle(item); else o.enter(item, t); return; }
    if (k === "Tab") { e.preventDefault(); if (title) return; if (e.shiftKey) o.outdent(item); else o.indent(item); return; }
    if (k === "Backspace" && mod && e.shiftKey) { e.preventDefault(); o.remove(item); return; }
    if (k === "Backspace" && !mod && !textBefore(t) && window.getSelection()?.isCollapsed) { if (!title && o.backspace(item, t)) e.preventDefault(); return; }
    if ((k === "ArrowUp" || k === "ArrowDown") && e.shiftKey && (mod || e.altKey)) { e.preventDefault(); o.move(item, k === "ArrowUp" ? -1 : 1); return; }
    if (k === "ArrowUp" && mod) { e.preventDefault(); o.collapse(item, true); return; }
    if (k === "ArrowDown" && mod) { e.preventDefault(); o.collapse(item, false); return; }
    // December 20: → at the end of a bullet goes to the next one; ← at the start goes to the previous one.
    if ((k === "ArrowRight" || k === "ArrowLeft") && !e.shiftKey && !e.altKey && !mod && window.getSelection()?.isCollapsed) {
      const right = k === "ArrowRight";
      if (right ? !textAfter(t) : !textBefore(t)) {
        const rows = [...document.querySelectorAll<HTMLElement>("[data-planner] [data-ot]")];
        const n = rows.indexOf(t); const o = rows[n + (right ? 1 : -1)];
        if (o) { e.preventDefault(); o.scrollIntoView({ block: "nearest" }); o.focus(); placeCaret(o, right ? "start" : "end"); return; }
      }
    }
    if (k === "ArrowRight" && e.altKey) { e.preventDefault(); setZoom(item.id); return; }
    if (k === "ArrowLeft" && e.altKey) { e.preventDefault(); const p = new URLSearchParams(location.search).get("z"); if (p) history.back(); return; }
    if (k === "ArrowUp" && !e.shiftKey && onFirstLine(t)) { e.preventDefault(); o.up(item, caretX(t)); return; }
    if (k === "ArrowDown" && !e.shiftKey && onLastLine(t)) { e.preventDefault(); o.down(item, caretX(t)); return; }
    if ((k === "ArrowUp" || k === "ArrowDown") && e.shiftKey && !mod && !e.altKey && !title && (k === "ArrowUp" ? onFirstLine(t) && !textBefore(t) : onLastLine(t) && !textAfter(t))) {
      e.preventDefault(); o.extendFrom(item, k === "ArrowUp" ? -1 : 1); return;
    }
    if (mod && !e.altKey) {
      const key = k.toLowerCase();
      if (key === "b") { e.preventDefault(); document.execCommand("bold"); return; }
      if (key === "i") { e.preventDefault(); document.execCommand("italic"); return; }
      if (key === "u") { e.preventDefault(); document.execCommand("underline"); return; }
      if (key === "h" && e.shiftKey) { e.preventDefault(); highlight(); return; }
      if (key === "k") { e.preventDefault(); addLink(); return; }
    }
    if (k === "Escape") { t.blur(); }
  }

  return (
    <div data-drop="list" data-before={title ? undefined : item.id}
      className={`group relative flex items-start ${over ? "shadow-[inset_0_2px_0_#111]" : ""} ${selected ? "cursor-grab rounded bg-[#dbeafe]" : ""}`}
      style={{ paddingLeft: title ? 0 : depth * 26 }}
      onPointerDown={(e) => { if (e.pointerType !== "mouse") swipe.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => { const s = swipe.current; swipe.current = null; if (s && e.clientX - s.x > 80 && Math.abs(e.clientY - s.y) < 30 && !title) o.complete(item); }}
      {...(dnd && !title ? { onClickCapture: dnd.bind(item.id, plain(item.text) || "Untitled").onClickCapture } : {})}>
      {!title && (
        <>
          <button type="button" onClick={() => o.collapse(item, !item.collapsed)} aria-label={item.collapsed ? "Expand" : "Collapse"}
            className={`grid h-[26px] w-5 shrink-0 place-items-center text-[10px] text-[#999] ${hasKids ? "opacity-70 md:opacity-0 md:group-hover:opacity-100" : "invisible"}`}>{item.collapsed ? "▶" : "▼"}</button>
          <button type="button" {...(dnd ? { onPointerDown: dnd.bind(item.id, plain(item.text) || "Untitled").onPointerDown } : {})} data-grip
            onClick={() => setZoom(item.id)} aria-label="Zoom in" className="grid h-[26px] w-5 shrink-0 cursor-pointer touch-none place-items-center">
            <span className={`block size-[7px] rounded-full ${item.done ? "bg-[#c4c4c4]" : "bg-[#4b4b4b]"} ${hasKids && item.collapsed ? "outline outline-[5px] outline-[#dcdcdc]" : ""}`} />
          </button>
        </>
      )}
      <div className="min-w-0 flex-1">
        <div ref={el} data-ot={item.id} contentEditable suppressContentEditableWarning spellCheck
          onKeyDown={onKey}
          onInput={(e) => o.text(item, readHtml(e.currentTarget))}
          onFocus={() => onFocus(item.id)}
          onBlur={(e) => { onFocus(null); const x = e.currentTarget; x.innerHTML = cleanHtml(item.text); decorate(x); }}
          onPaste={(e) => {
            const txt = e.clipboardData.getData("text/plain"); e.preventDefault();
            if (txt.includes("\n") && !title) o.paste(item, txt); else document.execCommand("insertText", false, txt.replace(/\n/g, " "));
          }}
          onClick={(e) => {
            const a = (e.target as HTMLElement).closest("a"); if (a?.getAttribute("href")) { e.preventDefault(); window.open(a.getAttribute("href")!, "_blank", "noopener"); return; }
            const tag = (e.target as HTMLElement).closest("[data-tag]") as HTMLElement | null; if (tag) { e.preventDefault(); setQ(tag.dataset.tag ?? ""); }
          }}
          className={`min-h-[26px] whitespace-pre-wrap break-words py-[2px] leading-[22px] outline-none [&_a]:text-[#1565c0] [&_a]:underline [&_mark]:rounded-sm [&_mark]:bg-[#fff59d] [&_[data-tag]]:cursor-pointer [&_[data-tag]]:text-[#6b6b6b] [&_[data-tag]]:underline [&_[data-tag]]:decoration-dotted ${title ? "text-[26px] font-bold leading-[34px]" : "text-[15px]"} ${item.done ? "text-[#aaa] line-through" : ""}`} />
        {showNote && (
          <textarea data-on={item.id} defaultValue={item.note ?? ""} rows={1} placeholder="Note"
            onInput={(e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; o.note(item, t.value); }}
            ref={(t) => { if (t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; } }}
            onFocus={() => onFocus(item.id)}
            onBlur={() => { onFocus(null); if (!item.note) setNoteOpen(null); }}
            onKeyDown={(e) => {
              if ((e.key === "Enter" && e.shiftKey) || e.key === "Escape" || (e.key === "Backspace" && !e.currentTarget.value)) {
                e.preventDefault(); setNoteOpen(null); const x = document.querySelector<HTMLElement>(`[data-ot="${item.id}"]`); if (x) placeCaret(x, "end");
              }
            }}
            className="block w-full resize-none overflow-hidden bg-transparent pb-1 text-[13px] leading-[19px] text-[#777] outline-none" />
        )}
      </div>
    </div>
  );
});
