/**
 * December 22 (Michael): where the caret sits inside a textarea, on screen. The Plan of attack and the matrix use
 * textareas, so ↑ / ↓ can tell the first and last line of a wrapped bullet, keep the same column on the next one,
 * and a click on a highlighted bullet can put the cursor where he clicked.
 */
let mirror: HTMLDivElement | null = null;
const COPY = ["boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform", "wordSpacing", "textIndent", "tabSize"] as const;

function setup(ta: HTMLTextAreaElement) {
  if (!mirror) { mirror = document.createElement("div"); mirror.setAttribute("aria-hidden", "true"); document.body.appendChild(mirror); }
  const cs = getComputedStyle(ta), m = mirror.style;
  for (const k of COPY) (m as unknown as Record<string, string>)[k] = cs[k];
  m.position = "absolute"; m.visibility = "hidden"; m.top = "0"; m.left = "-9999px"; m.whiteSpace = "pre-wrap"; m.overflowWrap = "break-word"; m.height = "auto";
  return mirror;
}

/** Caret position at `pos`, in screen pixels. */
export function caretPoint(ta: HTMLTextAreaElement, pos: number) {
  const m = setup(ta), v = ta.value;
  m.textContent = v.slice(0, pos);
  const s = document.createElement("span"); s.textContent = v.slice(pos) || "."; m.appendChild(s);
  const r = ta.getBoundingClientRect();
  return { x: r.left + s.offsetLeft - ta.scrollLeft, y: r.top + s.offsetTop - ta.scrollTop };
}

/** Every caret position with its screen point (bullets are short, so measuring each one is quick). */
function points(ta: HTMLTextAreaElement) {
  const out: { pos: number; x: number; y: number }[] = [];
  for (let p = 0; p <= ta.value.length; p++) out.push({ pos: p, ...caretPoint(ta, p) });
  return out;
}
export const onFirstLine = (ta: HTMLTextAreaElement) => ta.selectionStart === ta.selectionEnd && Math.abs(caretPoint(ta, ta.selectionStart).y - caretPoint(ta, 0).y) < 2;
export const onLastLine = (ta: HTMLTextAreaElement) => ta.selectionStart === ta.selectionEnd && Math.abs(caretPoint(ta, ta.selectionEnd).y - caretPoint(ta, ta.value.length).y) < 2;

/** The caret position on the first or last line of `ta` closest to screen column x. */
export function posAtColumn(ta: HTMLTextAreaElement, x: number, line: "first" | "last") {
  const pts = points(ta);
  const y = line === "first" ? pts[0].y : pts[pts.length - 1].y;
  let best = line === "first" ? 0 : ta.value.length, d = Infinity;
  for (const p of pts) if (Math.abs(p.y - y) < 2 && Math.abs(p.x - x) < d) { d = Math.abs(p.x - x); best = p.pos; }
  return best;
}
/** The caret position closest to a click at (x, y). */
export function posAtPoint(ta: HTMLTextAreaElement, x: number, y: number) {
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
  let best = ta.value.length, d = Infinity;
  for (const p of points(ta)) { const dd = Math.abs(p.y + lh / 2 - y) * 100 + Math.abs(p.x - x); if (dd < d) { d = dd; best = p.pos; } }
  return best;
}
