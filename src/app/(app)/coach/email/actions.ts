"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

async function coachDb() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role, email").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") throw new Error("Coach only");
  return supabase;
}
const tagList = (x: unknown) => (Array.isArray(x) ? x.map(String).map((t) => t.trim()).filter(Boolean).slice(0, 50) : []);

export type Draft = { id?: string; subject: string; preheader: string; body: string; include_tags: string[]; exclude_tags: string[] };

/** December 14: save an email (new or changes). Only drafts and scheduled ones can change. */
export async function saveBroadcast(d: Draft) {
  const db = await coachDb();
  const row = { subject: d.subject.trim().slice(0, 300), preheader: d.preheader.trim().slice(0, 300) || null, body: d.body.slice(0, 100_000),
    include_tags: tagList(d.include_tags), exclude_tags: tagList(d.exclude_tags), updated_at: new Date().toISOString() };
  if (d.id) {
    const { error } = await db.from("email_broadcasts").update(row).eq("id", d.id).in("status", ["draft", "scheduled", "failed"]);
    if (error) return { error: error.message };
    revalidatePath("/coach/training");
    return { id: d.id };
  }
  const { data, error } = await db.from("email_broadcasts").insert(row).select("id").single();
  if (error) return { error: error.message };
  revalidatePath("/coach/training");
  return { id: data.id as string };
}

export async function audienceCount(include: string[], exclude: string[]) {
  const db = await coachDb();
  const { data } = await db.rpc("audience_count", { inc: tagList(include), exc: tagList(exclude) });
  return Number(data ?? 0);
}

/** Schedule for a time (Los Angeles), or back to a draft with null. */
export async function scheduleBroadcast(id: string, at: string | null) {
  const db = await coachDb();
  if (at && !(Date.parse(at) > Date.now())) return { error: "Pick a time in the future." };
  const { error } = await db.from("email_broadcasts").update(at ? { status: "scheduled", send_at: at } : { status: "draft", send_at: null }).eq("id", id).in("status", ["draft", "scheduled", "failed"]);
  revalidatePath("/coach/training");
  return error ? { error: error.message } : { ok: true };
}

export async function deleteBroadcast(id: string) {
  const db = await coachDb();
  await db.from("email_broadcasts").delete().eq("id", id).in("status", ["draft", "scheduled", "failed"]);
  revalidatePath("/coach/training");
}

/** Copy any email (sent ones too) as a new draft. */
export async function duplicateBroadcast(id: string) {
  const db = await coachDb();
  const { data: b } = await db.from("email_broadcasts").select("subject, preheader, body, include_tags, exclude_tags").eq("id", id).single();
  if (!b) return { error: "Not found" };
  const { data, error } = await db.from("email_broadcasts").insert({ ...b, subject: `${b.subject} (copy)` }).select("id").single();
  revalidatePath("/coach/training");
  return error ? { error: error.message } : { id: data.id as string };
}

export async function saveEmailSettings(s: { from_name: string; from: string; reply_to: string; postal: string; track_clicks?: boolean }) {
  await coachDb();
  const db = adminClient(); // app_config is server-only
  if (s.from && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.from.trim())) return { error: "The From address doesn't look right." };
  if (s.reply_to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.reply_to.trim())) return { error: "The reply-to address doesn't look right." };
  const rows = [["email_from_name", s.from_name], ["email_from", s.from], ["email_reply_to", s.reply_to], ["email_postal", s.postal], ["email_track_clicks", s.track_clicks ? "1" : "0"]].map(([key, value]) => ({ key, value: value.trim() }));
  const { error } = await db.from("app_config").upsert(rows);
  revalidatePath("/coach/training");
  return error ? { error: error.message } : { ok: true };
}
