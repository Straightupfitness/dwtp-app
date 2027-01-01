import type { ReactNode } from "react";

/**
 * January 1, 2027 (Michael): the words on an order page, written in Admin → Offers with a little formatting.
 *   # Big headline        ## Section heading      ### Small heading
 *   - a list (ticks)      1. a numbered list      > a quote
 *   ![words](/f/01-the-blinking-method-logo.jpg)  a picture (from Admin → Page images)
 *   ---  a line           **bold**  *italic*  [words](https://link)
 *   [button: Start now](#order)  a big button (#order jumps to the order form)
 * A blank line starts a new block. Everything is shown as text (no HTML), so nothing typed here can break the page.
 */
export default function PageText({ text, light }: { text?: string | null; light?: boolean }) {
  if (!text?.trim()) return null;
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const c = light
    ? { h1: "text-[#1d1d1d]", h: "text-[#1d1d1d]", body: "text-[#2b2b2b]", quote: "border-[#FF9406] text-[#1d1d1d]", tick: "text-[#FF9406]", rule: "border-[#FF9406]", link: "text-[#d9480f]" }
    : { h1: "text-white", h: "text-white", body: "text-[#d8d8d8]", quote: "border-accent text-white", tick: "text-accent", rule: "border-border", link: "text-accent" };
  const head = light ? "font-[family-name:var(--font-order-head)] font-bold normal-case" : "font-[family-name:var(--font-display)] uppercase";
  return (
    <div className={`space-y-4 ${c.body}`}>
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        const img = b.match(/^!\[([^\]]*)\]\(((?:https:\/\/|\/)[^\s)]+)\)$/);
        // eslint-disable-next-line @next/next/no-img-element
        if (img) return <img key={i} src={img[2]} alt={img[1]} className="mx-auto block h-auto w-full rounded-2xl" loading={i < 2 ? "eager" : "lazy"} />;
        const btn = b.match(/^\[button:\s*([^\]]+)\]\(((?:https:\/\/|\/|#)[^\s)]+)\)$/i);
        if (btn) return <p key={i} className="text-center"><a href={btn[2]} className={`inline-grid min-h-[56px] w-full max-w-md place-items-center rounded-[15px] px-5 text-[18px] font-bold ${light ? "bg-[#FF9406] text-white shadow-[0_4px_0_#d97706]" : "bg-accent text-black"}`}>{btn[1]}</a></p>;
        if (/^-{3,}$/.test(b)) return <hr key={i} className={`mx-auto w-3/4 border-t-2 ${c.rule}`} />;
        if (b.startsWith("# ")) return <h1 key={i} className={`${head} text-center text-[30px] leading-tight sm:text-[42px] ${c.h1}`}>{inline(b.slice(2), c.link)}</h1>;
        if (b.startsWith("## ")) return <h2 key={i} className={`${head} pt-2 text-[24px] leading-tight sm:text-[32px] ${c.h}`}>{inline(b.slice(3), c.link)}</h2>;
        if (b.startsWith("### ")) return <h3 key={i} className={`${head} text-[19px] leading-snug sm:text-[22px] ${c.h}`}>{inline(b.slice(4), c.link)}</h3>;
        if (lines.every((l) => /^[-•]\s+/.test(l)))
          return <ul key={i} className="space-y-2.5">{lines.map((l, j) => <li key={j} className="flex gap-2.5"><span className={`shrink-0 font-bold ${c.tick}`}>✓</span><span>{inline(l.replace(/^[-•]\s+/, ""), c.link)}</span></li>)}</ul>;
        if (lines.every((l) => /^\d+\.\s+/.test(l)))
          return <ol key={i} className="space-y-2.5">{lines.map((l, j) => <li key={j} className="flex gap-2.5"><span className={`w-5 shrink-0 font-bold ${c.tick}`}>{l.match(/^\d+/)![0]}.</span><span>{inline(l.replace(/^\d+\.\s+/, ""), c.link)}</span></li>)}</ol>;
        if (lines.every((l) => l.startsWith(">")))
          return <blockquote key={i} className={`border-l-4 pl-4 text-[19px] italic leading-snug ${c.quote}`}>{lines.map((l, j) => <span key={j} className="block">{inline(l.replace(/^>\s?/, ""), c.link)}</span>)}</blockquote>;
        return <p key={i} className="leading-relaxed">{lines.map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l, c.link)}</span>)}</p>;
      })}
    </div>
  );
}

/** **bold**, *italic* and [words](link) inside a line. */
export function inline(s: string, linkClass = "text-accent"): ReactNode[] {
  s = s.replace(/(\d) (g|am|pm|PT|lb|minutes)\b/g, "$1\u00a0$2"); // "40 g" and "5:30 pm" stay on one line
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(((?:https:\/\/|\/|#|mailto:|sms:|tel:)[^\s)]+)\)/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    if (m[1]) out.push(<b key={k++} className="font-bold">{m[1]}</b>);
    else if (m[2]) out.push(<i key={k++}>{m[2]}</i>);
    else out.push(<a key={k++} href={m[4]} className={`underline ${linkClass}`}>{m[3]}</a>);
    last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
