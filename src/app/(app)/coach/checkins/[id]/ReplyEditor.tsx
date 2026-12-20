"use client";
import { useEffect, useRef, useState } from "react";
import PrompterRecorder, { groupsFromText } from "@/components/PrompterRecorder";
import { createClient } from "@/lib/supabase/client";
import { markReplied, saveReply } from "./actions";

type Summary = { win?: string; obstacle?: string; questions?: string; flags?: string[]; report?: { label: string; text: string }[] } | null;

const TONE: [RegExp, string][] = [[/worst/i, "text-[#ff8a7e]"], [/nutrient|best/i, "text-[#7ee2a8]"], [/fruit|next/i, "text-accent"]];

/** "## Heading" lines and "- bullet" lines, as a compact list. */
function Points({ text }: { text: string }) {
  const blocks: { h: string; items: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    const h = l.match(/^#{1,4}\s*(.+)$/) ?? l.match(/^\*\*(.+)\*\*:?$/);
    if (h) { blocks.push({ h: h[1].replace(/:$/, ""), items: [] }); continue; }
    if (!blocks.length) blocks.push({ h: "", items: [] });
    blocks[blocks.length - 1].items.push(l.replace(/^[-*•]\s*/, ""));
  }
  return (
    <div className="space-y-2.5 text-[14px] leading-snug">
      {blocks.map((b, i) => (
        <div key={i}>
          {b.h && <p className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${TONE.find(([r]) => r.test(b.h))?.[1] ?? "text-text"}`}>{b.h}</p>}
          <ul className="mt-1 space-y-1">{b.items.map((x, j) => <li key={j} className="flex gap-2"><span className="text-dim">•</span><span>{x}</span></li>)}</ul>
        </div>
      ))}
    </div>
  );
}

export default function ReplyEditor({ checkinId, clientId, initialText, initialDraft, initialSummary, videoUrl, sentAt }: {
  checkinId: string; clientId: string; initialText: string; initialDraft: string; initialSummary: Summary;
  videoUrl: string | null; sentAt: string | null;
}) {
  const [text, setText] = useState(initialText);
  const [points, setPoints] = useState(initialDraft);
  const [summary, setSummary] = useState<Summary>(initialSummary);
  const [busy, setBusy] = useState<"" | "draft" | "save" | "send">("");
  const [msg, setMsg] = useState("");
  const [video, setVideoState] = useState<string | null>(null);
  const textNow = useRef(text);
  useEffect(() => { textNow.current = text; }, [text]);
  // November 20 (Michael): a new reply video is saved to her draft right away, so leaving the page never loses it.
  const setVideo = (path: string | null) => {
    setVideoState(path);
    if (path) saveReply(checkinId, textNow.current, path, false).then((r) => setMsg(r?.error ? `Couldn't save the video to the draft: ${r.error}` : "Video saved to your draft. Tap Send to her when you're ready."));
  };
  // The app-wide "Record myself" hands its video here when he taps "Use as her check-in reply".
  useEffect(() => {
    const on = (e: Event) => setVideo((e as CustomEvent<string>).detail);
    window.addEventListener("dwtp-reply-video", on);
    return () => window.removeEventListener("dwtp-reply-video", on);
  });
  const [sent, setSent] = useState(sentAt);
  // December 20 (Michael): upload a video file (one he downloaded, or from his phone) as her check-in reply.
  const [up, setUp] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  async function uploadFile(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|webm|m4v)$/i.test(f.name)) { setMsg("That isn't a video file."); return; }
    setUp(`Uploading ${f.name} (${Math.max(1, Math.round(f.size / 1048576))} MB)…`); setMsg("");
    const ext = (f.name.split(".").pop() || "mp4").toLowerCase();
    const path = `${clientId}/replies/${crypto.randomUUID()}.${ext}`;
    await fetch("/api/auth/keepalive", { cache: "no-store" }).catch(() => {});
    const { error } = await createClient().storage.from("checkin-videos").upload(path, f, { contentType: f.type || "video/mp4", upsert: true });
    setUp("");
    if (error) { setMsg(`Upload failed: ${error.message}${f.size > 50 * 1048576 ? " (it may be too big; try a shorter video)" : ""}`); return; }
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(f));
    setVideo(path);
  }

  async function draft() {
    setBusy("draft"); setMsg("");
    const res = await fetch("/api/coach/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkinId }) });
    const data = await res.json();
    setBusy("");
    if (!res.ok) { setMsg(data.error); return; }
    setPoints(data.draft); setSummary(data.summary);
  }

  async function save(send: boolean) {
    setBusy(send ? "send" : "save"); setMsg("");
    const r = await saveReply(checkinId, text, video, send);
    setBusy("");
    if (r?.error) setMsg(r.error);
    else { setMsg(send ? "Sent. She'll see it on her Check-in tab and in her chat." : "Saved."); if (send) setSent(new Date().toISOString()); }
  }
  // November 20 (Michael): he already answered her another way (a chat video, a call): mark it replied, nothing is sent.
  async function already() {
    setBusy("save"); setMsg("");
    const r = await markReplied(checkinId);
    setBusy("");
    if (r?.error) setMsg(r.error); else { setSent(new Date().toISOString()); setMsg("Marked as replied. Nothing was sent to her."); }
  }

  return (
    <div className="space-y-3">
      {summary && (
        <div className="space-y-1 rounded-xl border border-border bg-card p-3 text-sm">
          {summary.win && <p><b className="text-gold">Win:</b> {summary.win}</p>}
          {summary.obstacle && <p><b className="text-gold">Obstacle:</b> {summary.obstacle}</p>}
          {summary.questions && <p><b className="text-gold">Her questions:</b> {summary.questions}</p>}
          {!!summary.flags?.length && <p><b className="text-gold">Flags:</b> {summary.flags.join(" · ")}</p>}
        </div>
      )}
      {/* November 1: talking points in bullets (his own words do the rest). */}
      <div className="space-y-2 rounded-xl border border-[#3a3020] bg-[#15120c] p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm uppercase tracking-widest text-accent">Talking points</h2>
          <button type="button" onClick={draft} disabled={busy !== ""} className="min-h-10 rounded-lg border border-accent px-3 text-[13px] text-accent disabled:opacity-50">
            {busy === "draft" ? "Thinking… (about 30 sec)" : points ? "Redo with AI" : "Draft with AI"}
          </button>
        </div>
        {points ? <Points text={points} /> : <p className="text-[13px] text-dim">Tap Draft with AI for bullet points: her questions and concerns, worst foods, most nutrient-dense foods, her weigh-ins and her lowest-hanging fruit.</p>}
      </div>
      <h2 className="text-sm uppercase tracking-widest text-dim">Your reply</h2>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8}
        placeholder="Record a video below, or type a reply. She sees this text with your video."
        className="w-full rounded-xl border border-border bg-bg p-3 text-[15px] leading-relaxed outline-none focus:border-accent" />
      <p className="text-xs text-dim">{text.trim().split(/\s+/).filter(Boolean).length} words · about {Math.max(1, Math.round(text.trim().split(/\s+/).length / 150))} min spoken</p>

      <div className="space-y-2">
        <p className="text-sm">Your video reply</p>
        {videoUrl && !video && <video src={videoUrl} controls playsInline className="max-h-[420px] w-full rounded-lg bg-black" />}
        {video && preview && <video src={preview} controls playsInline className="max-h-[420px] w-full rounded-lg bg-black" />}
        {video && <p className="rounded-lg border border-[#2f5d3a] p-2 text-[13px] text-[#7ddc8f]">Your new video is ready. Tap Send to her (or Save draft).</p>}
        <label className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border px-3 text-[14px] font-semibold ${up ? "pointer-events-none opacity-60" : ""}`}>
          {up || (videoUrl || video ? "⬆ Upload a different video" : "⬆ Upload a video")}
          <input type="file" accept="video/*,.mov,.mp4,.webm,.m4v" className="sr-only" disabled={!!up}
            onChange={(e) => { uploadFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <p className="text-[12px] text-dim">Tap <b className="text-text">🎥 Record myself</b> (bottom right) any time: only you, or the screen with you in a bubble. When you stop, tap <b className="text-text">Use as her check-in reply</b>.</p>
        <details className="text-[13px]">
          <summary className="cursor-pointer text-dim">Or record full screen with your talking points (teleprompter)</summary>
          <div className="mt-2">
            <PrompterRecorder points={groupsFromText(points)} bucket="checkin-videos" folder={`${clientId}/replies`} onUploaded={setVideo}
              label={videoUrl ? "🎥 Record a new video (talking points on screen)" : "🎥 Record with your talking points"} />
          </div>
        </details>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => save(false)} disabled={busy !== ""} className="min-h-12 flex-1 rounded-xl border border-border">{busy === "save" ? "Saving…" : "Save draft"}</button>
        <button type="button" onClick={() => save(true)} disabled={busy !== ""} className="min-h-12 flex-1 rounded-xl bg-accent font-semibold text-black disabled:opacity-50">
          {busy === "send" ? "Sending…" : sent ? "Update sent reply" : "Send to her"}
        </button>
      </div>
      {!sent && <button type="button" onClick={already} disabled={busy !== ""} className="text-[13px] text-dim underline">✓ I already replied another way (mark as replied, sends nothing)</button>}
      {msg && <p className="text-sm">{msg}</p>}
      {sent && <p className="text-xs text-dim">Sent {new Date(sent).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })} Pacific</p>}
    </div>
  );
}
