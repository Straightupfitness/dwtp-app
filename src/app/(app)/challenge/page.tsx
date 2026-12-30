import Link from "next/link";
import BonusVideo from "@/components/BonusVideo";
import { createClient, viewAsInfo } from "@/lib/supabase/server";
import { loadVideos } from "@/lib/videos";
import { CHALLENGE_DAYS, DRIVEN_NUMBER, DRIVEN_SMS, KICKOFF, loadChallenge, openDay, opensAt, whenLabel, type LtoItem } from "@/lib/challenge";
import { DayReply, SleepScore } from "./ChallengeBits";

const display = "font-[family-name:var(--font-display)] uppercase";
const card = "space-y-3 rounded-[18px] border border-border bg-card p-4";

/**
 * December 30 (Michael): a buyer's home screen. Today's day on top (video, action, question, sleep score), the
 * week underneath, then the bonuses and anything else she bought. ?day=N looks back at an open day.
 */
export default async function ChallengePage({ searchParams }: { searchParams: Promise<{ day?: string; paid?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [c, { data: me }, viewing, videos, { data: zoom }] = await Promise.all([
    loadChallenge(supabase, user!.id),
    supabase.from("profiles").select("full_name, timezone").eq("id", user!.id).single(),
    viewAsInfo(),
    loadVideos(supabase),
    supabase.from("program_settings").select("value").eq("key", "kickoff_zoom_url").maybeSingle(),
  ]);
  if (!c?.front || !c.startedAt) return (
    <section className="mt-16 space-y-3 text-center">
      <h1 className={`${display} text-3xl font-semibold`}>Nothing here yet</h1>
      <p className="text-[15px] leading-relaxed text-[#a8a8a8]">This account doesn&apos;t have the Blinking Method yet. If you just bought it, give it a minute and pull to refresh, or message Michael.</p>
      <Link href="/chat" className="inline-grid min-h-12 place-items-center rounded-xl bg-accent px-6 font-semibold text-black">Message Michael</Link>
    </section>
  );
  const tz = (me?.timezone as string | null) ?? "America/Los_Angeles";
  const first = ((me?.full_name as string | null) ?? "").split(" ")[0];
  const open = openDay(c.startedAt, tz);
  const want = sp.day !== undefined ? Number(sp.day) : open;
  const day = Number.isInteger(want) && want >= 0 && want <= open ? want : open;
  const front = c.items.filter((i) => i.product_id === c.front!.id && i.unlock_day !== null);
  const of = (d: number) => front.filter((i) => i.unlock_day === d);
  const today = of(day), mine = c.days.find((x) => x.day === day) ?? null;
  const q = today.filter((i) => i.question).at(-1);
  const stack = front.filter((i) => i.unlock_day! > 0 && i.unlock_day! < day && i.action);
  const next = day === open && open < CHALLENGE_DAYS ? { d: open + 1, at: opensAt(open + 1, c.startedAt, tz), title: of(open + 1)[0]?.title } : null;
  const bonuses = c.products.filter((p) => p.role === "bonus"), bumps = c.products.filter((p) => p.role === "bump");
  const scores = Array.from({ length: CHALLENGE_DAYS + 1 }, (_, d) => c.days.find((x) => x.day === d)?.sleep_score ?? null);
  const v = (i: LtoItem) => (i.code ? <BonusVideo v={`code:${i.code}`} videos={videos} /> : null);
  const thanks = videos.get("BM-12");

  return (
    <section className="space-y-4">
      {sp.paid && (
        <div className={`${card} border-accent`}>
          <p className="text-[11px] uppercase tracking-[0.15em] text-accent">You&apos;re in{first ? `, ${first}` : ""}</p>
          <h1 className={`${display} text-[26px] font-semibold leading-tight`}>Wait. Watch this before you start.</h1>
          {thanks && <BonusVideo v="code:BM-12" videos={videos} />}
          <a href={DRIVEN_SMS} className="flex min-h-12 items-center justify-center rounded-xl bg-accent px-4 font-semibold text-black">Text DRIVEN to {DRIVEN_NUMBER}</a>
          <p className="text-center text-[13px] text-dim">My calendar link comes right back to you. 30 minutes, no pressure. Then start Day 0 below.</p>
        </div>
      )}

      <header className="space-y-1">
        <p className="text-[11px] uppercase tracking-[0.15em] text-accent">The Blinking Method</p>
        <h1 className={`${display} text-[30px] font-semibold leading-tight`}>{day === 0 ? "Start here" : `Day ${day}`} <span className="text-dim">of {CHALLENGE_DAYS}</span></h1>
        <div className="flex gap-1 pt-1" aria-label={`Day ${open} of ${CHALLENGE_DAYS}`}>
          {Array.from({ length: CHALLENGE_DAYS + 1 }, (_, d) => (
            <span key={d} className={`h-1.5 flex-1 rounded-full ${d < open ? "bg-accent" : d === open ? "bg-accent/60" : "bg-[#2a2a2a]"}`} />
          ))}
        </div>
      </header>

      <div className={card}>
        <p className={`${display} text-lg`}>{day === 0 ? "How have you been sleeping?" : "How did you sleep last night?"}</p>
        <SleepScore key={day} day={day} score={mine?.sleep_score ?? null} preview={!!viewing} />
        {scores.some((s) => s !== null) && (
          <div className="flex items-end gap-1 pt-1" aria-label="Your sleep scores this week">
            {scores.map((s, d) => (
              <div key={d} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-12 w-full items-end"><div className="w-full rounded-t bg-accent/80" style={{ height: `${(s ?? 0) * 10}%` }} /></div>
                <span className="text-[10px] tabular-nums text-dim">{d === 0 ? "D0" : `D${d}`}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {today.map((i) => (
        <article key={i.id} className={card}>
          <h2 className={`${display} text-[22px] font-semibold leading-tight`}>{i.title}</h2>
          {v(i)}
          {i.action && (
            <div className="rounded-2xl bg-[#1f1708] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-accent">{day === 0 ? "Do this" : "Today's action"}</p>
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{i.action}</p>
            </div>
          )}
        </article>
      ))}

      {stack.length > 0 && (
        <div className={card}>
          <p className={`${display} text-lg`}>Keep doing</p>
          <ul className="space-y-1.5 text-[14px] leading-snug text-[#cfcfcf]">
            {stack.map((i) => <li key={i.id} className="flex gap-2"><span className="text-accent">✓</span><span><b className="text-text">Day {i.unlock_day}:</b> {i.title}</span></li>)}
          </ul>
        </div>
      )}

      {q?.question && (
        <div className={card}>
          <p className={`${display} text-lg`}>Your reply to Michael</p>
          <DayReply key={day} day={day} userId={user!.id} question={q.question} sent={mine?.reply ?? null} sentPhoto={mine?.reply_photo ?? null} photo={/photo/i.test(q.question)} preview={!!viewing} />
        </div>
      )}

      {day === CHALLENGE_DAYS && (
        <div className={`${card} border-accent`}>
          <p className={`${display} text-lg`}>Ready for what comes next?</p>
          <p className="text-[15px] leading-relaxed text-[#cfcfcf]">Text DRIVEN and you&apos;ll get my calendar link right back. On a 30-minute call we look at your sleep, your energy and your goals, and whether the full program makes sense for you.</p>
          <a href={DRIVEN_SMS} className="flex min-h-12 items-center justify-center rounded-xl bg-accent px-4 font-semibold text-black">Text DRIVEN to {DRIVEN_NUMBER}</a>
        </div>
      )}

      {next && (
        <p className="rounded-2xl border border-dashed border-border px-4 py-3 text-[14px] text-[#cfcfcf]">
          🔒 <b>Day {next.d}</b>{next.title ? `: ${next.title}` : ""} opens <b>{whenLabel(next.at, tz).toLowerCase()}</b>. Watch it tonight, do it tomorrow morning.
        </p>
      )}

      <div className={card}>
        <p className={`${display} text-lg`}>Your week</p>
        <ol className="divide-y divide-border">
          {Array.from({ length: CHALLENGE_DAYS + 1 }, (_, d) => {
            const isOpen = d <= open, done = !!c.days.find((x) => x.day === d && (x.replied_at || x.reply_photo));
            const t = of(d)[0]?.title ?? "";
            const label = d === 0 ? "Start here" : `Day ${d}`;
            const inner = (
              <span className="flex min-h-12 items-center gap-3 py-2">
                <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${done ? "bg-[#7ee2a8] text-black" : isOpen ? "bg-accent text-black" : "bg-[#2a2a2a] text-dim"}`}>{done ? "✓" : isOpen ? d : "🔒"}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[12px] uppercase tracking-[0.1em] ${d === day ? "text-accent" : "text-dim"}`}>{label}</span>
                  <span className={`block truncate text-[15px] ${isOpen ? "" : "text-dim"}`}>{t}</span>
                </span>
                {!isOpen && <span className="shrink-0 text-[12px] text-dim">{whenLabel(opensAt(d, c.startedAt!, tz), tz)}</span>}
              </span>
            );
            return <li key={d}>{isOpen ? <Link href={d === open ? "/challenge" : `/challenge?day=${d}`} scroll>{inner}</Link> : inner}</li>;
          })}
        </ol>
      </div>

      <div className={card}>
        <p className={`${display} text-lg`}>Your bonuses</p>
        <Link href="/challenge/map" className="flex min-h-12 items-center gap-3 rounded-2xl border border-border p-3">
          <span className="text-2xl">🗺️</span><span className="flex-1"><b className="block">The 7 Mornings Map</b><span className="text-[13px] text-dim">Print it and put it on your fridge</span></span><span className="text-dim">›</span>
        </Link>
        {zoom?.value
          ? <a href={zoom.value as string} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-3 rounded-2xl border border-border p-3">
              <span className="text-2xl">🎥</span><span className="flex-1"><b className="block">Live Kickoff Call with Michael</b><span className="text-[13px] text-dim">{KICKOFF} on Zoom · tap to join</span></span><span className="text-dim">›</span>
            </a>
          : <div className="flex min-h-12 items-center gap-3 rounded-2xl border border-border p-3">
              <span className="text-2xl">🎥</span><span className="flex-1"><b className="block">Live Kickoff Call with Michael</b><span className="text-[13px] text-dim">{KICKOFF} on Zoom. The link is in your email.</span></span>
            </div>}
        {bonuses.filter((p) => p.slug !== "fridge-sheet").map((p) => <ProductLink key={p.id} slug={p.slug} name={p.name} blurb={p.blurb} />)}
      </div>

      {bumps.length > 0 && (
        <div className={card}>
          <p className={`${display} text-lg`}>Also yours</p>
          {bumps.map((p) => <ProductLink key={p.id} slug={p.slug} name={p.name} blurb={p.blurb} />)}
        </div>
      )}
    </section>
  );
}

function ProductLink({ slug, name, blurb }: { slug: string; name: string; blurb: string | null }) {
  return (
    <Link href={`/challenge/${slug}`} className="flex min-h-12 items-center gap-3 rounded-2xl border border-border p-3">
      <span className="text-2xl">▶️</span><span className="flex-1"><b className="block">{name}</b>{blurb && <span className="line-clamp-2 text-[13px] text-dim">{blurb}</span>}</span><span className="text-dim">›</span>
    </Link>
  );
}
