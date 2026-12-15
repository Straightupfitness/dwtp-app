"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { unsubscribe } from "@/lib/email";

async function coachDb() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") throw new Error("Coach only");
  return supabase;
}
const back = (id: string) => revalidatePath(`/coach/contacts/${id}`);

/** December 14: her name and phone on the card (her email is what links everything, so it isn't changed here). */
export async function saveContact(id: string, f: { first: string; last: string; phone: string }) {
  const db = await coachDb();
  const { error } = await db.from("contacts").update({ first_name: f.first.trim() || null, last_name: f.last.trim() || null, phone: f.phone.trim() || null, updated_at: new Date().toISOString() }).eq("id", id);
  back(id);
  return error ? { error: error.message } : { ok: true };
}

export async function setTags(id: string, tags: string[]) {
  const db = await coachDb();
  const clean = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 100);
  const { error } = await db.from("contacts").update({ tags: clean, updated_at: new Date().toISOString() }).eq("id", id);
  back(id);
  return error ? { error: error.message } : { ok: true };
}

/** Put her in the Leads tab (the same card). */
export async function makeLead(id: string) {
  const db = await coachDb();
  const { data: c } = await db.from("contacts").select("email, first_name, last_name, phone").eq("id", id).single();
  if (!c) return { error: "Not found" };
  const { error } = await db.from("leads").insert({ contact_id: id, email: c.email, first_name: c.first_name ?? "", last_name: c.last_name ?? "", phone: c.phone, source: "manual", lead_source: "Email list" });
  back(id);
  revalidatePath("/coach/leads");
  return error ? { error: error.message } : { ok: true };
}

export async function unsubscribeContact(id: string) {
  await coachDb();
  await unsubscribe(id, "manual");
  back(id);
  return { ok: true };
}

/** Only when she asked to be back on the list. */
export async function resubscribeContact(id: string) {
  const db = await coachDb();
  const { error } = await db.from("contacts").update({ subscribed: true, unsub_reason: null, unsub_at: null, updated_at: new Date().toISOString() }).eq("id", id);
  back(id);
  return error ? { error: error.message } : { ok: true };
}
