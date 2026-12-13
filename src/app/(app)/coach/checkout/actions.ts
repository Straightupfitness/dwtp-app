"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function coachDb() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user?.id ?? "").single();
  if (me?.role !== "coach") throw new Error("Coach only");
  return supabase;
}
const RESERVED = new Set(["done", "thanks"]);
const slugify = (s: string) => s.toLowerCase().replace(/\$/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");

/** December 13: a new checkout page (one price per page). */
export async function createLink(_: unknown, form: FormData) {
  const db = await coachDb();
  const name = String(form.get("name") ?? "").trim();
  const kind = form.get("kind") === "monthly" ? "monthly" : "once";
  const amount = Math.round(Number(String(form.get("amount") ?? "").replace(/[$,\s]/g, "")) * 100);
  const paymentsRaw = String(form.get("payments") ?? "").trim();
  const payments = kind === "monthly" && paymentsRaw ? Number(paymentsRaw) : null;
  const slug = slugify(String(form.get("slug") ?? "").trim() || name);
  if (!name) return { error: "Give it a name." };
  if (!Number.isFinite(amount) || amount < 100) return { error: "Enter a price of at least $1." };
  if (payments !== null && (!Number.isInteger(payments) || payments < 2 || payments > 60)) return { error: "Number of payments: 2 to 60, or leave it empty for until she cancels." };
  if (slug.length < 3 || RESERVED.has(slug)) return { error: "Pick a different link ending." };
  const { error } = await db.from("checkout_links").insert({ name, kind, amount_cents: amount, payments, slug });
  if (error) return { error: /duplicate|unique/i.test(error.message) ? "That link ending is taken. Pick another." : error.message };
  revalidatePath("/coach/checkout");
  return { ok: slug };
}

export async function setActive(id: string, active: boolean) {
  const db = await coachDb();
  await db.from("checkout_links").update({ active }).eq("id", id);
  revalidatePath("/coach/checkout");
}

export async function renameLink(id: string, name: string) {
  const db = await coachDb();
  if (name.trim()) await db.from("checkout_links").update({ name: name.trim() }).eq("id", id);
  revalidatePath("/coach/checkout");
}

/** Only a page nobody has paid on can be deleted (sales keep their record); otherwise turn it off. */
export async function deleteLink(id: string) {
  const db = await coachDb();
  const { count } = await db.from("checkout_orders").select("id", { count: "exact", head: true }).eq("link_id", id).eq("status", "paid");
  if (count) return { error: "This page has sales, so it can only be turned off." };
  await db.from("checkout_orders").delete().eq("link_id", id).eq("status", "started");
  await db.from("checkout_links").delete().eq("id", id);
  revalidatePath("/coach/checkout");
  return { ok: true };
}
