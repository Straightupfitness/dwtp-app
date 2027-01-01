import { redirect } from "next/navigation";
import Link from "next/link";
import CpCount from "@/components/CpCount";
import { createClient, viewAsInfo } from "@/lib/supabase/server";
import { loadProgram, type ItemState } from "@/lib/circles";
import { journey, todayIn } from "@/lib/program";
import StageBars, { JOURNEY_WEEKS, journeyWeek } from "@/components/JourneyBar";
import { currentWindow } from "@/lib/checkin";
import { DAILY_TARGETS } from "@/lib/food";
import NotificationSettings from "@/components/NotificationSettings";
import DoThisFirst from "@/components/DoThisFirst";
import { IconCheckin, IconHabits } from "@/components/Icons";
import MedalVideo from "@/components/MedalVideo";
import { needsBlueprint } from "@/lib/blueprint";
import ItemCheck from "../circles/ItemCheck";
import QuickStats from "./QuickStats";
import WaterCard from "./WaterCard";
import Renewed from "./Renewed";
import { adminClient } from "@/lib/supabase/admin";
import SleepCard from "./SleepCard";
import BookCall from "@/components/BookCall";
import { BadWeekActive, BadWeekOffer } from "./BadWeek";
import { loadVideos } from "@/lib/videos";
import { BAD_WEEK_LIMIT, loadBadWeeks } from "@/lib/bad-weeks";
import { loadCycle } from "@/lib/cycle";
import CycleToday from "@/components/cycle/CycleToday";
import DailyCombo from "@/components/DailyCombo";
import { Suspense } from "react";
import TodayProgress, { TodayWeight } from "./TodayProgress";
import Fold from "@/components/Fold";
import { loadWeightUnit, toUnit } from "@/lib/units";
import { SleekFold } from "@/components/Sleek";
import SectionIcon from "@/components/SectionIcon";

const display = "font-[family-name:var(--font-display)] uppercase";
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
function timeLeft(until: Date) {
  const mins = Math.max(0, Math.round((until.getTime() - Date.now()) / 60_000));
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60);
  return d ? `${d} day${d > 1 ? "s" : ""} ${h} hrs left` : h ? `${h} hrs left` : `${mins} min left`;
}

export default async function TodayPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: profile }, state] = await Promise.all([
    supabase.from("profiles").select("full_name, timezone, home_screen_at, avatar_path, water_goal_oz, role, status, created_at").eq("id", user!.id).single(),
    loadProgram(supabase, user!.id),
  ]);
  // November 5: the Home Screen app opens on Today; Michael goes to his client overview instead.
  if (profile?.role === "coach") redirect("/coach");
  // November 10: a new client starts with onboarding (welcome video, then her Driven Woman Blueprint).
  if (profile?.role === "client") {
    const { data: as } = await supabase.from("assessments").select("submitted_at").eq("client_id", user!.id).maybeSingle();
    if (needsBlueprint(profile, as?.submitted_at)) redirect("/start");
  }
  const { today, week } = state;
  const tz = profile?.timezone ?? "America/Los_Angeles";
  // November 17: her cycle tracker, when she turned it on.
  const [cyc, viewing] = await Promise.all([loadCycle(supabase, user!.id, today), viewAsInfo()]);
  const first = profile?.full_name?.split(" ")[0];
  // December 31 (Michael): she already had the app and just paid to keep going: celebrate on her home screen.
  const { data: renewal } = viewing ? { data: null } : await adminClient().from("checkout_orders").select("id")
    .eq("client_id", user!.id).eq("status", "paid").eq("new_client", false)
    .gte("paid_at", `${addDays(today, -3)}T00:00:00Z`).order("paid_at", { ascending: false }).limit(1).maybeSingle();
  const { data: cps } = await supabase.from("cp_totals").select("total, this_week").eq("client_id", user!.id).maybeSingle();
  const j = journey(state.programStart, today);
  const jw = j ? journeyWeek(j.day, j.startsIn) : 0;
  const date = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }).format(new Date());
  const pts = cps?.total ?? 0, wk = cps?.this_week ?? 0;
  const top = (
    <header className="space-y-2">
      {renewal && <Renewed orderId={renewal.id as string} first={first ?? null} />}
      <div>
        <p className="text-[11px] uppercase tracking-[0.15em] text-accent">{date}</p>
        <h1 className={`${display} mt-0.5 text-[30px] font-semibold leading-tight`}>{greeting(tz)}{first ? ` ${first}` : ""}</h1>
      </div>
      <div className="space-y-1 rounded-[18px] border border-border bg-card px-4 pb-3 pt-3">
        {/* Her points in the date's style; her week right above the end of the track, so it reads as part of it. */}
        <p className="text-[14px] uppercase tracking-[0.08em] text-accent">
          {j && j.startsIn > 0
            ? <>Your program starts {j.startsIn === 1 ? "tomorrow" : `in ${j.startsIn} days`}</>
            : <>You have <b className="font-bold"><CpCount total={pts} /></b> <span className="text-[#7ee2a8]">(+{wk} this week)</span></>}
        </p>
        <a href="#capacity-circles" className="block" aria-label="See your Capacity Circles">
          <p className="mb-1.5 text-right text-[11px] font-semibold uppercase tabular-nums tracking-[0.12em]">
            {jw < 1 ? `${JOURNEY_WEEKS} weeks ahead` : jw > JOURNEY_WEEKS ? `Week ${jw}` : <>Week {jw} <span className="text-dim">of {JOURNEY_WEEKS}</span></>}
          </p>
          <StageBars week={jw} />
        </a>
      </div>
    </header>
  );

  // November 6: the Bad Week Plan.
  const badWeeks = await loadBadWeeks(supabase, user!.id);
  const badNow = week >= 1 && badWeeks.includes(week);
  const badLeft = Math.max(0, BAD_WEEK_LIMIT - badWeeks.length);
  // December 1: the Bad Week Plan video (BW-01), if uploaded.
  const badVideo = week >= 1 ? (await loadVideos(supabase, "BW")).get("BW-01") ?? null : null;

  // November 2: before her start date she can still log weight, steps, food and water every day.
  const notStarted = week === 0;
  const startNote = notStarted && (
    <p className="text-[15px] leading-relaxed text-[#a8a8a8]">
      Your program starts on <b className="text-text">{state.programStart
        ? new Date(state.programStart + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })
        : "your first Monday"}</b>. Your habits go live that morning. Until then, log your weight, steps and food every day.
    </p>
  );

  // Badges she has just earned are awarded by "Your progress" at the bottom (it runs progressFor every time Today opens).

  const { open } = currentWindow(state.programStart);
  const yesterday = addDays(today, -1);
  const [{ data: tw }, { data: weights }, { data: meals }, { data: target }, { data: water }, { data: done }, { data: health }, { data: goals }] = await Promise.all([
    supabase.from("trajectory_weeks").select("phase, is_diet_break").eq("week_number", Math.min(Math.max(week, 1), 52)).maybeSingle(),
    supabase.from("weight_logs").select("log_date, weight_lbs").eq("client_id", user!.id).gte("log_date", addDays(today, -14)).order("log_date"),
    supabase.from("food_logs").select("eaten_at, calories, protein_g").eq("client_id", user!.id).gte("eaten_at", addDays(today, -7) + "T00:00:00Z"),
    supabase.from("nutrition_targets").select("calorie_target, protein_g").eq("client_id", user!.id).maybeSingle(),
    supabase.from("water_days").select("oz").eq("client_id", user!.id).eq("day", today).maybeSingle(),
    open ? supabase.from("checkins").select("id").eq("client_id", user!.id).eq("week_number", open.week).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("health_days").select("day, steps, sleep_minutes").eq("client_id", user!.id).gte("day", addDays(today, -31)),
    supabase.from("profiles").select("step_goal").eq("id", user!.id).single(),
  ]);
  const todayMeals = (meals ?? []).filter((m) => todayIn(tz, new Date(m.eaten_at)) === today);
  const kcal = todayMeals.reduce((s, m) => s + (m.calories ?? 0), 0);
  const protein = Math.round(todayMeals.reduce((s, m) => s + Number(m.protein_g ?? 0), 0));
  const proteinTarget = target?.protein_g ?? DAILY_TARGETS.protein_g;
  const kcalTarget = target?.calorie_target ?? null;
  // November 26: her weights in her unit (lbs or kg).
  const unit = await loadWeightUnit(supabase, user!.id);
  const w = (weights ?? []).map((x) => ({ ...x, weight_lbs: toUnit(Number(x.weight_lbs), unit) }));
  const weightToday = w.find((x) => x.log_date === today);
  // The last 7 days for the little charts (weight and food end today; steps end yesterday).
  const week7 = (end: string) => Array.from({ length: 7 }, (_, i) => addDays(end, i - 6));
  const weightWeek = week7(today).map((date) => { const x = w.find((r) => r.log_date === date); return { date, value: x ? Number(x.weight_lbs) : null }; });
  const firstInWeek = weightWeek.find((d) => d.value !== null);
  const change = weightToday && firstInWeek && firstInWeek.date !== today ? Math.round((Number(weightToday.weight_lbs) - firstInWeek.value!) * 10) / 10 : null;
  const stepsWeek = week7(yesterday).map((date) => ({ date, value: (health ?? []).find((h) => h.day === date)?.steps ?? null }));
  const stepsYesterday = stepsWeek[6].value;
  // November 23 (Michael): her steps for the last 30 finished days, in the same chart style as the food rows.
  const steps30 = Array.from({ length: 30 }, (_, i) => addDays(yesterday, i - 29)).map((date) => ({
    date, meals: 0, calories: 0, protein: 0, fiber: 0, potassium: 0, alcohol: 0, weight: null, water: null,
    steps: (health ?? []).find((h) => h.day === date)?.steps ?? null,
  }));
  const stepGoal = goals?.step_goal ?? 10000;
  const stepsMore = steps30.some((d) => d.steps) && (
    <SleekFold label="See my steps graph">
      <DailyCombo days={steps30} only={["stp"]}
        goals={{ steps: stepGoal, startWeight: null, goalWeight: null, calories: null, protein: 0, fiber: 0, potassium: 0, water: 0 }} />
    </SleekFold>
  );
  const byDay = new Map<string, { kcal: number; protein: number }>();
  for (const m of meals ?? []) { const d = todayIn(tz, new Date(m.eaten_at)); const t = byDay.get(d) ?? { kcal: 0, protein: 0 }; t.kcal += m.calories ?? 0; t.protein += Number(m.protein_g ?? 0); byDay.set(d, t); }
  const kcalWeek = week7(today).map((date) => ({ date, value: byDay.has(date) ? Math.round(byDay.get(date)!.kcal) : null }));
  const proteinWeek = week7(today).map((date) => ({ date, value: byDay.has(date) ? Math.round(byDay.get(date)!.protein) : null }));

  // Every daily and weekly habit from her open medals; a habit that lives in two circles shows once.
  const seen = new Set<string>();
  const circleGroups: { name: string; color: string; kind: "focus" | "fixit" | "other"; items: (ItemState & { medal: string })[]; videos: { name: string; url: string; seconds: number | null }[] }[] = [];
  const weekAgo = new Date(Date.parse(today + "T00:00:00Z") - 6 * 86_400_000).toISOString().slice(0, 10);
  for (const c of state.circles) {
    for (const r of c.rings) {
      if (r.status !== "open") continue;
      const its = r.items.filter((i) => ["do", "eat", "take"].includes(i.type) && i.cadence !== "once")
        .filter((i) => { const k = i.habitKey ?? i.id; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => (a.cadence === "daily" ? 0 : 1) - (b.cadence === "daily" ? 0 : 1));
      if (!its.length) continue;
      let cg = circleGroups.find((x) => x.name === c.name);
      if (!cg) { cg = { name: c.name, color: c.color, kind: c.kind !== "growth" ? "fixit" : c.focus ? "focus" : "other", items: [], videos: [] }; circleGroups.push(cg); }
      cg.items.push(...its.map((i) => ({ ...i, medal: r.name })));
      // November 10: a medal that opened this week shows Michael's video above its habits.
      if (r.video && r.opensOn && r.opensOn >= weekAgo) cg.videos.push({ name: r.name, ...r.video });
    }
  }
  const all = circleGroups.filter((g) => g.kind !== "other").flatMap((g) => g.items);
  const doneCount = all.filter((i) => i.doneNow).length;

  return (
    <section className="space-y-3.5">
      {top}
      {tw?.is_diet_break && <p className="text-[13px] text-[#a8a8a8]">Diet break week: eat at maintenance.</p>}

      {open && !done && (
        <Link href="/checkin" className="flex items-center gap-3 rounded-2xl border border-accent bg-[#1f1708] p-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-black"><IconCheckin /></span>
          <span className="flex-1">
            <span className="block text-[15px] font-semibold">Your Week {open.week} check-in is open</span>
            <span className="block text-xs text-[#c9b48a]">
              Closes {new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", timeZoneName: "short" }).format(open.closes)} · {timeLeft(open.closes)} · +10 CPs
            </span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f5a623" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </Link>
      )}

      {profile?.home_screen_at && profile.avatar_path
        ? <NotificationSettings compact />
        : <DoThisFirst userId={user!.id} name={profile?.full_name ?? null} homeDone={!!profile?.home_screen_at} avatarPath={profile?.avatar_path ?? null} />}

      {startNote}
      {badNow && <BadWeekActive left={badLeft} video={badVideo} />}
      {/* November 23 (Michael): her numbers under one folded title, in the same style as her habits. */}
      <Fold id="numbers" title="Track your numbers" icon={<SectionIcon name="numbers" />} defaultOpen>
      <QuickStats today={today} yesterday={yesterday}
        weight={weightToday ? Number(weightToday.weight_lbs) : null} change={change} weightWeek={weightWeek} unit={unit}
        steps={stepsYesterday} stepGoal={stepGoal} stepsWeek={stepsWeek} stepsMore={stepsMore}
        kcal={kcal} kcalTarget={kcalTarget} protein={protein} proteinTarget={proteinTarget} kcalWeek={kcalWeek} proteinWeek={proteinWeek}
        weightMore={<Suspense fallback={null}><TodayWeight userId={user!.id} unit={unit} /></Suspense>} />
      <WaterCard oz={water?.oz ?? 0} goal={profile?.water_goal_oz ?? 128} />
      <SleepCard key={today} date={today} preview={!!viewing} minutes={((health ?? []) as { day: string; sleep_minutes?: number | null }[]).find((h) => h.day === today)?.sleep_minutes ?? null} />
      {cyc?.mode && <CycleToday mode={cyc.mode} cycle={cyc.cycle} log={cyc.log} hasPeriods={cyc.periods.length > 0} preview={!!viewing} />}
      </Fold>

      {all.length > 0 && (
        <Fold id="habits" title={badNow ? "Your other habits (optional this week)" : "Track your habits"} icon={<IconHabits />} defaultOpen
          right={<span className="text-[13px] text-[#a8a8a8]"><b className="text-text">{doneCount}</b> of {all.length} done</span>}
          under={<div className="mt-1 h-1.5 rounded-full bg-[#262626]"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.round((doneCount / all.length) * 100)}%` }} /></div>}>
      {/* November 15 (Michael): her habits grouped under Focus circles, then Fix-its, then anything else open. */}
      {/* November 23 (Michael): "Also working on" is gone from Today; those habits live on their circle pages. */}
      {([["focus", "Focus circles"], ["fixit", "Fix-its"]] as const).map(([kind, label]) => {
        const list = circleGroups.filter((g) => g.kind === kind);
        if (!list.length) return null;
        return (
          <div key={kind} className="space-y-1.5">
            <h3 className="pt-1 text-[11px] uppercase tracking-[0.15em] text-accent">{label}</h3>
            <div className="divide-y divide-border rounded-2xl border border-border bg-card">
              {list.map((cg) => {
                const done = cg.items.filter((i) => i.doneNow).length, all = done === cg.items.length;
                return (
                  <details key={cg.name} className="group px-3.5">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums"
                        style={all ? { background: cg.color } : { border: `2px solid ${cg.color}`, color: cg.color }}
                        aria-label={`${done} of ${cg.items.length} done`}>
                        {!all && `${done}/${cg.items.length}`}
                        {all && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0a0a0a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>}
                      </span>
                      <span className={`${display} flex-1 text-[15px] font-medium leading-tight`} style={{ color: cg.color }}>{cg.name}</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" strokeWidth="2" aria-hidden="true" className="shrink-0 transition group-open:rotate-180"><path d="M6 9l6 6 6-6" /></svg>
                    </summary>
                    <div className="mb-2 ml-11 divide-y divide-border border-t border-border">
                      {cg.videos.map((v) => <div key={v.name} className="py-2"><MedalVideo compact url={v.url} seconds={v.seconds} color={cg.color} name={v.name} /></div>)}
                      {cg.items.map((it) => (
                        <ItemCheck key={it.id} itemId={it.id} done={it.doneNow} complete={it.complete} title={it.title} detail={it.detail} eyebrow={it.medal}
                          progress={it.progress} target={it.target} cadence={it.cadence} color={cg.color} auto={it.auto} alsoIn={it.alsoIn} howTo={it.howTo} buy={it.buy} />
                      ))}
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        );
      })}
        </Fold>
      )}
      {!circleGroups.length && !notStarted && <p className="text-dim">No habits open yet. Your next medal opens soon.</p>}
      {/* November 23 (Michael): circles, photos and badges folded near the bottom, then the call, then a bad week. */}
      <Suspense fallback={<div className="h-11 animate-pulse rounded-xl bg-card" />}>
        <TodayProgress userId={user!.id} state={state} today={today} started={!notStarted} />
      </Suspense>
      <Fold id="help" title="Need help?" icon={<SectionIcon name="help" />}>
        <BookCall sub />
        {week >= 1 && !badNow && <BadWeekOffer left={badLeft} video={badVideo} />}
      </Fold>

    </section>
  );
}
