/**
 * Michael's client overview (October 29): every client's snapshot in one pass, with a handful of queries for the
 * whole roster (not one set per client).
 */
import "server-only";
import { blueprintDone } from "./blueprint";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "./supabase/admin";
import { loadSeen, type SeenWeek } from "./seen";
import { loadBadWeeksFor } from "./bad-weeks";
import { currentWindow, windowFor } from "./checkin";
import { programWeek, programWeekOf, todayIn, trainingWeek } from "./program";
import { daysFor } from "./workouts";
import { DAILY_TARGETS } from "./food";

const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
/** Every row, 1,000 at a time (Supabase returns at most 1,000 per request). December 13: two pages at once. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>) {
  const out: T[] = [];
  for (let from = 0; from < 50000; from += 2000) {
    const [a, b] = await Promise.all([page(from, from + 999), page(from + 1000, from + 1999)]);
    out.push(...(a.data ?? []), ...(b.data ?? []));
    if ((a.data ?? []).length < 1000 || (b.data ?? []).length < 1000) break;
  }
  return out;
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export type RosterRow = {
  id: string; start: string | null; name: string; first: string; email: string | null; avatar: string | null; status: string; week: number;
  weight: number | null; weighedOn: string | null; daysSinceWeigh: number | null; weightChange14: number | null; goalWeight: number | null;
  stepsAvg: number | null; stepsDays: number;
  kcalYesterday: number | null; kcalAvg: number | null; kcalTarget: number | null; proteinAvg: number | null; proteinTarget: number;
  foodDays7: number; waterAvg: number | null;
  checkin: { week: number; state: "needs-reply" | "replied" | "missed" | "open" | "none"; id: string | null } | null;
  missedCheckin: boolean; noFoodYesterday: boolean;
  blueprint: "done" | "started" | "not-started"; // November 11: her Driven Woman Blueprint
  lastWorkoutWeek: { week: number; planned: number; done: number } | null; missedWorkouts: boolean;
  lastSeen: string | null; hoursSinceSeen: number | null; notSeen48: boolean;
  cpsWeek: number; flags: string[];
  seen: SeenWeek | null;
  /** November 1: her weigh-ins over the last 7 days (✓/✗) and her most recent check-in. */
  weighins: SeenWeek; weighins7: number;
  lastCheckin: { week: number; at: string; id: string } | null;
  /** November 2: her last 7 days, oldest first (today last): weigh-ins, steps, and food with nutrient "charges" (0–1+). */
  weightWeek: { date: string; value: number | null }[];
  stepsWeek: { date: string; value: number | null }[];
  foodWeek: { date: string; kcal: number | null; protein: number; fiber: number; potassium: number }[];
  /** November 6: Bad Week Plan this week, and how many she has used. */
  badWeek: boolean; badUsed: number;
  stepGoal: number; targets: { kcal: number | null; protein: number; fiber: number; potassium: number };
  /** November 26 (Michael): like his leads. She: her last chat message or check-in. He: his last chat message,
   * check-in reply, or text from his phone through the app. ISO times. */
  heardAt: string | null; reachedAt: string | null; phone: string | null;
};

export async function loadRoster(supabase: SupabaseClient): Promise<RosterRow[]> {
  const { data: clients } = await supabase.from("profiles")
    .select("id, full_name, email, program_start, status, timezone, avatar_path, goal_weight_lbs, strength_days_per_week, workout_program, workout_start_week, step_goal")
    .eq("role", "client").order("full_name");
  const list = (clients ?? []).filter((c) => c.status !== "cancelled");
  const ids = list.map((c) => c.id);
  if (!ids.length) return [];
  const since = addDays(todayIn("America/Los_Angeles"), -10);

  // December 13: everything at once (one wait instead of seven in a row).
  const [weights, food, steps, water, { data: targets }, checkins, sessions, { data: cps }, { data: phases }, [seen, seenWeeks], msgs, { data: ph }, texted, { data: bps }, bad] = await Promise.all([
    all<{ client_id: string; log_date: string; weight_lbs: number }>((a, b) => supabase.from("weight_logs").select("client_id, log_date, weight_lbs").in("client_id", ids).gte("log_date", addDays(since, -110)).order("log_date", { ascending: false }).range(a, b)),
    all<{ client_id: string; eaten_at: string; calories: number | null; protein_g: number | null; fiber_g: number | null; potassium_mg: number | null }>((a, b) => supabase.from("food_logs").select("client_id, eaten_at, calories, protein_g, fiber_g, potassium_mg").in("client_id", ids).gte("eaten_at", addDays(since, -1) + "T00:00:00Z").order("eaten_at").range(a, b)),
    all<{ client_id: string; day: string; steps: number | null }>((a, b) => supabase.from("health_days").select("client_id, day, steps").in("client_id", ids).gte("day", since).order("day").range(a, b)),
    all<{ client_id: string; day: string; oz: number }>((a, b) => supabase.from("water_days").select("client_id, day, oz").in("client_id", ids).gte("day", since).order("day").range(a, b)),
    supabase.from("nutrition_targets").select("client_id, calorie_target, protein_g, fiber_g, potassium_mg").in("client_id", ids),
    all<{ id: string; client_id: string; week_number: number; flags: string[] | null; submitted_at: string | null; checkin_replies: unknown }>((a, b) => supabase.from("checkins").select("id, client_id, week_number, flags, submitted_at, checkin_replies(sent_at)").in("client_id", ids).order("week_number", { ascending: false }).range(a, b)),
    all<{ client_id: string; program_week: number }>((a, b) => supabase.from("workout_sessions").select("client_id, program_week, workouts!inner(kind)").in("client_id", ids).not("completed_at", "is", null).eq("workouts.kind", "strength").order("started_at").range(a, b)),
    supabase.from("cp_totals").select("client_id, this_week").in("client_id", ids),
    supabase.from("program_phases").select("program, weeks, first_week, phase_workouts(day, from_week, to_week, workouts(kind))"),
    lastSeenMap().then(async (seen) => {
      let weeks = new Map<string, SeenWeek>();
      try { weeks = await loadSeen(adminClient(), list.map((c) => ({ id: c.id, timezone: c.timezone, lastSeen: seen.get(c.id) ?? null }))); } catch { /* no service key locally */ }
      return [seen, weeks] as const;
    }),
    // November 26: who reached out last. Messages from the last 120 days; his texts need SQL 41 (profiles.last_texted_at).
    all<{ client_id: string; sender_id: string; created_at: string }>((a, b) => supabase.from("messages").select("client_id, sender_id, created_at")
      .in("client_id", ids).gte("created_at", addDays(since, -110) + "T00:00:00Z").order("created_at", { ascending: false }).range(a, b)).catch(() => []),
    supabase.from("profiles").select("id, phone").in("id", ids),
    supabase.from("profiles").select("id, last_texted_at").in("id", ids),
    // November 11: who has done her Driven Woman Blueprint (an old pre-November 10 assessment doesn't count).
    supabase.from("assessments").select("client_id, submitted_at, answers").in("client_id", ids),
    loadBadWeeksFor(supabase, ids),
  ]);
  const heard = new Map<string, string>(), reached = new Map<string, string>();
  const later = (m: Map<string, string>, id: string, t: string | null | undefined) => { if (t && (!m.has(id) || t > m.get(id)!)) m.set(id, t); };
  for (const m of msgs) later(m.sender_id === m.client_id ? heard : reached, m.client_id, m.created_at);
  for (const c of checkins) {
    later(heard, c.client_id, c.submitted_at);
    for (const rp of (Array.isArray(c.checkin_replies) ? c.checkin_replies : c.checkin_replies ? [c.checkin_replies] : []) as { sent_at: string | null }[]) later(reached, c.client_id, rp.sent_at);
  }
  const phoneOf = new Map<string, string | null>();
  for (const x of ph ?? []) phoneOf.set(x.id as string, (x.phone as string | null) ?? null);
  if (!texted.error) for (const x of texted.data ?? []) later(reached, x.id as string, x.last_texted_at as string | null);

  const bpOf = new Map((bps ?? []).map((b) => [b.client_id as string, blueprintDone(b.submitted_at as string | null) ? "done" as const : Object.keys((b.answers as object) ?? {}).some((k) => k !== "previous") && !b.submitted_at ? "started" as const : "not-started" as const]));

  type PW = { day: number | null; from_week: number | null; to_week: number | null; workouts: { kind: string } | null };
  const plannedFor = (programId: string, pweek: number, perWeek: number | null) => {
    const ph = (phases ?? []).find((x) => x.program === programId && pweek >= x.first_week && pweek < x.first_week + x.weeks);
    if (!ph) return 0;
    const wop = pweek - ph.first_week + 1;
    const days = [...new Set(((ph.phase_workouts ?? []) as unknown as PW[])
      .filter((l) => l.workouts?.kind === "strength" && l.day && (l.from_week ?? 1) <= wop && wop <= (l.to_week ?? 99)).map((l) => l.day!))];
    return daysFor(perWeek, days).length;
  };

  const now = Date.now();
  return list.map((c) => {
    const tz = c.timezone ?? "America/Los_Angeles";
    const today = todayIn(tz), yesterday = addDays(today, -1);
    const week = programWeek(c.program_start, today);
    const name = c.full_name || c.email || "Client";

    const w = weights.filter((x) => x.client_id === c.id);
    const latest = w[0] ?? null;
    const twoWeeksAgo = w.find((x) => x.log_date <= addDays(today, -14));
    const weightChange14 = latest && twoWeeksAgo ? Math.round((Number(latest.weight_lbs) - Number(twoWeeksAgo.weight_lbs)) * 10) / 10 : null;

    // Food: the last 7 finished days.
    const days7 = Array.from({ length: 7 }, (_, i) => addDays(today, -(i + 1)));
    const byDay = new Map<string, { kcal: number; protein: number; fiber: number; potassium: number }>();
    for (const f of food.filter((x) => x.client_id === c.id)) {
      const d = todayIn(tz, new Date(f.eaten_at));
      const t = byDay.get(d) ?? { kcal: 0, protein: 0, fiber: 0, potassium: 0 };
      t.kcal += f.calories ?? 0; t.protein += Number(f.protein_g ?? 0); t.fiber += Number(f.fiber_g ?? 0); t.potassium += Number(f.potassium_mg ?? 0); byDay.set(d, t);
    }
    const logged = days7.filter((d) => byDay.has(d));
    const st = steps.filter((x) => x.client_id === c.id && days7.includes(x.day) && (x.steps ?? 0) > 0);
    const wa = water.filter((x) => x.client_id === c.id && days7.includes(x.day) && x.oz > 0);
    const t = (targets ?? []).find((x) => x.client_id === c.id);

    // Check-in: the open one, or the last one that closed.
    const mine = checkins.filter((k) => k.client_id === c.id);
    let checkin: RosterRow["checkin"] = null, missedCheckin = false;
    if (c.program_start && week >= 1) {
      const { open } = currentWindow(c.program_start);
      const lastClosed = [week, week - 1].find((x) => x >= 1 && new Date() >= windowFor(c.program_start!, x).closes) ?? null;
      const wk = open?.week ?? lastClosed;
      if (wk) {
        const k = mine.find((x) => x.week_number === wk);
        const replied = k && (Array.isArray(k.checkin_replies) ? k.checkin_replies[0]?.sent_at : (k.checkin_replies as { sent_at?: string } | null)?.sent_at);
        checkin = { week: wk, id: k?.id ?? null, state: k ? (replied ? "replied" : "needs-reply") : open?.week === wk ? "open" : "missed" };
      }
      // Missed: the most recent closed check-in isn't there.
      missedCheckin = !!lastClosed && !mine.some((x) => x.week_number === lastClosed);
    }

    // Workouts: last finished program week.
    let lastWorkoutWeek: RosterRow["lastWorkoutWeek"] = null;
    const tweek = c.program_start ? trainingWeek(c.program_start, today) : 0;
    const lw = tweek - 1, pweek = programWeekOf(lw, c.workout_start_week);
    if (c.program_start && pweek >= 1) {
      const planned = plannedFor(c.workout_program ?? "sltp", pweek, c.strength_days_per_week);
      const done = sessions.filter((s) => s.client_id === c.id && s.program_week === lw).length;
      lastWorkoutWeek = { week: lw, planned, done };
    }

    const lastSeen = seen.get(c.id) ?? null;
    const hoursSinceSeen = lastSeen ? Math.round((now - Date.parse(lastSeen)) / 3_600_000) : null;
    const week7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const weighed = new Set(w.map((x) => x.log_date));
    const weighins: SeenWeek = { lastDate: latest?.log_date ?? null, days: Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, seen: weighed.has(date) }; }) };
    const latestCheckin = mine.filter((x) => x.submitted_at).sort((a, b) => b.submitted_at!.localeCompare(a.submitted_at!))[0] ?? null;
    const daysSinceWeigh = latest ? Math.round((Date.parse(today) - Date.parse(latest.log_date)) / 86_400_000) : null;
    const active = week >= 1;
    const row: RosterRow = {
      id: c.id, start: c.program_start, name, first: name.split(" ")[0], email: c.email, avatar: c.avatar_path, status: c.status, week,
      weight: latest ? Number(latest.weight_lbs) : null, weighedOn: latest?.log_date ?? null, daysSinceWeigh, weightChange14,
      goalWeight: c.goal_weight_lbs != null ? Number(c.goal_weight_lbs) : null,
      stepsAvg: st.length ? Math.round(avg(st.map((x) => x.steps!))!) : null, stepsDays: st.length,
      kcalYesterday: byDay.has(yesterday) ? Math.round(byDay.get(yesterday)!.kcal) : null,
      kcalAvg: logged.length ? Math.round(avg(logged.map((d) => byDay.get(d)!.kcal))!) : null,
      kcalTarget: t?.calorie_target ?? null,
      proteinAvg: logged.length ? Math.round(avg(logged.map((d) => byDay.get(d)!.protein))!) : null,
      proteinTarget: t?.protein_g ?? DAILY_TARGETS.protein_g,
      foodDays7: logged.length, waterAvg: wa.length ? Math.round(avg(wa.map((x) => x.oz))!) : null,
      blueprint: bpOf.get(c.id) ?? "not-started",
      checkin, missedCheckin, noFoodYesterday: active && !byDay.has(yesterday) && !(bad.get(c.id) ?? []).includes(week),
      lastWorkoutWeek, missedWorkouts: !!lastWorkoutWeek && lastWorkoutWeek.planned > 0 && lastWorkoutWeek.done < lastWorkoutWeek.planned && !(bad.get(c.id) ?? []).includes(week - 1),
      badWeek: week >= 1 && (bad.get(c.id) ?? []).includes(week), badUsed: (bad.get(c.id) ?? []).length,
      lastSeen, hoursSinceSeen, notSeen48: hoursSinceSeen === null || hoursSinceSeen >= 48,
      cpsWeek: (cps ?? []).find((x) => x.client_id === c.id)?.this_week ?? 0,
      flags: ((mine[0]?.flags as string[] | null) ?? []),
      seen: seenWeeks.get(c.id) ?? null,
      weightWeek: week7.map((date) => { const x = w.find((r) => r.log_date === date); return { date, value: x ? Number(x.weight_lbs) : null }; }),
      stepsWeek: week7.map((date) => ({ date, value: steps.find((x) => x.client_id === c.id && x.day === date)?.steps ?? null })),
      foodWeek: week7.map((date) => { const f = byDay.get(date); return f ? { date, kcal: Math.round(f.kcal), protein: Math.round(f.protein), fiber: Math.round(f.fiber), potassium: Math.round(f.potassium) } : { date, kcal: null, protein: 0, fiber: 0, potassium: 0 }; }),
      stepGoal: c.step_goal ?? 10000,
      targets: { kcal: t?.calorie_target ?? null, protein: t?.protein_g ?? DAILY_TARGETS.protein_g, fiber: t?.fiber_g ?? DAILY_TARGETS.fiber_g, potassium: t?.potassium_mg ?? DAILY_TARGETS.potassium_mg },
      weighins, weighins7: weighins.days.filter((x) => x.seen).length,
      lastCheckin: latestCheckin ? { week: latestCheckin.week_number, at: latestCheckin.submitted_at!, id: latestCheckin.id } : null,
      heardAt: heard.get(c.id) ?? null, reachedAt: reached.get(c.id) ?? null, phone: phoneOf.get(c.id) ?? null,
    };
    return row;
  });
}

/** Last time each client used the app: the app's own record, or her last sign-in, whichever is later. */
async function lastSeenMap() {
  const out = new Map<string, string>();
  try {
    const db = adminClient();
    // December 13: sign-ins and the app's own record at the same time.
    const [{ data }, { data: seen, error }] = await Promise.all([
      db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      db.from("profiles").select("id, last_seen_at").not("last_seen_at", "is", null),
    ]);
    for (const u of data?.users ?? []) if (u.last_sign_in_at) out.set(u.id, u.last_sign_in_at);
    for (let page = 2; page <= 10 && (data?.users?.length ?? 0) >= 1000; page++) {
      const { data: more } = await db.auth.admin.listUsers({ page, perPage: 1000 });
      for (const u of more?.users ?? []) if (u.last_sign_in_at) out.set(u.id, u.last_sign_in_at);
      if ((more?.users?.length ?? 0) < 1000) break;
    }
    if (!error) for (const s of seen ?? []) { const was = out.get(s.id); if (!was || s.last_seen_at > was) out.set(s.id, s.last_seen_at); }
  } catch { /* no service key locally */ }
  return out;
}
