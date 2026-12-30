"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { loadChallenge, openDay } from "@/lib/challenge";
import { coachIds, notifyLater } from "@/lib/notify";

/** Her challenge, the open day and her time zone; refuses a day that isn't open yet. */
async function openChallenge(day: number) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");
  const [c, { data: me }] = await Promise.all([loadChallenge(supabase, user.id), supabase.from("profiles").select("full_name, timezone").eq("id", user.id).single()]);
  if (!c?.front || !c.startedAt) throw new Error("No challenge on this account");
  const tz = (me?.timezone as string | null) ?? "America/Los_Angeles";
  if (day < 0 || day > openDay(c.startedAt, tz)) throw new Error("That day isn't open yet");
  return { supabase, user, c, name: (me?.full_name as string | null) ?? null };
}

/** This morning's sleep score, 1–10 (tap again to change it). */
export async function saveSleepScore(day: number, score: number) {
  if (!Number.isInteger(score) || score < 1 || score > 10) return { error: "Pick a number from 1 to 10." };
  try {
    const { supabase, user, c } = await openChallenge(day);
    const { error } = await supabase.from("lto_days").upsert({ user_id: user.id, product_id: c.front!.id, day, sleep_score: score, scored_at: new Date().toISOString() }, { onConflict: "user_id,product_id,day" });
    if (error) return { error: error.message };
  } catch (e) { return { error: (e as Error).message }; }
  revalidatePath("/challenge");
  return { ok: true };
}

/**
 * Her answer to the day's question. It's kept with the day (for Michael's morning review) and posted in her chat
 * with him, so he reads it in his Inbox and can answer there (text, voice or video).
 */
export async function sendDayReply(day: number, text: string, photoPath: string | null) {
  const body = text.trim();
  if (!body && !photoPath) return { error: "Write your answer first." };
  try {
    const { supabase, user, c, name } = await openChallenge(day);
    if (photoPath && !photoPath.startsWith(`chat/${user.id}/`)) return { error: "That photo didn't upload. Try again." };
    const q = c.items.filter((i) => i.product_id === c.front!.id && i.unlock_day === day && i.question).at(-1)?.question;
    const { error } = await supabase.from("lto_days").upsert({ user_id: user.id, product_id: c.front!.id, day, reply: body || null, reply_photo: photoPath, replied_at: new Date().toISOString() }, { onConflict: "user_id,product_id,day" });
    if (error) return { error: error.message };
    const head = `Day ${day} reply${q ? ` · ${q}` : ""}`;
    const { error: mErr } = await supabase.from("messages").insert({
      client_id: user.id, sender_id: user.id, body: `${head}\n\n${body || "(photo)"}`, attachment_path: photoPath, attachment_kind: photoPath ? "image" : null,
    });
    if (mErr) console.error("challenge reply: chat post failed", mErr.message);
    notifyLater(coachIds(), {
      title: `${name ?? "A buyer"} · Day ${day} reply`, body: (body || "Sent a photo").slice(0, 120), url: `/coach/inbox/${user.id}`,
      email: { subject: `${name?.trim() || "A buyer"} sent you her Day ${day} reply`, text: `${q ? `${q}\n\n` : ""}${body || "(She sent a photo.)"}`, fallback: true, greet: false },
    });
  } catch (e) { return { error: (e as Error).message }; }
  revalidatePath("/challenge");
  return { ok: true };
}
