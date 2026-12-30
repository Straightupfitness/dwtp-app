"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

async function coachOnly() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").maybeSingle();
  if (me?.role !== "coach") throw new Error("Only Michael can do this");
  return supabase;
}
const done = () => { revalidatePath("/coach/training"); return { ok: true as const }; };

/** Give someone a low-ticket product by hand (an existing app account, found by email). Day 0 starts now. */
export async function grantAccess(_: unknown, form: FormData) {
  try {
    await coachOnly();
    const email = String(form.get("email") ?? "").trim().toLowerCase(), product = String(form.get("product") ?? "");
    if (!email || !product) return { error: "Pick a product and type her email." };
    const db = adminClient();
    const { data: p } = await db.from("profiles").select("id, role").ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`)).maybeSingle();
    if (!p) return { error: "No app account with that email. She gets one when she buys." };
    const { error } = await db.from("lto_access").upsert({ user_id: p.id, product_id: product }, { onConflict: "user_id,product_id", ignoreDuplicates: true });
    if (error) return { error: error.message };
  } catch (e) { return { error: (e as Error).message }; }
  return done();
}

export async function removeAccess(userId: string, productId: string) {
  await coachOnly();
  await adminClient().from("lto_access").delete().eq("user_id", userId).eq("product_id", productId);
  return done();
}

/** Start her week over: Day 0 is now (for testing, or a buyer who wants to begin again). */
export async function restartWeek(userId: string, productId: string) {
  await coachOnly();
  await adminClient().from("lto_access").update({ started_at: new Date().toISOString() }).eq("user_id", userId).eq("product_id", productId);
  return done();
}

/** Which checkout page gives which low-ticket product (the $27 page gives the Blinking Method). */
export async function setOfferProduct(linkId: string, productId: string) {
  const supabase = await coachOnly();
  const { error } = await supabase.from("checkout_links").update({ lto_product_id: productId || null }).eq("id", linkId);
  if (error) return { error: error.message };
  return done();
}

export async function setKickoffUrl(_: unknown, form: FormData) {
  try {
    const supabase = await coachOnly();
    const url = String(form.get("url") ?? "").trim();
    if (url && !/^https:\/\//.test(url)) return { error: "Paste the full Zoom link (starting with https://)." };
    const { error } = url
      ? await supabase.from("program_settings").upsert({ key: "kickoff_zoom_url", value: url }, { onConflict: "key" })
      : await supabase.from("program_settings").delete().eq("key", "kickoff_zoom_url");
    if (error) return { error: error.message };
  } catch (e) { return { error: (e as Error).message }; }
  return done();
}
