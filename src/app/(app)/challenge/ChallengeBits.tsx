"use client";
import { useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage } from "@/lib/image";
import { celebrate, confettiShower } from "@/lib/celebrate";
import { saveSleepScore, sendDayReply } from "./actions";

/** This morning's sleep score: ten round buttons, saved the moment she taps one. */
export function SleepScore({ day, score: saved, preview }: { day: number; score: number | null; preview: boolean }) {
  const [score, setScore] = useState(saved);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const pick = (n: number, el: HTMLElement) => {
    if (preview) return;
    const first = score === null;
    setScore(n); setError("");
    start(async () => {
      const r = await saveSleepScore(day, n);
      if (r?.error) { setError(r.error); setScore(saved); } else if (first) celebrate("habit-done", el);
    });
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-10 gap-1">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" disabled={pending && score === n} onClick={(e) => pick(n, e.currentTarget)} aria-pressed={score === n}
            className={`grid aspect-square place-items-center rounded-full border text-[15px] font-semibold tabular-nums transition ${score === n ? "border-accent bg-accent text-black" : "border-border bg-[#101010] text-text"}`}>
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-dim"><span>Awful</span><span>Slept through</span></div>
      {error && <p className="text-[13px] text-[#ff8a80]">{error}</p>}
    </div>
  );
}

/** Her answer to the day's question, with an optional photo (Day 2 asks for her breakfast). It goes to Michael. */
export function DayReply({ day, userId, question, sent, sentPhoto, photo = false, preview }: {
  day: number; userId: string; question: string; sent: string | null; sentPhoto: string | null; photo?: boolean; preview: boolean;
}) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState<string | null>(sent ?? (sentPhoto ? "(photo)" : null));
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  async function send() {
    if (preview) return;
    setBusy(true); setError("");
    let path: string | null = null;
    if (file) {
      try {
        path = `chat/${userId}/${crypto.randomUUID()}.jpg`;
        const { error: e } = await createClient().storage.from("media").upload(path, await shrinkImage(file), { contentType: "image/jpeg" });
        if (e) throw new Error(e.message);
      } catch (e) { setError(`Photo upload failed: ${(e as Error).message}`); setBusy(false); return; }
    }
    const r = await sendDayReply(day, text, path);
    setBusy(false);
    if (r?.error) { setError(r.error); return; }
    setDone(text.trim() || "(photo)"); setText(""); setFile(null); setEditing(false);
    if (day === 7) confettiShower(); else celebrate("checkin-sent");
  }
  if (done && !editing) return (
    <div className="space-y-2 rounded-2xl border border-[#1f4d34] bg-[#0f1f16] p-3.5">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#7ee2a8]">✓ Sent to Michael</p>
      <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#d8d8d8]">{done}</p>
      <p className="text-[13px] text-dim">He reads every reply himself in the morning. His answer shows up in your chat.</p>
      {!preview && <button type="button" onClick={() => { setEditing(true); setText(done === "(photo)" ? "" : done); }} className="text-[13px] font-semibold text-accent">Add more</button>}
    </div>
  );
  return (
    <div className="space-y-2">
      <p className="text-[15px] font-semibold leading-snug">{question}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Type your answer…" disabled={preview}
        className="w-full rounded-xl border border-border bg-[#101010] p-3 text-[16px] leading-relaxed outline-none focus:border-accent" />
      <div className="flex flex-wrap items-center gap-2">
        {photo && <>
          <input ref={pickRef} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => pickRef.current?.click()} disabled={preview} className="min-h-11 rounded-xl border border-border px-4 text-[14px] font-semibold">
            {file ? "📷 Photo added" : "📷 Add a photo"}
          </button>
        </>}
        <button type="button" onClick={send} disabled={busy || preview || (!text.trim() && !file)} className="min-h-11 flex-1 rounded-xl bg-accent px-4 font-semibold text-black disabled:opacity-50">
          {busy ? "Sending…" : "Send to Michael"}
        </button>
      </div>
      {preview && <p className="text-[12px] text-dim">Look only: replies are hers to send.</p>}
      {error && <p className="text-[13px] text-[#ff8a80]">{error}</p>}
    </div>
  );
}
