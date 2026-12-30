/**
 * December 30 (Michael): the Blinking Method for buyers (Product Stack Brief, doc 40).
 * Day 0 opens the moment she gets access. Each later day opens at 6pm her time the evening before, so she watches
 * it at night and does it the next morning. Days open by date, never by finishing the day before.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { zonedInstant } from "./checkin";
import { todayIn } from "./program";

export const CHALLENGE_SLUG = "blinking-method";
export const CHALLENGE_DAYS = 7;
export const UNLOCK_HOUR = 18;                 // 6pm, the evening before
export const DRIVEN_NUMBER = "562 650 7530";
export const DRIVEN_SMS = "sms:5626507530?&body=DRIVEN";
export const KICKOFF = "Tuesdays at 5:30pm PT";

export type LtoProduct = { id: string; slug: string; name: string; role: "front" | "bump" | "bonus"; blurb: string | null };
export type LtoItem = {
  id: string; product_id: string; position: number; section: string | null; title: string; kind: "video" | "audio" | "recipe" | "sheet" | "text";
  code: string | null; recipe_id: number | null; unlock_day: number | null; body: string | null; action: string | null; question: string | null;
};
export type LtoDay = { day: number; sleep_score: number | null; reply: string | null; reply_photo: string | null; replied_at: string | null };

const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

/** When day N opens: Day 0 at the start; Day N (1–7) at 6pm on the calendar day before it, her time. */
export function opensAt(day: number, startedAt: string, tz: string): Date {
  const start = new Date(startedAt);
  if (day <= 0) return start;
  const at = zonedInstant(addDays(todayIn(tz, start), day - 1), UNLOCK_HOUR, tz);
  return at < start ? start : at;
}

/** The newest day that's open right now (0–7). */
export function openDay(startedAt: string, tz: string, now = new Date()): number {
  let d = 0;
  for (let n = 1; n <= CHALLENGE_DAYS; n++) if (opensAt(n, startedAt, tz) <= now) d = n;
  return d;
}

/** "Tonight at 6pm", "Tomorrow at 6pm" or "Thu at 6pm", for the next day that isn't open yet. */
export function whenLabel(at: Date, tz: string, now = new Date()): string {
  const day = todayIn(tz, at), today = todayIn(tz, now);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at).replace(":00", "").replace(" ", "").toLowerCase();
  if (day === today) return `Tonight at ${time}`;
  if (day === addDays(today, 1)) return `Tomorrow at ${time}`;
  return `${new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at)} at ${time}`;
}

/** Everything she has: her products (front end first) with their items, and her days of the front end. */
export async function loadChallenge(supabase: SupabaseClient, userId: string) {
  const { data: access } = await supabase.from("lto_access").select("product_id, started_at").eq("user_id", userId);
  const ids = (access ?? []).map((a) => a.product_id as string);
  if (!ids.length) return null;
  const [{ data: products }, { data: items }] = await Promise.all([
    supabase.from("lto_products").select("id, slug, name, role, blurb, position").in("id", ids).order("position"),
    supabase.from("lto_items").select("id, product_id, position, section, title, kind, code, recipe_id, unlock_day, body, action, question").in("product_id", ids).order("position"),
  ]);
  const ps = ((products ?? []) as (LtoProduct & { position: number })[]).sort((a, b) => (a.role === "front" ? -1 : 0) - (b.role === "front" ? -1 : 0) || a.position - b.position);
  const front = ps.find((p) => p.role === "front") ?? null;
  const started = front ? (access ?? []).find((a) => a.product_id === front.id)?.started_at as string : null;
  const { data: days } = front ? await supabase.from("lto_days").select("day, sleep_score, reply, reply_photo, replied_at").eq("user_id", userId).eq("product_id", front.id) : { data: [] };
  return { products: ps, items: (items ?? []) as LtoItem[], front, startedAt: started, days: (days ?? []) as LtoDay[] };
}
