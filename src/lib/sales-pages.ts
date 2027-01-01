import "server-only";
import { adminClient } from "@/lib/supabase/admin";

/** January 1, 2027: Michael's sales pages (Admin → Sales pages), served at /p/<slug>. */
export type SalesPage = {
  id: string; slug: string; variant: string; label: string | null; title: string | null; html: string;
  weight: number; active: boolean; views: number; clicks: number; counted_since: string; updated_at: string;
};

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
export const cookieName = (slug: string) => `sp_${slug.replace(/-/g, "_")}`;

export async function pageVersions(slug: string): Promise<SalesPage[]> {
  const { data, error } = await adminClient().from("sales_pages").select("*").eq("slug", slug).order("variant");
  if (error) return [];
  return (data ?? []) as SalesPage[];
}

/** Keep her on the version she saw before; otherwise pick one by weight. */
export function pickVersion(versions: SalesPage[], remembered: string | undefined, rand = Math.random()): SalesPage | null {
  const live = versions.filter((v) => v.active && v.html.trim());
  if (!live.length) return null;
  const kept = live.find((v) => v.variant === remembered && v.weight > 0);
  if (kept) return kept;
  const total = live.reduce((s, v) => s + Math.max(0, v.weight), 0);
  if (total <= 0) return live[0];
  let r = rand * total;
  for (const v of live) { r -= Math.max(0, v.weight); if (r < 0) return v; }
  return live[live.length - 1];
}

export async function countHit(id: string, kind: "view" | "click") {
  try { await adminClient().rpc("sales_page_hit", { p_id: id, p_kind: kind }); } catch { /* never break the page */ }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The full document: his HTML (a Conversian fragment or a whole page), plus a small script that counts button clicks
 * and tags the link to the order page with the version, so a sale can be traced back to the version she saw.
 */
export function pageDocument(p: SalesPage, opts: { count: boolean; hitUrl: string }) {
  const tracker = `<script>(function(){var v=${JSON.stringify(p.variant)},s=${JSON.stringify(p.slug)},count=${opts.count ? "true" : "false"},hit=${JSON.stringify(opts.hitUrl)};
document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href")||"";if(!h||h.charAt(0)==="#"||/^(mailto|tel):/i.test(h))return;
try{var u=new URL(h,location.href);u.searchParams.set("sp",s+"."+v);a.href=u.toString();}catch(_){}
if(count&&navigator.sendBeacon){navigator.sendBeacon(hit,new Blob([v],{type:"text/plain"}));}},true);})();</script>`;
  const html = p.html;
  if (/<html[\s>]/i.test(html)) return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${tracker}</body>`) : html + tracker;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(p.title || p.label || "Straight Up Fitness")}</title></head><body style="margin:0">${html}${tracker}</body></html>`;
}
