"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { loadProgram } from "@/lib/circles";
import { closeOutRings } from "@/lib/progress";

async function coach() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") throw new Error("Coach only");
  return { supabase, coachId: user!.id };
}
const num = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === "" ? null : Number(v));
const str = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === "" ? null : String(v).trim());

export async function updateClient(clientId: string, form: FormData) {
  const { supabase, coachId } = await coach();
  const start = str(form.get("program_start"));
  if (start && new Date(start + "T00:00:00Z").getUTCDay() !== 1) return { error: "The program always starts on a Monday." };
  // Email: her sign-in address too, so change it in her login first.
  // November 15: her details, her targets and her program are separate forms now, so only fields that came in change.
  const has = (k: string) => form.has(k);
  const email = has("email") ? str(form.get("email"))?.toLowerCase() ?? null : null;
  const { data: before } = await supabase.from("profiles").select("email").eq("id", clientId).single();
  if (email && email !== before?.email) {
    if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "That email doesn't look right." };
    const { adminClient, safeError } = await import("@/lib/supabase/admin");
    const { error: authErr } = await adminClient().auth.admin.updateUserById(clientId, { email, email_confirm: true });
    if (authErr) return { error: /already|registered|exists/i.test(authErr.message) ? "Another account already uses that email." : `Couldn't change her email: ${safeError(authErr)}` };
  }
  const patch: Record<string, unknown> = {};
  if (email) patch.email = email;
  for (const k of ["phone", "full_name", "plan", "wake_time", "bedtime", "coach_notes"]) if (has(k)) patch[k] = str(form.get(k));
  if (has("timezone")) patch.timezone = str(form.get("timezone")) ?? "America/Los_Angeles";
  if (has("status")) patch.status = str(form.get("status")) ?? "active";
  if (has("program_start")) patch.program_start = start;
  for (const k of ["start_weight_lbs", "goal_weight_lbs"]) if (has(k)) patch[k] = num(form.get(k));
  if (has("strength_days_per_week")) { const n = num(form.get("strength_days_per_week")); patch.strength_days_per_week = n === null ? null : Math.min(3, Math.max(1, Math.round(n))); }
  if (str(form.get("workout_program"))) { patch.workout_program = str(form.get("workout_program")); patch.workout_start_week = Math.max(1, Math.round(num(form.get("workout_start_week")) ?? 1)); }
  if (has("water_goal_oz")) patch.water_goal_oz = Math.round(num(form.get("water_goal_oz")) ?? 128);
  if (has("step_goal")) patch.step_goal = Math.round(num(form.get("step_goal")) ?? 10000);
  if (Object.keys(patch).length) {
    const { error } = await supabase.from("profiles").update(patch).eq("id", clientId);
    if (error) return { error: error.message };
  }
  // Birthday (November 2) on its own, so the rest saves even before the birthday column exists (0032).
  if (has("birthday")) await supabase.from("profiles").update({ birthday: str(form.get("birthday")) }).eq("id", clientId);
  const tKeys = ["maintenance_calories", "calorie_target", "protein_g", "fiber_g", "potassium_mg"].filter(has);
  if (tKeys.length) {
    const { error: e2 } = await supabase.from("nutrition_targets").upsert({
      client_id: clientId, ...Object.fromEntries(tKeys.map((k) => [k, num(form.get(k))])), set_by: coachId, updated_at: new Date().toISOString(),
    });
    if (e2) return { error: e2.message };
  }
  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath("/coach");
  return { ok: true, emailChanged: !!email && email !== before?.email };
}

export async function setFocus(clientId: string, circleIds: string[]) {
  const { supabase } = await coach();
  await supabase.from("client_focus_circles").delete().eq("client_id", clientId);
  if (circleIds.length) await supabase.from("client_focus_circles").insert(circleIds.map((circle_id) => ({ client_id: clientId, circle_id })));
  revalidatePath(`/coach/clients/${clientId}`);
}

/** Open the next ring of a circle for her now, ahead of her plan. */
export async function openNextRing(clientId: string, circleId: string) {
  const { supabase } = await coach();
  const state = await loadProgram(supabase, clientId);
  const c = state.circles.find((x) => x.id === circleId);
  const ring = c?.rings.find((r) => r.status === "upcoming" || r.status === "locked");
  if (!ring) return;
  await supabase.from("client_rings").upsert({ client_id: clientId, ring_id: ring.id, status: "open", opened_on: state.today, opened_early: true },
    { onConflict: "client_id,ring_id" });
  revalidatePath(`/coach/clients/${clientId}`);
}

/** Sign off a Hit item (a milestone from her check-ins). */
export async function signOff(clientId: string, itemId: string) {
  const { supabase, coachId } = await coach();
  const { data: profile } = await supabase.from("profiles").select("timezone").eq("id", clientId).single();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: profile?.timezone ?? "America/Los_Angeles" }).format(new Date());
  await supabase.from("client_items").upsert({ client_id: clientId, item_id: itemId, completed_on: today, signed_off_by: coachId },
    { onConflict: "client_id,item_id" });
  await closeOutRings(supabase, clientId);
  revalidatePath(`/coach/clients/${clientId}`);
}

/** Send (or re-send) her welcome email with a fresh one-tap link. */
export async function resendWelcome(clientId: string) {
  await coach();
  const { adminClient } = await import("@/lib/supabase/admin");
  const { sendWelcome } = await import("@/lib/invite");
  const { data: p } = await adminClient().from("profiles").select("email, full_name").eq("id", clientId).single();
  if (!p?.email) return { ok: false };
  return { ok: await sendWelcome(clientId, p.email, p.full_name) };
}

/** What she bought, how much she paid, and when it starts and expires (typed in by Michael). */
export async function addPurchase(clientId: string, form: FormData) {
  const { supabase } = await coach();
  const offer = str(form.get("offer"));
  if (!offer) return { error: "Say what she bought." };
  const { error } = await supabase.from("client_purchases").insert({
    client_id: clientId, offer, amount_paid: num(form.get("amount_paid")), purchased_on: str(form.get("purchased_on")),
    starts_on: str(form.get("starts_on")), expires_on: str(form.get("expires_on")), notes: str(form.get("notes")),
  });
  if (error) return { error: error.message };
  revalidatePath(`/coach/clients/${clientId}`);
  return { ok: true };
}

export async function deletePurchase(clientId: string, id: string) {
  const { supabase } = await coach();
  await supabase.from("client_purchases").delete().eq("id", id).eq("client_id", clientId);
  revalidatePath(`/coach/clients/${clientId}`);
}

/** A sign-in link for Michael to text her himself (October 31: for when email doesn't reach her). Good for 14 days. */
export async function signInLinkFor(clientId: string) {
  await coach();
  const { createInvite } = await import("@/lib/invite");
  const { adminClient } = await import("@/lib/supabase/admin");
  const { data: p } = await adminClient().from("profiles").select("full_name, phone").eq("id", clientId).single();
  return { link: await createInvite(clientId), first: (p?.full_name ?? "").split(" ")[0] || "", phone: (p?.phone as string | null) ?? null };
}

/** Her last 7 days of food, for the day pop-up on the client overview (November 3). */
export async function foodWeekFor(clientId: string) {
  const { supabase } = await coach();
  const { loadFoodWeek } = await import("@/lib/food-week");
  return loadFoodWeek(supabase, clientId);
}

/**
 * November 15: remove a client. She drops off his Clients list, gets no reminders, and can't open the app (she sees
 * "your program has ended"). Everything is kept; Restore brings her back as she was.
 */
export async function removeClient(clientId: string) {
  const { supabase } = await coach();
  const { error } = await supabase.from("profiles").update({ status: "cancelled" }).eq("id", clientId).eq("role", "client");
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}
/**
 * December 20 (Michael): a client who stops goes back to Leads, marked Source "Former client" (like the KPIs one).
 * If she was a lead before (same email or phone), that lead is reused; otherwise a new one is made. Then she's
 * removed from his clients (status "cancelled": off the list, no reminders, everything kept, Restore brings her back).
 */
export async function moveClientToLeads(clientId: string) {
  const { supabase } = await coach();
  const { data: p, error: e0 } = await supabase.from("profiles").select("full_name, email, phone, plan, program_start, role").eq("id", clientId).single();
  if (e0 || !p || p.role !== "client") return { error: e0?.message ?? "Client not found." };
  const [first, ...rest] = String(p.full_name ?? "").trim().split(/\s+/);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const was = [p.plan ? `plan: ${p.plan}` : null, p.program_start ? `started ${p.program_start}` : null].filter(Boolean).join(", ");
  const line = `Former client (moved from Clients ${today})${was ? `: ${was}` : ""}.`;
  const email = (p.email as string | null)?.trim().toLowerCase() || null;
  const digits = String(p.phone ?? "").replace(/\D/g, "").slice(-10);
  // Her old lead, if there is one.
  const { data: leads } = await supabase.from("leads").select("id, email, phone, notes, lead_source");
  const old = (leads ?? []).find((l) => (email && String(l.email ?? "").trim().toLowerCase() === email)
    || (digits.length === 10 && String(l.phone ?? "").replace(/\D/g, "").slice(-10) === digits));
  const now = new Date().toISOString();
  const { error: e1 } = old
    ? await supabase.from("leads").update({ lead_source: "Former client", notes: [line, old.notes].filter(Boolean).join("\n"), updated_at: now }).eq("id", old.id)
    : await supabase.from("leads").insert({ first_name: first ?? "", last_name: rest.join(" "), email, phone: p.phone ?? null, source: "manual", lead_source: "Former client", notes: line });
  if (e1) return { error: /does not exist|schema cache/i.test(e1.message) ? "Run the leads SQL files in Supabase first." : e1.message };
  const { error: e2 } = await supabase.from("profiles").update({ status: "cancelled" }).eq("id", clientId).eq("role", "client");
  if (e2) return { error: e2.message };
  revalidatePath("/", "layout");
  revalidatePath("/coach/leads");
  return { ok: true };
}
export async function restoreClient(clientId: string) {
  const { supabase } = await coach();
  const { error } = await supabase.from("profiles").update({ status: "active" }).eq("id", clientId).eq("role", "client");
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Delete her for good: her account, logs, check-ins, chat, photos and videos. Can't be undone. He types her first
 * name to confirm. Only for someone already removed.
 */
export async function deleteClientForever(clientId: string, typedName: string) {
  await coach();
  const { adminClient } = await import("@/lib/supabase/admin");
  const db = adminClient();
  const { data: p } = await db.from("profiles").select("full_name, role, status").eq("id", clientId).single();
  if (!p || p.role !== "client") return { error: "Client not found." };
  if (p.status !== "cancelled") return { error: "Remove her first, then delete." };
  const first = ((p.full_name as string | null) ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || typedName.trim().toLowerCase() !== first.toLowerCase()) return { error: `Type “${first}” to confirm.` };
  // Her files first (best effort), then the account; everything in the database that's hers goes with it.
  for (const [bucket, folder] of [["food-photos", clientId], ["checkin-videos", clientId], ["progress-photos", clientId], ["media", `chat/${clientId}`], ["media", clientId]] as const) {
    try {
      const { data: files } = await db.storage.from(bucket).list(folder, { limit: 1000 });
      const paths = (files ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`);
      if (paths.length) await db.storage.from(bucket).remove(paths);
    } catch {}
  }
  const { error } = await db.auth.admin.deleteUser(clientId);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** November 15: Michael sets which weekdays she trains (0 = Sunday … 6 = Saturday), same as she can in her Calendar. */
export async function setClientWorkoutDays(clientId: string, days: number[]) {
  const { supabase } = await coach();
  const clean = Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  const { error } = await supabase.from("profiles").update({ workout_days: clean }).eq("id", clientId);
  if (error) return { error: error.message };
  revalidatePath(`/coach/clients/${clientId}`);
  return { ok: true };
}

/**
 * November 15 (Claudia): Michael's day-by-day schedule. `map` = weekday → program day (Monday: Day 2 …). Also sets
 * her workout days to match. null clears it (back to Day 1, 2, 3… onto her own days).
 */
export async function setClientSchedule(clientId: string, map: Record<number, number> | null) {
  const { supabase } = await coach();
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(map ?? {})) { const wd = Number(k), d = Number(v); if (wd >= 0 && wd <= 6 && d >= 1) clean[String(wd)] = d; }
  const n = Object.keys(clean).length;
  const { error } = await supabase.from("profiles").update(n
    ? { workout_schedule: clean, workout_days: Object.keys(clean).map(Number).sort(), strength_days_per_week: Math.min(3, n) } // the column allows 1–3 (3 = every day of the program)
    : { workout_schedule: null }).eq("id", clientId);
  if (error) return { error: /workout_schedule/.test(error.message) ? "Run the workout schedule SQL file first." : "Couldn't save her week. Try again." };
  revalidatePath(`/coach/clients/${clientId}`);
  return { ok: true };
}
