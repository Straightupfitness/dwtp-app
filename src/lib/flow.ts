/**
 * December 13 (Michael): his flowcharts. Bubbles keep simple formatting only: <b> <i> <u> <br> <ul> <li> <a href>.
 * Bubbl.us exports have no positions, so bubbles are laid out here (top to bottom, in layers) and he can drag them.
 */

export type NodeKind = "box" | "ellipse" | "sticky" | "text" | "image" | "doc";
export type FlowNode = {
  id: string; chart_id: string; html: string; bg: string | null; fg: string | null; x: number; y: number;
  // December 13: free-form boards (his Miro board). Bubbl bubbles leave these empty.
  kind?: NodeKind | null; w?: number | null; h?: number | null; z?: number | null; font?: string | null; font_size?: number | null;
  align?: string | null; valign?: string | null; stroke?: string | null; stroke_w?: number | null; dash?: boolean | null;
  radius?: number | null; rotation?: number | null; img?: string | null;
};
export type Side = "top" | "bottom" | "left" | "right";
export type FlowEdge = {
  id: string; chart_id: string; from_id: string; to_id: string;
  label?: string | null; from_side?: Side | null; to_side?: Side | null; color?: string | null; width?: number | null; dash?: boolean | null; arrow?: string | null;
};
export type FlowChart = { id: string; name: string; source: string | null; position: number; kind?: string | null };

/**
 * Board text keeps Miro's formatting: paragraphs, bold/italic/underline/strike, links, lists and colored text.
 * Only a color and a background color are kept from a style.
 */
export function cleanBoardHtml(s: string) {
  return String(s ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(\/?)strong\b[^>]*>/gi, "<$1b>").replace(/<(\/?)em\b[^>]*>/gi, "<$1i>")
    .replace(/<span\s[^>]*style="([^"]*)"[^>]*>/gi, (_m, st: string) => {
      const keep = st.split(";").map((d) => d.trim()).filter((d) => /^(color|background-color)\s*:\s*(rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)|#[0-9a-f]{3,8}|transparent)$/i.test(d));
      return keep.length ? `<span style="${keep.join(";")}">` : "<span>";
    })
    .replace(/<(b|i|u|s|p|ul|ol|li)\s[^>]*>/gi, "<$1>")
    .replace(/<br\s*\/?>/gi, "<br>")
    .replace(/<a\s[^>]*href="((?:https?:|mailto:)[^"]*)"[^>]*>/gi, '<a href="$1" target="_blank" rel="noreferrer">')
    .replace(/<(?!\/?(?:b|i|u|s|p|ul|ol|li|span)>|span style="[^"<>]*">|br>|a href="(?:https?:|mailto:)[^"]*" target="_blank" rel="noreferrer">|\/a>)[^>]*>/gi, "")
    .slice(0, 60000);
}

/** A Miro doc (markdown) as simple HTML: headings, bullets, bold. */
export function docToHtml(md: string) {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\\([_*#\-])/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\*([^*]+)\*/g, "<i>$1</i>");
  let out = "", list = false;
  for (const raw of md.split("\n")) {
    const l = raw.trimEnd();
    const li = l.match(/^\s*[-*]\s+(.*)$/);
    if (li) { if (!list) { out += "<ul>"; list = true; } out += `<li>${esc(li[1])}</li>`; continue; }
    if (list) { out += "</ul>"; list = false; }
    const hd = l.match(/^#{1,6}\s+(.*)$/);
    if (hd) out += `<p><b>${esc(hd[1])}</b></p>`;
    else if (l.trim()) out += `<p>${esc(l)}</p>`;
  }
  return cleanBoardHtml(out + (list ? "</ul>" : ""));
}

/** Miro's sticky-note colors. */
export const STICKY: Record<string, string> = {
  light_yellow: "#fff9b1", yellow: "#f5d128", orange: "#ff9d48", light_green: "#d5f692", green: "#c9df56", dark_green: "#93d275",
  cyan: "#67c6c0", light_pink: "#ffcee0", pink: "#ea94bb", violet: "#c6a2d2", red: "#f0939d", light_blue: "#a6ccf5", blue: "#6cd8fa",
  dark_blue: "#9ea9ff", gray: "#e6e6e6", black: "#000000",
};

/** Keep only the tags above (works on the server too: no DOM). */
export function cleanFlowHtml(s: string) {
  return String(s ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(\/?)strong\b[^>]*>/gi, "<$1b>").replace(/<(\/?)em\b[^>]*>/gi, "<$1i>")
    .replace(/<(b|i|u|ul|li)\s[^>]*>/gi, "<$1>")
    .replace(/<br\s*\/?>/gi, "<br>")
    .replace(/<a\s[^>]*href="((?:https?:|mailto:)[^"]*)"[^>]*>/gi, '<a href="$1" target="_blank" rel="noreferrer">')
    .replace(/<(?!\/?(?:b|i|u|ul|li)>|br>|a href="(?:https?:|mailto:)[^"]*" target="_blank" rel="noreferrer">|\/a>)[^>]*>/gi, "")
    .replace(/<(b|i|u)>((?:\s|<br>)*)<\/\1>/g, "$2")
    .replace(/(<br>\s*){3,}/g, "<br><br>")
    .replace(/^(\s|<br>)+|(\s|<br>)+$/g, "")
    .slice(0, 30000);
}

const COLOR = /^(rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|#[0-9a-f]{3,8})$/i;
export const cleanColor = (c: unknown) => (typeof c === "string" && COLOR.test(c.trim()) ? c.trim() : null);

export const plainText = (html: string) => html.replace(/<br>|<\/li>/g, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');

/** Size of a bubble on the chart. Long bubbles are cut off (tap to read all of it). */
export const NODE_W = 240;
export const MAX_LINES = 10;
export function nodeHeight(html: string) {
  const lines = plainText(html).split("\n").reduce((a, l) => a + Math.max(1, Math.ceil(l.length / 30)), 0);
  return 22 + Math.min(MAX_LINES, Math.max(1, lines)) * 18;
}

/** Turn the inside of one Bubbl bubble into simple HTML (browser only: uses the DOM). */
function simplify(el: Element): string {
  let out = "";
  el.childNodes.forEach((n) => {
    if (n.nodeType === 3) { out += (n.textContent ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); return; }
    if (n.nodeType !== 1) return;
    const e = n as Element, tag = e.tagName.toLowerCase(), inner = simplify(e);
    if (tag === "br") out += "<br>";
    else if (tag === "img") out += e.getAttribute("alt") ?? "";
    else if (tag === "b" || tag === "strong") out += inner.trim() ? `<b>${inner}</b>` : inner;
    else if (tag === "i" || tag === "em") out += inner.trim() ? `<i>${inner}</i>` : inner;
    else if (tag === "u") out += `<u>${inner}</u>`;
    else if (tag === "a") { const h = e.getAttribute("href") ?? ""; out += /^(https?:|mailto:)/i.test(h) ? `<a href="${h.replace(/"/g, "%22")}">${inner}</a>` : inner; }
    else if (tag === "ul" || tag === "ol") out += `<ul>${inner}</ul>`;
    else if (tag === "li") out += `<li>${inner}</li>`;
    else if (/^(div|p|h\d|section|blockquote|pre)$/.test(tag)) out += (out && !out.endsWith("<br>") ? "<br>" : "") + inner + "<br>";
    else out += inner;
  });
  return out;
}

/**
 * Read a Bubbl.us "HTML" export: every bubble (with its colors) and every arrow between bubbles. Bubbles nested
 * inside another bubble (Bubbl's "children") become arrows from the parent too.
 */
export function parseBubbl(htmlText: string) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const name = (doc.querySelector("title")?.textContent ?? "").trim() || "Flowchart";
  const bubbles = [...doc.querySelectorAll("div.bubble")];
  const idOf = new Map<string, string>();
  for (const b of bubbles) if (b.id) idOf.set(b.id, crypto.randomUUID());
  const nodes: { id: string; html: string; bg: string | null; fg: string | null }[] = [];
  const edges: { from: string; to: string }[] = [];
  const seen = new Set<string>();
  const addEdge = (a?: string, b?: string) => { if (a && b && a !== b && !seen.has(a + b)) { seen.add(a + b); edges.push({ from: a, to: b }); } };
  for (const b of bubbles) {
    const id = idOf.get(b.id);
    if (!id) continue;
    const textEl = [...b.children].find((c) => c.classList.contains("bubble-text"));
    const noteEl = [...b.children].find((c) => c.classList.contains("bubble-note"));
    let html = textEl ? simplify(textEl) : "";
    if (noteEl && (noteEl.textContent ?? "").trim()) html += `<br><br><i>${simplify(noteEl)}</i>`;
    nodes.push({ id, html: cleanFlowHtml(html), bg: cleanColor((b as HTMLElement).style.background || (b as HTMLElement).style.backgroundColor), fg: cleanColor((textEl as HTMLElement | undefined)?.style.color) });
    const lines = [...b.children].find((c) => c.classList.contains("lines-container"));
    lines?.querySelectorAll(".lines-outgoing a.line").forEach((a) => addEdge(id, idOf.get((a.getAttribute("href") ?? "").replace("#", ""))));
    const kids = [...b.children].find((c) => c.classList.contains("children-container"));
    if (kids) for (const k of kids.children) if (k.classList.contains("bubble")) addEdge(id, idOf.get(k.id));
  }
  return { name, nodes, edges };
}

/**
 * Lay a chart out top to bottom: each separate group of connected bubbles in layers (arrows point down), groups
 * packed in rows. Returns the top-left corner of every bubble.
 */
export function layoutFlow(nodes: { id: string; html: string }[], edges: { from: string; to: string }[]) {
  const GAP_X = 36, GAP_Y = 80, GROUP_GAP = 140;
  const ids = nodes.map((n) => n.id), H = new Map(nodes.map((n) => [n.id, nodeHeight(n.html)]));
  const out = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const e of edges) if (out.has(e.from) && out.has(e.to)) out.get(e.from)!.push(e.to);
  // Groups of connected bubbles.
  const parent = new Map(ids.map((i) => [i, i]));
  const find = (x: string): string => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x)!)!); x = parent.get(x)!; } return x; };
  for (const e of edges) if (parent.has(e.from) && parent.has(e.to)) parent.set(find(e.from), find(e.to));
  const groups = new Map<string, string[]>();
  for (const id of ids) (groups.get(find(id)) ?? groups.set(find(id), []).get(find(id))!).push(id);

  const pos = new Map<string, { x: number; y: number }>();
  const boxes: { ids: string[]; w: number; h: number; local: Map<string, { x: number; y: number }> }[] = [];
  for (const g of groups.values()) {
    const inG = new Set(g);
    // Drop arrows that loop back (so layers go one way), found with a depth-first walk.
    const dag = new Map<string, string[]>(g.map((i) => [i, []]));
    const state = new Map<string, number>();
    const visit = (s: string) => {
      const stack: [string, number][] = [[s, 0]];
      state.set(s, 1);
      while (stack.length) {
        const top = stack[stack.length - 1], kids = out.get(top[0])!.filter((k) => inG.has(k));
        if (top[1] >= kids.length) { state.set(top[0], 2); stack.pop(); continue; }
        const k = kids[top[1]++];
        if (!state.has(k)) { dag.get(top[0])!.push(k); state.set(k, 1); stack.push([k, 0]); }
        else if (state.get(k) === 2) dag.get(top[0])!.push(k);
      }
    };
    const indeg = new Map(g.map((i) => [i, 0]));
    for (const e of edges) if (inG.has(e.to) && inG.has(e.from)) indeg.set(e.to, indeg.get(e.to)! + 1);
    for (const s of [...g.filter((i) => !indeg.get(i)), ...g]) if (!state.has(s)) visit(s);
    // Layer = longest path from a starting bubble.
    const din = new Map(g.map((i) => [i, 0]));
    for (const [, ks] of dag) for (const k of ks) din.set(k, din.get(k)! + 1);
    const rank = new Map(g.map((i) => [i, 0]));
    const q = g.filter((i) => !din.get(i));
    for (let qi = 0; qi < q.length; qi++) for (const k of dag.get(q[qi])!) {
      rank.set(k, Math.max(rank.get(k)!, rank.get(q[qi])! + 1));
      din.set(k, din.get(k)! - 1);
      if (!din.get(k)) q.push(k);
    }
    const layers: string[][] = [];
    for (const i of q) (layers[rank.get(i)!] ??= []).push(i);
    // Order inside each layer by where the bubbles they connect to sit (a few sweeps down and up).
    const up = new Map<string, string[]>(g.map((i) => [i, []]));
    for (const [a, ks] of dag) for (const k of ks) up.get(k)!.push(a);
    const at = new Map<string, number>();
    const index = () => layers.forEach((l) => l.forEach((i, k) => at.set(i, k)));
    index();
    for (let sweep = 0; sweep < 6; sweep++) {
      const down = sweep % 2 === 0;
      const order = down ? layers.map((_, i) => i).slice(1) : layers.map((_, i) => i).reverse().slice(1);
      for (const li of order) {
        const nb = (i: string) => (down ? up.get(i)! : dag.get(i)!).filter((k) => rank.get(k) === li + (down ? -1 : 1));
        const score = new Map(layers[li].map((i) => { const ns = nb(i); return [i, ns.length ? ns.reduce((a, k) => a + at.get(k)!, 0) / ns.length : at.get(i)!]; }));
        layers[li].sort((a, b) => score.get(a)! - score.get(b)!);
        layers[li].forEach((i, k) => at.set(i, k));
      }
    }
    const local = new Map<string, { x: number; y: number }>();
    const widths = layers.map((l) => l.length * NODE_W + (l.length - 1) * GAP_X), W = Math.max(...widths);
    let y = 0;
    layers.forEach((l, li) => {
      let x = (W - widths[li]) / 2;
      for (const i of l) { local.set(i, { x, y }); x += NODE_W + GAP_X; }
      y += Math.max(...l.map((i) => H.get(i)!)) + GAP_Y;
    });
    boxes.push({ ids: g, w: W, h: y - GAP_Y, local });
  }
  // Big groups first, packed in rows.
  boxes.sort((a, b) => b.ids.length - a.ids.length || b.h - a.h);
  const rowW = Math.max(2600, ...boxes.map((b) => b.w));
  let x = 0, y = 0, rowH = 0;
  for (const b of boxes) {
    if (x > 0 && x + b.w > rowW) { x = 0; y += rowH + GROUP_GAP; rowH = 0; }
    for (const [i, p] of b.local) pos.set(i, { x: Math.round(x + p.x), y: Math.round(y + p.y) });
    x += b.w + GROUP_GAP; rowH = Math.max(rowH, b.h);
  }
  return pos;
}
