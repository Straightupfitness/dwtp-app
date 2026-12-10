import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/program";
import { DAILY_TARGETS, breakdown, type FoodItem } from "@/lib/food";
import MacroBreakdown from "@/components/MacroBreakdown";
import MealLogger, { type GoTo } from "./MealLogger";
import FoodRules from "./FoodRules";
import { loadFoodRules, loadMyFoods } from "@/lib/my-foods";
import DeleteMeal from "./DeleteMeal";
import EditMeal from "./EditMeal";
import Link from "next/link";
import { CopyMeal, CopyMealTo, FavoriteMeal } from "./MealButtons";
import AddMealPhoto from "./AddMealPhoto";
import CopyFromDay from "./CopyFromDay";
import FoodHistory, { RANGES } from "./FoodHistory";
import Fold from "@/components/Fold";
import OpenOnHash from "@/components/OpenOnHash";
import { Suspense } from "react";

const display = "font-[family-name:var(--font-display)] uppercase";
const SLOT_LABEL: Record<string, string> = { meal_1: "Meal 1", meal_2: "Meal 2", meal_3: "Meal 3", other: "Other" };
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const MAX_BACK = 366; // days she can look back (and log, edit, copy): November 2, as far back as she needs

function Mini({ label, value, target, unit, fmt }: { label: string; value: number; target: number; unit: string; fmt?: (n: number) => string }) {
  const f = fmt ?? ((n: number) => String(Math.round(n)));
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[11px] uppercase tracking-[0.08em] text-dim">{label}</p>
      <p className="text-[15px] font-semibold">{f(value)}<span className="font-normal text-dim"> / {f(target)} {unit}</span></p>
      <div className="h-1 rounded-full bg-[#262626]"><div className="h-1 rounded-full bg-gold" style={{ width: `${Math.min(100, Math.round((value / target) * 100))}%` }} /></div>
    </div>
  );
}

export default async function FoodPage({ searchParams }: { searchParams: Promise<{ d?: string; r?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("timezone").eq("id", user!.id).single();
  const tz = profile?.timezone ?? "America/Los_Angeles";
  const today = todayIn(tz);
  // Previous days (October 29): /food?d=2026-10-27. Today unless she picked a day in the last 62.
  const sp = await searchParams;
  const asked = sp.d;
  const r = Number(sp.r);
  const range = (RANGES as readonly number[]).includes(r) ? r : 14;
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < today && asked >= addDays(today, -MAX_BACK) ? asked : today;
  const isToday = day === today;
  const prev = addDays(day, -1);

  const [{ data: rows }, { data: target }, { data: saved }, myFoods, foodRules, { data: pics }] = await Promise.all([
    // The day before through the day after (UTC), then her own time zone picks the day.
    supabase.from("food_logs").select("id, eaten_at, meal_slot, source, items, calories, protein_g, fiber_g, potassium_mg, photo_path, note")
      .eq("client_id", user!.id).gte("eaten_at", addDays(day, -2) + "T00:00:00Z").lt("eaten_at", addDays(day, 2) + "T00:00:00Z").order("eaten_at"),
    supabase.from("nutrition_targets").select("calorie_target, protein_g").eq("client_id", user!.id).maybeSingle(),
    supabase.from("saved_meals").select("id, name, items, last_used_at").eq("client_id", user!.id).order("last_used_at", { ascending: false, nullsFirst: false }).limit(150),
    loadMyFoods(supabase, user!.id),
    loadFoodRules(supabase, user!.id),
    // November 20: her meals with a picture, so each favorite can show the photo from the last time she logged it.
    supabase.from("food_logs").select("items, photo_path").eq("client_id", user!.id).not("photo_path", "is", null).order("eaten_at", { ascending: false }).limit(400),
  ]);
  const meals = (rows ?? []).filter((r) => todayIn(tz, new Date(r.eaten_at)) === day);
  const dayName = isToday ? "Today" : day === addDays(today, -1) ? "Yesterday"
    : new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  const foods = (m: { items: unknown }) => (m.items as FoodItem[]).map((i) => i.name).join(", ");
  const sum = meals.reduce((t, m) => ({
    calories: t.calories + (m.calories ?? 0), protein: t.protein + Number(m.protein_g ?? 0),
    fiber: t.fiber + Number(m.fiber_g ?? 0), potassium: t.potassium + (m.potassium_mg ?? 0),
  }), { calories: 0, protein: 0, fiber: 0, potassium: 0 });

  const photoUrls = new Map<string, string>();
  // A favorite's picture: the latest meal with a photo that has the same foods (same names, in any amount).
  const foodsKey = (items: unknown) => ((items as FoodItem[] | null) ?? []).map((i) => i.name.trim().toLowerCase()).sort().join("|");
  const picByFoods = new Map<string, string>();
  for (const p of pics ?? []) { const key = foodsKey(p.items); if (key && !picByFoods.has(key)) picByFoods.set(key, p.photo_path as string); }
  const favPic = new Map((saved ?? []).map((g) => [g.id, picByFoods.get(foodsKey(g.items)) ?? null]));
  const paths = [...new Set([...meals.map((m) => m.photo_path), ...favPic.values()].filter(Boolean) as string[])];
  if (paths.length) {
    const { data: signed } = await supabase.storage.from("food-photos").createSignedUrls(paths, 3600);
    signed?.forEach((s) => s.path && s.signedUrl && photoUrls.set(s.path, s.signedUrl));
  }
  const used = new Set(meals.map((m) => m.meal_slot));
  const nextSlot = (["meal_1", "meal_2", "meal_3"] as const).find((s) => !used.has(s)) ?? "other";
  const kcalTarget = target?.calorie_target ?? null;
  const time = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

  return (
    <section className="space-y-3.5">
      <header>
        <p className="text-[11px] uppercase tracking-[0.15em] text-accent">{isToday ? "What are you eating?" : "Look back, fix or copy"}</p>
        <h1 className={`${display} mt-1 text-[30px] font-semibold`}>{isToday ? "Today\u2019s food" : dayName}</h1>
      </header>

      {/* Day by day: back to any of the last 62 days. */}
      <nav className="flex items-center gap-2" aria-label="Pick a day">
        {day > addDays(today, -MAX_BACK)
          ? <Link href={`/food?d=${prev}`} className="flex min-h-11 items-center gap-1 rounded-xl border border-border px-3 text-[14px]"><Chev left />{prev === addDays(today, -1) ? "Yesterday" : "Day before"}</Link>
          : <span className="min-h-11 flex-1" />}
        <span className="flex-1 text-center text-[13px] text-dim">{isToday ? new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : ""}</span>
        {!isToday && <Link href={addDays(day, 1) === today ? "/food" : `/food?d=${addDays(day, 1)}`} className="flex min-h-11 items-center gap-1 rounded-xl border border-border px-3 text-[14px]">{addDays(day, 1) === today ? "Today" : "Next day"}<Chev /></Link>}
      </nav>

      <div className="space-y-3.5 rounded-[18px] border border-border bg-card p-4">
        <div className="flex items-end justify-between">
          <p className={`${display} text-[40px] leading-none`}>{Math.round(sum.calories).toLocaleString()}
            <span className="text-base text-dim">{kcalTarget ? ` / ${kcalTarget.toLocaleString()} kcal` : " kcal"}</span></p>
          {kcalTarget && <p className="text-[13px] text-[#a8a8a8]">{Math.max(0, kcalTarget - Math.round(sum.calories))} left</p>}
        </div>
        {kcalTarget
          ? <div className="h-2 rounded-full bg-[#262626]"><div className="h-2 rounded-full bg-accent" style={{ width: `${Math.min(100, Math.round((sum.calories / kcalTarget) * 100))}%` }} /></div>
          : <p className="text-xs text-dim">Michael sets your calorie target after 14 days of logging.</p>}
        <div className="grid grid-cols-3 gap-3">
          <Mini label="Protein" value={sum.protein} target={target?.protein_g ?? DAILY_TARGETS.protein_g} unit="g" />
          <Mini label="Fiber" value={sum.fiber} target={DAILY_TARGETS.fiber_g} unit="g" />
          <Mini label="Potassium" value={sum.potassium} target={DAILY_TARGETS.potassium_mg} unit="mg" fmt={k} />
        </div>
        <MacroBreakdown b={breakdown(meals.flatMap((m) => (m.items as FoodItem[] | null) ?? []))} />
      </div>

      <MealLogger key={day} day={day} isToday={isToday} userId={user!.id} defaultSlot={nextSlot} myFoods={myFoods} goTos={(saved ?? []).map((g) => ({ id: g.id, name: g.name, items: g.items as FoodItem[], photo: favPic.get(g.id) ? photoUrls.get(favPic.get(g.id)!) ?? null : null })) as GoTo[]} />
      {/* November 26 (Michael): her 3 go-to meals, the heart of the food side, and what they cost. */}
      <Link href="/food/go-to" className="flex min-h-12 items-center gap-2.5 rounded-2xl border border-accent/50 bg-card px-3.5">
        <span className="text-[18px]" aria-hidden="true">🍽️</span>
        <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold">My 3 go-to meals</span><span className="block truncate text-[12px] text-dim">Plan them, get your shopping list, and see how much it costs</span></span>
        <span className="text-dim" aria-hidden="true">›</span>
      </Link>
      <div className="space-y-2.5">
        {meals.map((m) => (
          <article key={m.id} className="flex gap-3 rounded-2xl border border-border bg-card p-2.5">
            {m.photo_path && photoUrls.get(m.photo_path) ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL
              <img src={photoUrls.get(m.photo_path)} alt="" className="size-[72px] shrink-0 rounded-xl object-cover" />
            ) : (
              <AddMealPhoto id={m.id} icon={m.source === "voice"
                ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>} />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-accent">{SLOT_LABEL[m.meal_slot ?? "other"]} · {time(m.eaten_at)}</p>
                <p className="shrink-0 text-[13px] font-semibold">{m.calories} kcal</p>
              </div>
              <p className="mt-1 text-sm leading-snug">{foods(m)}</p>
              {m.note && <p className="mt-1 whitespace-pre-line rounded-lg bg-bg/60 px-2 py-1 text-[13px] italic leading-snug text-[#cfcfcf]">💬 {m.note}</p>}
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#a8a8a8]">{mealLine(m.items as FoodItem[], Number(m.protein_g), Number(m.fiber_g))}</p>
                <span className="flex flex-wrap items-center justify-end gap-x-2">
                  {!isToday && <CopyMeal id={m.id} toDay={today} />}
                  <CopyMealTo id={m.id} today={today} from={day} />
                  <FavoriteMeal id={m.id} suggest={(m.items as FoodItem[])[0]?.name.slice(0, 40) ?? ""} />
                  <EditMeal meal={{ id: m.id, items: m.items as FoodItem[], slot: (m.meal_slot ?? "other") as "meal_1" | "meal_2" | "meal_3" | "other", eatenAt: m.eaten_at, photoUrl: m.photo_path ? photoUrls.get(m.photo_path) ?? null : null, note: m.note ?? null }} />
                  <DeleteMeal id={m.id} />
                </span>
              </div>
            </div>
          </article>
        ))}
        {isToday && (["meal_1", "meal_2", "meal_3"] as const).filter((s) => !used.has(s)).map((s) => (
          <div key={s} className="flex items-center gap-3 rounded-2xl border border-dashed border-[#2f2f2f] p-3.5">
            <p className="text-[11px] uppercase tracking-[0.12em] text-dim">{SLOT_LABEL[s]}</p>
            <p className="text-[13px] text-dim">Not logged yet. Aim for 40 g+ protein.</p>
          </div>
        ))}
        {!isToday && !meals.length && <p className="rounded-2xl border border-dashed border-[#2f2f2f] p-4 text-center text-[13px] text-dim">Nothing logged this day. Add it above.</p>}
      </div>

      {/* November 11: copy from any day, not only yesterday. */}
      <CopyFromDay toDay={day} today={today} />

      {/* November 23 (Michael): her food rules and the recipes, folded together under the meals. */}
      <Fold id="rules" variant="card" title="Rules and Recipes" sub="What you never eat, and recipes to cook and log in a tap">
        <FoodRules initial={foodRules} />
        <Link href="/food/recipes" className="flex min-h-12 items-center gap-2 rounded-2xl border border-border bg-card px-3.5">
          <span className="text-[14px] font-semibold">📖 Recipes</span>
          <span className="min-w-0 flex-1 truncate text-[12px] text-dim">Michael&apos;s recipes and 2,000+ more</span>
          <span className="text-dim" aria-hidden="true">›</span>
        </Link>
      </Fold>
      <OpenOnHash ids={["rules"]} />

      <Suspense fallback={<div className="h-14 animate-pulse rounded-[18px] border border-border bg-card" />}>
        <FoodHistory userId={user!.id} range={range} day={isToday ? null : day} open={!!sp.r} />
      </Suspense>
    </section>
  );
}

/** "42 g protein · 18 g fat · 30 g carbs · 9 g fiber" (fat and carbs once the meal has them, December 10). */
function mealLine(items: FoodItem[] | null, protein: number, fiber: number) {
  const b = breakdown(items ?? []);
  const fc = b.withFats ? ` · ${Math.round(b.fat)} g fat · ${Math.round(b.carbs)} g carbs` : "";
  return `${Math.round(protein)} g protein${fc} · ${Math.round(fiber)} g fiber`;
}

function Chev({ left = false }: { left?: boolean }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{left ? <path d="M15 6l-6 6 6 6" /> : <path d="M9 6l6 6-6 6" />}</svg>;
}
