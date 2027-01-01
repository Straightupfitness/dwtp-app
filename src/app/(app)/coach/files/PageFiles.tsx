"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PAGE_BUCKET, PAGE_DIR, PAGE_TYPES, pageFileName } from "@/lib/page-files";
import { importFromLinks, refreshPageFiles, removePageFile } from "./actions";

type File_ = { name: string; bytes: number; url: string };
type Row = { name: string; status: "uploading" | "done" | "error"; note?: string };
const small = "rounded-lg border border-border px-2.5 py-1.5 text-[13px]";
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Drag pictures (or a video) in; each gets a link on his own domain to paste into a page. */
export default function PageFiles({ files, error }: { files: File_[]; error: string | null }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const [links, setLinks] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1500); } catch { /* no clipboard */ }
  };

  async function upload(list: File[]) {
    const picked = list.map((f) => ({ f, name: pageFileName(f.name) }));
    setRows((cur) => [...picked.map((p) => ({ name: p.name ?? p.f.name, status: p.name ? "uploading" as const : "error" as const, note: p.name ? undefined : "Not a picture or video" })), ...cur]);
    try { await fetch("/api/auth/keepalive", { cache: "no-store" }); } catch { /* offline */ }
    const sb = createClient();
    const queue = picked.filter((p) => p.name);
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let q = queue.shift(); q; q = queue.shift()) {
        const name = q.name!;
        const { error: e } = await sb.storage.from(PAGE_BUCKET).upload(`${PAGE_DIR}/${name}`, q.f, { upsert: true, contentType: PAGE_TYPES[name.split(".").pop()!], cacheControl: "86400" });
        const note = !e ? undefined : /mime/i.test(e.message) ? "PNG/WebP need SQL 89 run in Supabase first" : /exceed|too large|413/i.test(e.message) ? "Over 100 MB" : e.message;
        setRows((cur) => cur.map((r) => (r.name === name && r.status === "uploading" ? { name, status: e ? "error" : "done", note } : r)));
      }
    }));
    await refreshPageFiles();
    router.refresh();
  }

  function importLinks() {
    start(async () => {
      const r = await importFromLinks(links);
      if ("error" in r && r.error) { setRows((cur) => [{ name: "Links", status: "error", note: r.error }, ...cur]); return; }
      const res = "results" in r ? r.results ?? [] : [];
      setRows((cur) => [...res.map((x) => ({ name: x.name ?? x.line, status: x.error ? "error" as const : "done" as const, note: x.error })), ...cur]);
      if (res.every((x) => !x.error)) setLinks("");
      router.refresh();
    });
  }

  function remove(name: string) {
    if (!confirm(`Delete ${name}? Any page that shows it will lose the picture.`)) return;
    start(async () => { await removePageFile(name); router.refresh(); });
  }

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-dim">Pictures and videos for your sales pages. Each one gets a link on your own site to paste into a page. Dropping in a file with the same name replaces it.</p>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}
        className={`grid place-items-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center ${over ? "border-accent bg-[#1f1708]" : "border-[#333] bg-card"}`}>
        <p className="text-[15px]"><b>Drag your pictures here</b> <span className="text-dim">(jpg, png, webp, gif, or an mp4 video up to 100 MB)</span></p>
        <button type="button" onClick={() => input.current?.click()} className="min-h-11 rounded-xl bg-accent px-5 text-sm font-semibold text-black">Or choose files</button>
        <input ref={input} type="file" accept="image/*,video/mp4,video/quicktime" multiple hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>

      <details className="rounded-2xl border border-border bg-card p-3">
        <summary className="cursor-pointer text-sm font-semibold">Copy pictures from links (Go High Level)</summary>
        <p className="mt-2 text-[13px] text-dim">One per line: <b>name | link</b>. The app downloads each one and keeps its own copy.</p>
        <textarea value={links} onChange={(e) => setLinks(e.target.value)} rows={5} placeholder="Patricia before after | https://assets.cdn.filesafe.space/…/photo.jpg"
          className="mt-2 w-full rounded-xl border border-border bg-[#141414] p-3 text-[13px] text-white outline-none focus:border-accent" />
        <button type="button" onClick={importLinks} disabled={busy || !links.trim()} className="mt-2 min-h-11 rounded-xl bg-accent px-5 text-sm font-semibold text-black disabled:opacity-50">{busy ? "Copying…" : "Copy them into the app"}</button>
      </details>

      {rows.length > 0 && (
        <ul className="space-y-1 rounded-2xl border border-border bg-card p-3 text-[13px]">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`} className="flex gap-2">
              <span>{r.status === "done" ? "✅" : r.status === "error" ? "⚠️" : "⏳"}</span>
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              {r.note && <span className="text-[#e0a96d]">{r.note}</span>}
            </li>
          ))}
        </ul>
      )}

      {error && <p className="text-sm text-[#e0a96d]">Couldn&apos;t list your pictures: {error}</p>}
      {files.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm"><b>{files.length}</b> files</p>
            <button type="button" className={small} onClick={() => copy(files.map((f) => `${f.name}: ${f.url}`).join("\n"), "all")}>{copied === "all" ? "Copied ✓" : "Copy all links"}</button>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {files.map((f) => (
              <li key={f.name} className="flex items-center gap-3 rounded-xl border border-border bg-card p-2">
                {/\.(mp4|mov)$/.test(f.name)
                  ? <span className="grid h-14 w-20 shrink-0 place-items-center rounded-lg bg-black text-xl">🎬</span>
                  // eslint-disable-next-line @next/next/no-img-element -- a page picture from storage, shown small
                  : <img src={f.url} alt="" loading="lazy" className="h-14 w-20 shrink-0 rounded-lg bg-black object-contain" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{f.name}</p>
                  <p className="text-[12px] text-dim">{f.bytes ? size(f.bytes) : ""}</p>
                </div>
                <button type="button" className={small} onClick={() => copy(f.url, f.name)}>{copied === f.name ? "Copied ✓" : "Copy link"}</button>
                <button type="button" className={`${small} text-dim`} onClick={() => remove(f.name)} disabled={busy} aria-label={`Delete ${f.name}`}>✕</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
