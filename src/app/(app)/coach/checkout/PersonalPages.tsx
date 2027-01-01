"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { CheckoutLink, CheckoutPage } from "@/lib/pay";
import { priceLine } from "@/lib/price";
import { deletePersonalPage, savePersonalPage, setPageVideo } from "./actions";

const input = "min-h-11 w-full rounded-xl border border-border bg-[#141414] px-3 text-[15px] text-white outline-none focus:border-accent";
const small = "rounded-lg border border-border px-2.5 py-1.5 text-[13px]";
type Draft = { id: string | null; first_name: string; full_name: string; link_ids: string[]; script: string };

/** Portrait or landscape, read in the browser before uploading. */
function shape(file: File): Promise<boolean | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (r: boolean | null) => { URL.revokeObjectURL(url); resolve(r); };
    v.preload = "metadata"; v.muted = true;
    v.onloadedmetadata = () => done(v.videoWidth && v.videoHeight ? v.videoHeight >= v.videoWidth : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

/**
 * December 31 (Michael): Admin → Offers → Personal pages. One page per person at /hi/<name-code>: "Hi John!", his short
 * video for her, then her options. Upload the video from his phone right here.
 */
export default function PersonalPages({ pages, links, base }: { pages: CheckoutPage[]; links: CheckoutLink[]; base: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [up, setUp] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  const router = useRouter();
  const byId = new Map(links.map((l) => [l.id, l]));
  const live = links.filter((l) => l.active);
  const copy = async (slug: string) => { try { await navigator.clipboard.writeText(base + slug); setCopied(slug); setTimeout(() => setCopied(null), 1500); } catch { /* no clipboard */ } };

  async function upload(p: CheckoutPage, file: File) {
    setUp((u) => ({ ...u, [p.id]: "Uploading…" }));
    const portrait = await shape(file);
    const ext = (file.name.match(/\.(mov|m4v)$/i)?.[1] ?? "mp4").toLowerCase();
    const path = `personal/${p.slug}-${Date.now().toString(36)}.${ext}`;
    const type = file.type || (ext === "mov" ? "video/quicktime" : "video/mp4");
    const { error } = await createClient().storage.from("program-videos").upload(path, file, { contentType: type, cacheControl: "31536000" });
    if (error) { setUp((u) => ({ ...u, [p.id]: /exceed|too large|413/i.test(error.message) ? "Too big. Keep it under a minute, or send it to Claude to shrink." : error.message })); return; }
    const r = await setPageVideo(p.id, path, portrait);
    setUp((u) => ({ ...u, [p.id]: r?.error ?? "✓ Video saved" }));
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-[family-name:var(--font-display)] text-[20px] uppercase leading-tight">Personal pages</h3>
          <p className="text-[12px] text-dim">&quot;Hi John!&quot;, your video for them, then their options. One link per person.</p>
        </div>
        <button type="button" className={small} onClick={() => setDraft({ id: null, first_name: "", full_name: "", link_ids: ["", ""], script: "" })}>+ Page</button>
      </div>

      {draft && <PageForm key={draft.id ?? "new"} value={draft} links={live} onClose={() => setDraft(null)} />}

      {!pages.length && !draft && <p className="text-[14px] text-dim">No personal pages yet.</p>}
      {pages.map((p) => {
        const offers = p.link_ids.map((id) => byId.get(id)).filter((l): l is CheckoutLink => !!l);
        return (
          <div key={p.id} className="rounded-2xl border border-border p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Hi {p.first_name}!{p.full_name && <span className="font-normal text-dim"> · {p.full_name}</span>}</p>
                <p className="text-[13px] text-dim">{offers.map((l) => `${priceLine(l)}${l.active ? "" : " (turned off)"}`).join(" or ") || "No offers"}</p>
                <p className="text-[13px]"><span className={p.video_path ? "text-[#4ade80]" : "text-[#fbbf24]"}>{p.video_path ? "✓ Video uploaded" : "No video yet"}</span><span className="text-dim"> · {p.script ? "Script ready" : "No script"}</span></p>
                <a href={`/hi/${p.slug}`} target="_blank" className="block truncate text-[13px] text-accent underline">{base}{p.slug}</a>
              </div>
              <button type="button" onClick={() => copy(p.slug)} className={`shrink-0 ${small}`}>{copied === p.slug ? "Copied" : "Copy link"}</button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <a href={`/coach/videos/record?set=pp&code=${p.slug}`} className="font-semibold text-accent underline">🎬 Record with teleprompter</a>
              <VideoButton label={p.video_path ? "Replace video" : "Upload video"} onFile={(f) => upload(p, f)} />
              <button type="button" className="text-dim underline" onClick={() => setDraft({ id: p.id, first_name: p.first_name, full_name: p.full_name ?? "", link_ids: [...p.link_ids, "", ""].slice(0, Math.max(2, p.link_ids.length)), script: p.script ?? "" })}>Edit</button>
              <button type="button" disabled={busy} className="text-dim underline" onClick={() => { if (confirm(`Delete the page for ${p.first_name}? The link stops working.`)) start(async () => { await deletePersonalPage(p.id); }); }}>Delete</button>
              {up[p.id] && <span className={up[p.id].startsWith("✓") ? "text-[#4ade80]" : up[p.id].endsWith("…") ? "text-dim" : "text-[#ff6b6b]"}>{up[p.id]}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function VideoButton({ label, onFile }: { label: string; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="font-semibold text-accent underline" onClick={() => ref.current?.click()}>{label}</button>
      <input ref={ref} type="file" accept="video/*,.mp4,.mov,.m4v" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </>
  );
}

function PageForm({ value, links, onClose }: { value: Draft; links: CheckoutLink[]; onClose: () => void }) {
  const [v, setV] = useState(value);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const setOffer = (i: number, id: string) => setV({ ...v, link_ids: v.link_ids.map((x, j) => (j === i ? id : x)) });
  return (
    <div className="space-y-3 rounded-2xl border border-accent p-3">
      <p className="font-semibold">{v.id ? "Edit personal page" : "New personal page"}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[13px] text-dim">First name (the title)<input className={input} value={v.first_name} onChange={(e) => setV({ ...v, first_name: e.target.value })} placeholder="John" /></label>
        <label className="block text-[13px] text-dim">Full name (only you see it)<input className={input} value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} placeholder="John Busch" /></label>
      </div>
      {v.link_ids.map((id, i) => (
        <label key={i} className="block text-[13px] text-dim">Option {i + 1}
          <select className={input} value={id} onChange={(e) => setOffer(i, e.target.value)}>
            <option value="">{i === 0 ? "Pick an offer" : "None"}</option>
            {links.map((l) => <option key={l.id} value={l.id}>{l.name} · {priceLine(l)}</option>)}
          </select>
        </label>
      ))}
      <label className="block text-[13px] text-dim">Script for your video (shows in the teleprompter)
        <textarea rows={8} className={`${input} py-2 leading-relaxed`} value={v.script} onChange={(e) => setV({ ...v, script: e.target.value })} placeholder={`Hi ${v.first_name || "John"}! …`} />
      </label>
      {err && <p className="text-[14px] text-[#ff6b6b]">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-accent font-semibold text-black disabled:opacity-60"
          onClick={() => start(async () => { const r = await savePersonalPage(v.id, v); if (r.error) setErr(r.error); else onClose(); })}>{busy ? "Saving…" : v.id ? "Save" : "Make the page"}</button>
        <button type="button" className="min-h-11 rounded-xl border border-border px-4" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
