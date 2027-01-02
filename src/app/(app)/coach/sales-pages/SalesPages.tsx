"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Row } from "./SalesPagesSection";
import { deleteVersion, resetCounts, saveVersion } from "./actions";

const input = "min-h-11 w-full rounded-xl border border-border bg-[#141414] px-3 text-[15px] text-white outline-none focus:border-accent";
const small = "rounded-lg border border-border px-2.5 py-1.5 text-[13px]";
type Draft = { id: string | null; slug: string; variant: string; label: string; title: string; html: string | null; weight: number; active: boolean };
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");
const since = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * Each page name is a link (/p/<name>). Two or more versions of the same name split the visitors by their share,
 * and each visitor keeps seeing the same version. Visits and button clicks are counted per version.
 */
/** January 1, 2027: dollars from cents ("$54", "$0.27"). */
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents && cents < 10000 && cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** The live version earning the most per visitor (once each has 30+ visits), to mark it. */
const best = (vs: Row[]) => {
  const live = vs.filter((v) => v.active && v.views >= 30);
  if (live.length < 2) return null;
  return live.reduce((a, b) => (b.revenue / b.views > a.revenue / a.views ? b : a)).id;
};

export default function SalesPages({ rows, base }: { rows: Row[]; base: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  const groups = [...new Set(rows.map((r) => r.slug))].map((slug) => ({ slug, versions: rows.filter((r) => r.slug === slug) }));

  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(null), 1500); } catch { /* no clipboard */ } };
  const readFile = (f: File | undefined) => { if (f) f.text().then((t) => setDraft((d) => (d ? { ...d, html: t } : d))); };
  const save = () => draft && start(async () => {
    const r = await saveVersion(draft);
    if (r?.error) { setMsg(r.error); return; }
    setDraft(null); setMsg(null); router.refresh();
  });
  const nextLetter = (slug: string) => {
    const used = new Set(rows.filter((r) => r.slug === slug).map((r) => r.variant));
    return "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").find((l) => !used.has(l)) ?? "Z";
  };

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-dim">Your sales pages, hosted in the app. Paste the HTML from Conversian (or open the .html file). Two versions of the same page split the visitors for a test.</p>

      {groups.map((g) => {
        const live = g.versions.filter((v) => v.active && v.bytes > 0);
        return (
          <div key={g.slug} className="space-y-2 rounded-2xl border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm"><b>{base}{g.slug}</b> {live.length > 1 && <span className="ml-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-black">Split test</span>}</p>
              <div className="flex gap-2">
                <button type="button" className={small} onClick={() => copy(base + g.slug)}>{copied === base + g.slug ? "Copied ✓" : "Copy link"}</button>
                <button type="button" className={small} onClick={() => setDraft({ id: null, slug: g.slug, variant: nextLetter(g.slug), label: "", title: g.versions[0]?.title ?? "", html: "", weight: 50, active: true })}>+ Version</button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-[13px]">
                <thead className="text-left text-dim"><tr><th className="py-1 pr-2">Version</th><th className="pr-2">Share</th><th className="pr-2">Visits</th><th className="pr-2">Clicks</th><th className="pr-2">Click rate</th><th className="pr-2">Sales</th><th className="pr-2">Revenue</th><th className="pr-2">Per visitor</th><th /></tr></thead>
                <tbody>
                  {g.versions.map((v) => (
                    <tr key={v.id} className={`border-t border-border ${v.active ? "" : "opacity-50"}`}>
                      <td className="py-2 pr-2"><b>{v.variant}</b> {v.label}{!v.bytes && <span className="text-[#e0a96d]"> (no HTML yet)</span>}</td>
                      <td className="pr-2">{v.active ? `${v.weight}%` : "off"}</td>
                      <td className="pr-2">{v.views}</td>
                      <td className="pr-2">{v.clicks}</td>
                      <td className="pr-2">{pct(v.clicks, v.views)}</td>
                      <td className="pr-2">{v.sales} <span className="text-dim">({pct(v.sales, v.views)})</span></td>
                      <td className="pr-2 whitespace-nowrap">{money(v.revenue)}</td>
                      <td className="pr-2 whitespace-nowrap"><b className={best(g.versions) === v.id ? "text-accent" : ""}>{v.views ? money(v.revenue / v.views) : "–"}</b></td>
                      <td className="whitespace-nowrap text-right">
                        <a className={small} href={`${base}${g.slug}?v=${v.variant}`} target="_blank" rel="noreferrer">Open</a>{" "}
                        <button type="button" className={small} onClick={() => setDraft({ id: v.id, slug: v.slug, variant: v.variant, label: v.label ?? "", title: v.title ?? "", html: null, weight: v.weight, active: v.active })}>Edit</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[12px] leading-relaxed text-dim">Counting since {since(g.versions[0]?.counted_since ?? "")}. Sales and revenue are paid orders that came from that version (add-ons included). <b className="text-text">Per visitor</b> is revenue ÷ visits: the fairest way to pick a winner. Give each version at least a few hundred visits before you decide.</p>
          </div>
        );
      })}

      {!draft && <button type="button" onClick={() => setDraft({ id: null, slug: "", variant: "A", label: "", title: "", html: "", weight: 50, active: true })} className="min-h-11 rounded-xl bg-accent px-5 text-sm font-semibold text-black">+ New sales page</button>}

      {draft && (
        <div className="space-y-3 rounded-2xl border border-accent bg-card p-4">
          <p className="font-semibold">{draft.id ? `Edit version ${draft.variant}` : "New page or version"}</p>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className="text-[13px] text-dim">Link name (after /p/)<input className={input} value={draft.slug} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="blinking-method" /></label>
            <label className="text-[13px] text-dim">Version<input className={input} value={draft.variant} disabled={!!draft.id} maxLength={1} onChange={(e) => setDraft({ ...draft, variant: e.target.value.toUpperCase() })} /></label>
            <label className="text-[13px] text-dim">Your label (only you see it)<input className={input} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="My page / Conversian" /></label>
            <label className="text-[13px] text-dim">Share of visitors (%)<input className={input} type="number" min={0} max={100} value={draft.weight} onChange={(e) => setDraft({ ...draft, weight: Number(e.target.value) })} /></label>
          </div>
          <label className="block text-[13px] text-dim">Browser tab title<input className={input} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="The Blinking Method" /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> Live (visitors can get this version)</label>
          {draft.id && draft.html === null ? (
            <button type="button" className={small} onClick={() => setDraft({ ...draft, html: "" })}>Replace the HTML</button>
          ) : (
            <div className="space-y-2">
              <label className="block text-[13px] text-dim">The page HTML <input type="file" accept=".html,.htm,.txt,text/html,text/plain" className="ml-2 text-[13px]" onChange={(e) => readFile(e.target.files?.[0])} /></label>
              <textarea value={draft.html ?? ""} onChange={(e) => setDraft({ ...draft, html: e.target.value })} rows={6} placeholder="Paste the HTML here, or open the .html file above"
                className="w-full rounded-xl border border-border bg-[#141414] p-3 font-mono text-[12px] text-white outline-none focus:border-accent" />
              {!!draft.html && <p className="text-[12px] text-dim">{Math.round(draft.html.length / 1024)} KB{/ORDER-PAGE-LINK/.test(draft.html) ? " · ⚠️ still has ORDER-PAGE-LINK in it (buttons won't work)" : ""}</p>}
            </div>
          )}
          {msg && <p className="text-sm text-[#e0a96d]">{msg}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={save} disabled={busy} className="min-h-11 rounded-xl bg-accent px-5 text-sm font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => { setDraft(null); setMsg(null); }} className="min-h-11 rounded-xl border border-border px-5 text-sm">Cancel</button>
            {draft.id && <>
              <button type="button" className={small} disabled={busy} onClick={() => confirm("Start counting visits, clicks and sales from zero for this version?") && start(async () => { await resetCounts(draft.id!); setDraft(null); router.refresh(); })}>Reset counts</button>
              <button type="button" className={`${small} text-dim`} disabled={busy} onClick={() => confirm(`Delete version ${draft.variant}? Its page and counts are gone for good.`) && start(async () => { await deleteVersion(draft.id!); setDraft(null); router.refresh(); })}>Delete version</button>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}
