"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { audienceCount, deleteBroadcast, duplicateBroadcast, saveBroadcast, saveEmailSettings, scheduleBroadcast, type Draft } from "./actions";

export type Broadcast = { id: string; subject: string; preheader: string | null; body: string; include_tags: string[]; exclude_tags: string[];
  status: "draft" | "scheduled" | "sending" | "sent" | "failed"; send_at: string | null; sent_at: string | null; recipients: number; error: string | null; created_at: string };
export type Stats = Record<string, { sent: number; delivered: number; failed: number; opened: number; clicked: number }>;
type Settings = { from_name: string; from: string; reply_to: string; postal: string; track_clicks: boolean };
type Contacts = { total: number; subscribed: number; unsubscribed: number; tags: [string, number][] };

const input = "min-h-11 w-full rounded-xl border border-border bg-[#141414] px-3 text-[15px] text-white outline-none focus:border-accent";
const small = "rounded-lg border border-border px-2.5 py-1.5 text-[13px]";
const n = (x: number) => x.toLocaleString("en-US");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
const STATUS: Record<Broadcast["status"], string> = { draft: "Draft", scheduled: "Scheduled", sending: "Sending…", sent: "Sent", failed: "Didn't finish" };

/**
 * December 14 (Michael): Admin → Email. His contacts (from GoHighLevel), his emails (write, pick who gets it, test,
 * schedule or send) and how each one did. Sends through his Mailgun on mail.straightupfitness.com.
 */
export default function EmailAdmin({ contacts, broadcasts, stats, settings, me, ready }: {
  contacts: Contacts; broadcasts: Broadcast[]; stats: Stats; settings: Settings; me: string;
  ready: { mailgun: boolean; webhook: boolean; ghl: boolean };
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<Broadcast | "new" | null>(null);
  const [showSettings, setShowSettings] = useState(!settings.postal);
  const [imp, setImp] = useState<{ busy: boolean; read: number; total: number | null; msg: string | null }>({ busy: false, read: 0, total: null, msg: null });
  const [busy, start] = useTransition();

  async function importAll() {
    setImp({ busy: true, read: 0, total: null, msg: null });
    let after: unknown[] | null = null, read = 0, total: number | null = null;
    try {
      for (let i = 0; i < 40; i++) {
        const r: Response = await fetch("/api/coach/ghl-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ after }) });
        const j = (await r.json()) as { read: number; total: number | null; next: unknown[] | null; error?: string };
        if (!r.ok) throw new Error(j.error ?? "Import failed");
        read += j.read; total = j.total ?? total; after = j.next;
        setImp({ busy: true, read, total, msg: null });
        if (!after) break;
      }
      setImp({ busy: false, read, total, msg: `Done: ${n(read)} contacts read from GoHighLevel.` });
      router.refresh();
    } catch (e) {
      setImp({ busy: false, read, total, msg: `Stopped: ${(e as Error).message}. Tap again to carry on (nothing is doubled).` });
    }
  }

  return (
    <div className="space-y-6">
      {(!ready.mailgun || !ready.webhook) && (
        <p className="rounded-xl border border-border px-3 py-2 text-[13px] leading-relaxed text-dim">
          <b className="text-text">Setup:</b> Mailgun {ready.mailgun ? "connected" : "not connected yet (add MAILGUN_API_KEY in Vercel)"} · Opens and clicks {ready.webhook ? "on" : "not set up yet"}
        </p>
      )}

      {/* Contacts */}
      <div className="space-y-3 rounded-2xl border border-border p-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <h3 className="font-[family-name:var(--font-display)] text-[20px] uppercase">Contacts</h3>
            <p className="text-[14px] text-dim">{n(contacts.subscribed)} you can email · {n(contacts.unsubscribed)} unsubscribed · {n(contacts.total)} in all</p>
          </div>
          <Link href="/coach/contacts" className="min-h-10 rounded-xl bg-accent px-4 py-2 text-[14px] font-semibold text-black">See everyone</Link>
          {ready.ghl && <button type="button" disabled={imp.busy} onClick={importAll} className={`${small} disabled:opacity-60`}>{imp.busy ? `Importing… ${n(imp.read)}${imp.total ? ` of ${n(imp.total)}` : ""}` : contacts.total ? "Update from GoHighLevel" : "Import from GoHighLevel"}</button>}
        </div>
        {imp.msg && <p className="text-[13px] text-[#cfcfcf]">{imp.msg}</p>}
        {!!contacts.tags.length && (
          <details>
            <summary className="cursor-pointer text-[13px] text-dim">Tags ({contacts.tags.length})</summary>
            <p className="mt-2 flex flex-wrap gap-1.5">{contacts.tags.slice(0, 80).map(([t, c]) => <span key={t} className="rounded-full border border-border px-2 py-0.5 text-[12px]">{t} · {n(c)}</span>)}</p>
          </details>
        )}
      </div>

      {/* Emails */}
      <div className="space-y-2">
        <div className="flex items-end gap-2">
          <h3 className="flex-1 font-[family-name:var(--font-display)] text-[20px] uppercase">Emails</h3>
          <button type="button" onClick={() => setShowSettings((v) => !v)} className={small}>Sender settings</button>
          <button type="button" onClick={() => setEdit("new")} className="min-h-10 rounded-xl bg-accent px-4 text-[14px] font-semibold text-black">+ New email</button>
        </div>
        {showSettings && <SettingsForm value={settings} onDone={() => setShowSettings(false)} />}
        {edit && <Editor key={edit === "new" ? "new" : edit.id} value={edit === "new" ? null : edit} tags={contacts.tags} me={me} ready={ready.mailgun} onClose={() => { setEdit(null); router.refresh(); }} />}
        {!broadcasts.length && <p className="text-[14px] text-dim">No emails yet.</p>}
        {broadcasts.map((b) => {
          const s = stats[b.id];
          return (
            <div key={b.id} className="rounded-2xl border border-border p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{b.subject || "(no subject)"}</p>
                  <p className="text-[13px] text-dim">
                    {STATUS[b.status]}{b.status === "scheduled" && b.send_at ? ` for ${when(b.send_at)}` : ""}{b.sent_at ? ` ${when(b.sent_at)}` : ""}
                    {b.include_tags.length ? ` · to ${b.include_tags.join(", ")}` : " · to everyone"}{b.exclude_tags.length ? ` · not ${b.exclude_tags.join(", ")}` : ""}
                  </p>
                  {b.error && <p className="text-[13px] text-[#ff6b6b]">{b.error}</p>}
                </div>
              </div>
              {s && (
                <div className="mt-2 grid grid-cols-4 gap-2 text-center text-[12px]">
                  <div className="rounded-lg bg-[#141414] py-1.5"><b className="block text-[15px] text-white">{n(s.sent)}</b>sent</div>
                  <div className="rounded-lg bg-[#141414] py-1.5"><b className="block text-[15px] text-white">{pct(s.delivered, s.sent)}</b>delivered</div>
                  <div className="rounded-lg bg-[#141414] py-1.5"><b className="block text-[15px] text-white">{pct(s.opened, s.delivered || s.sent)}</b>opened</div>
                  <div className="rounded-lg bg-[#141414] py-1.5"><b className="block text-[15px] text-white">{pct(s.clicked, s.delivered || s.sent)}</b>clicked</div>
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                {s && <Link href={`/coach/email/${b.id}`} className="text-accent underline">See who opened</Link>}
                {["draft", "scheduled", "failed"].includes(b.status) && <button type="button" className="text-accent underline" onClick={() => setEdit(b)}>{b.status === "failed" ? "Open (finish sending)" : "Edit"}</button>}
                <button type="button" disabled={busy} className="text-dim underline" onClick={() => start(async () => { await duplicateBroadcast(b.id); router.refresh(); })}>Duplicate</button>
                {["draft", "scheduled"].includes(b.status) && <button type="button" disabled={busy} className="text-dim underline" onClick={() => { if (confirm(`Delete "${b.subject || "this email"}"?`)) start(async () => { await deleteBroadcast(b.id); router.refresh(); }); }}>Delete</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SettingsForm({ value, onDone }: { value: Settings; onDone: () => void }) {
  const [v, setV] = useState(value);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2 rounded-2xl border border-accent p-3">
      <p className="font-semibold">Who your emails come from</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-[13px] text-dim">From name<input className={input} value={v.from_name} onChange={(e) => setV({ ...v, from_name: e.target.value })} placeholder="Michael Duivis" /></label>
        <label className="block text-[13px] text-dim">From address<input className={input} value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} placeholder="michael@straightupfitness.com" /></label>
        <label className="block text-[13px] text-dim">Replies go to (optional)<input className={input} value={v.reply_to} onChange={(e) => setV({ ...v, reply_to: e.target.value })} placeholder="Same as From" /></label>
        <label className="block text-[13px] text-dim">Mailing address (required by law)<input className={input} value={v.postal} onChange={(e) => setV({ ...v, postal: e.target.value })} placeholder="P.O. Box 123, Hot Springs, AR 71901" /></label>
      </div>
      <label className="flex items-start gap-2 text-[13px] text-dim">
        <input type="checkbox" checked={v.track_clicks} onChange={(e) => setV({ ...v, track_clicks: e.target.checked })} className="mt-0.5 size-4 accent-[#f5a623]" />
        <span>Track clicks. Turn this on only after <b className="text-text">HTTPS tracking</b> is on in Mailgun (Domain settings → Tracking), or tapping a link shows a security warning.</span>
      </label>
      {err && <p className="text-[13px] text-[#ff6b6b]">{err}</p>}
      <button type="button" disabled={busy} className="min-h-11 w-full rounded-xl bg-accent font-semibold text-black disabled:opacity-60"
        onClick={() => start(async () => { const r = await saveEmailSettings(v); if (r.error) setErr(r.error); else onDone(); })}>{busy ? "Saving…" : "Save"}</button>
    </div>
  );
}

/** Write an email, pick who it goes to, test it, then schedule or send. */
function Editor({ value, tags, me, ready, onClose }: { value: Broadcast | null; tags: [string, number][]; me: string; ready: boolean; onClose: () => void }) {
  const [d, setD] = useState<Draft>({ id: value?.id, subject: value?.subject ?? "", preheader: value?.preheader ?? "", body: value?.body ?? "Hi {first},\n\n", include_tags: value?.include_tags ?? [], exclude_tags: value?.exclude_tags ?? [] });
  // December 16 (Michael): Bold and Italic buttons. Highlight words and tap; tap again to undo. Uses ** and * under the hood.
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const style = (kind: "b" | "i") => {
    const el = bodyRef.current;
    if (!el) return;
    const text = el.value;
    let a = el.selectionStart, z = el.selectionEnd;
    while (z > a && /\s/.test(text[z - 1])) z--; // a double-tap often grabs the space after the word
    while (a < z && /\s/.test(text[a])) a++;
    let before = 0, after = 0;
    while (before < 3 && text[a - 1 - before] === "*") before++;
    while (after < 3 && text[z + after] === "*") after++;
    const n = Math.min(before, after);
    const bold = n >= 2, italic = n === 1 || n === 3;
    const nb = kind === "b" ? !bold : bold, ni = kind === "i" ? !italic : italic;
    const marks = "*".repeat((nb ? 2 : 0) + (ni ? 1 : 0));
    const next = text.slice(0, a - n) + marks + text.slice(a, z) + marks + text.slice(z + n);
    setD({ ...d, body: next });
    const start = a - n + marks.length, end = start + (z - a);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start, end); });
  };
  const [count, setCount] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; err?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState(me);
  const [at, setAt] = useState("");
  const [tagQ, setTagQ] = useState("");
  const inc = d.include_tags.join("|"), exc = d.exclude_tags.join("|");
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { audienceCount(d.include_tags, d.exclude_tags).then((c) => { if (live) setCount(c); }).catch(() => {}); }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [inc, exc]); // eslint-disable-line react-hooks/exhaustive-deps -- the joined tags stand for the arrays
  const matches = useMemo(() => (tagQ.trim() ? tags.filter(([t]) => t.toLowerCase().includes(tagQ.trim().toLowerCase())).slice(0, 12) : []), [tagQ, tags]);

  async function save(): Promise<string | null> {
    const r = await saveBroadcast(d);
    if ("error" in r && r.error) { setMsg({ err: r.error }); return null; }
    const id = (r as { id: string }).id;
    setD((x) => ({ ...x, id }));
    return id;
  }
  const run = async (f: () => Promise<void>) => { setBusy(true); setMsg(null); try { await f(); } catch (e) { setMsg({ err: (e as Error).message }); } finally { setBusy(false); } };
  const post = async (body: unknown) => {
    const r = await fetch("/api/coach/email-send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: r.status === 504 ? "That took too long. It will keep sending in the background; check Emails in a few minutes before sending again." : `Something went wrong (${r.status}). Check Emails before sending again.` }));
    if (!r.ok) throw new Error(j.error ?? "Sending failed");
    return j as { sent?: number; more?: boolean; note?: string };
  };
  // December 16: big lists go out in parts. Keep going until it's done (it also continues on its own if the page closes).
  const sendAll = async (id: string) => {
    let total = 0;
    for (let i = 0; i < 60; i++) {
      const r = await post({ id });
      total += r.sent ?? 0;
      if (!r.more) return total;
      setMsg({ ok: `Sending… ${n(total)} so far. You can leave this page; it keeps going.` });
      if (r.note === "busy") await new Promise((res) => setTimeout(res, 5000));
    }
    return total;
  };
  const ok = d.subject.trim() && d.body.trim().length > 10;

  return (
    <div className="space-y-3 rounded-2xl border border-accent p-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 font-semibold">{value ? "Edit email" : "New email"}</p>
        <button type="button" onClick={onClose} className="text-[13px] text-dim underline">Close</button>
      </div>
      <label className="block text-[13px] text-dim">Subject<input className={input} value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} placeholder="Why you wake up at 3am" /></label>
      <label className="block text-[13px] text-dim">Preview text (the grey line after the subject in her inbox)<input className={input} value={d.preheader} onChange={(e) => setD({ ...d, preheader: e.target.value })} placeholder="It's not your discipline…" /></label>
      <div className="block text-[13px] text-dim">
        <div className="mb-1 flex items-center gap-2">
          <span className="flex-1">Email</span>
          <span className="text-[12px]">Highlight words, then tap</span>
          <button type="button" aria-label="Bold" title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => style("b")} className="min-h-9 min-w-9 rounded-lg border border-border px-2 text-[15px] font-bold text-white">B</button>
          <button type="button" aria-label="Italic" title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => style("i")} className="min-h-9 min-w-9 rounded-lg border border-border px-2 font-serif text-[15px] italic text-white">I</button>
        </div>
        <textarea ref={bodyRef} aria-label="Email" value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} rows={14} className={`${input} py-2 leading-relaxed`} />
      </div>
      <p className="text-[12px] leading-relaxed text-dim">{"{first}"} = her first name · blank line = new paragraph (extra blank lines add more space) · **bold** · *italic* · [words](https://link) · a line starting &quot;- &quot; = bullet · a line [button: Book your call](https://link) = a gold button. The unsubscribe link and your address are added at the bottom.</p>

      <div className="space-y-2 rounded-xl border border-border p-2.5">
        <p className="text-[14px]">Who gets it: <b className="text-white">{count == null ? "…" : n(count)}</b> {d.include_tags.length ? "contacts with any of these tags" : "contacts (everyone you can email)"}</p>
        <input className={input} value={tagQ} onChange={(e) => setTagQ(e.target.value)} placeholder="Find a tag…" aria-label="Find a tag" />
        {!!matches.length && (
          <div className="flex flex-wrap gap-1.5">
            {matches.map(([t, c]) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[12px]">
                {t} · {n(c)}
                <button type="button" className="text-accent" onClick={() => { setD({ ...d, include_tags: [...new Set([...d.include_tags, t])], exclude_tags: d.exclude_tags.filter((x) => x !== t) }); setTagQ(""); }}>+ send to</button>
                <button type="button" className="text-[#ff9b9b]" onClick={() => { setD({ ...d, exclude_tags: [...new Set([...d.exclude_tags, t])], include_tags: d.include_tags.filter((x) => x !== t) }); setTagQ(""); }}>− leave out</button>
              </span>
            ))}
          </div>
        )}
        {(d.include_tags.length > 0 || d.exclude_tags.length > 0) && (
          <div className="flex flex-wrap gap-1.5 text-[12px]">
            {d.include_tags.map((t) => <button key={`i${t}`} type="button" onClick={() => setD({ ...d, include_tags: d.include_tags.filter((x) => x !== t) })} className="rounded-full bg-[#14532d] px-2 py-0.5">✓ {t} ✕</button>)}
            {d.exclude_tags.map((t) => <button key={`e${t}`} type="button" onClick={() => setD({ ...d, exclude_tags: d.exclude_tags.filter((x) => x !== t) })} className="rounded-full bg-[#5c1a1a] px-2 py-0.5">✕ not {t}</button>)}
          </div>
        )}
      </div>

      {msg?.err && <p className="text-[14px] text-[#ff6b6b]">{msg.err}</p>}
      {msg?.ok && <p className="text-[14px] text-[#4ade80]">{msg.ok}</p>}

      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={busy || !d.subject.trim()} onClick={() => run(async () => { if (await save()) setMsg({ ok: "Saved." }); })} className="min-h-11 rounded-xl border border-border font-semibold disabled:opacity-50">Save draft</button>
        <div className="flex gap-2">
          <input className={input} value={testTo} onChange={(e) => setTestTo(e.target.value)} aria-label="Send a test to" />
          <button type="button" disabled={busy || !ok || !ready} onClick={() => run(async () => { const id = await save(); if (!id) return; await post({ id, test: testTo }); setMsg({ ok: `Test sent to ${testTo}.` }); })} className="min-h-11 shrink-0 rounded-xl border border-border px-3 font-semibold disabled:opacity-50">Send test</button>
        </div>
        <div className="flex gap-2">
          <input type="datetime-local" className={`${input} [color-scheme:dark]`} value={at} onChange={(e) => setAt(e.target.value)} aria-label="Send at" />
          <button type="button" disabled={busy || !ok || !at || !ready} onClick={() => run(async () => {
            const id = await save(); if (!id) return;
            const r = await scheduleBroadcast(id, new Date(at).toISOString());
            if (r.error) setMsg({ err: r.error }); else { setMsg({ ok: "Scheduled." }); onClose(); }
          })} className="min-h-11 shrink-0 rounded-xl border border-accent px-3 font-semibold text-accent disabled:opacity-50">Schedule</button>
        </div>
        <button type="button" disabled={busy || !ok || !ready || !count} onClick={() => {
          if (!confirm(`Send "${d.subject}" to ${n(count ?? 0)} people now?`)) return;
          run(async () => { const id = await save(); if (!id) return; const sent = await sendAll(id); setMsg({ ok: `Sent to ${n(sent)} people.` }); onClose(); });
        }} className="min-h-11 rounded-xl bg-accent font-semibold text-black disabled:opacity-50">{busy ? "Working…" : `Send now${count ? ` to ${n(count)}` : ""}`}</button>
      </div>
      {!ready && <p className="text-[12px] text-dim">Testing and sending turn on once MAILGUN_API_KEY is in Vercel.</p>}
    </div>
  );
}
