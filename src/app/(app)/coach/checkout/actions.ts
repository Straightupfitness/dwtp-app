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
const refresh = () => revalidatePath("/coach/training");

/* ---------- Products (December 13: offers are grouped under products) ---------- */

export async function saveProduct(id: string | null, name: string, weeksRaw: string) {
  const db = await coachDb();
  const weeks = weeksRaw.trim() ? Number(weeksRaw) : null;
  if (!name.trim()) return { error: "Give the product a name." };
  if (weeks !== null && (!Number.isInteger(weeks) || weeks < 1 || weeks > 260)) return { error: "Program length: 1 to 260 weeks, or leave it empty." };
  const row = { name: name.trim(), weeks };
  const { error } = id ? await db.from("checkout_products").update(row).eq("id", id) : await db.from("checkout_products").insert({ ...row, position: Date.now() });
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

/** Its offers stay (under "Other offers"). */
export async function deleteProduct(id: string) {
  const db = await coachDb();
  await db.from("checkout_products").delete().eq("id", id);
  refresh();
  return { ok: true };
}

/* ---------- Offers (one checkout page, one price) ---------- */

/**
 * New offer (also used by Duplicate), or changes to an existing one. An offer's price and payment type can't change
 * once it exists (buyers and records depend on them): duplicate it and change the copy.
 */
export async function saveOffer(_: unknown, form: FormData) {
  const db = await coachDb();
  const id = String(form.get("id") ?? "").trim() || null;
  const name = String(form.get("name") ?? "").trim();
  const product_id = String(form.get("product_id") ?? "").trim() || null;
  const note = String(form.get("note") ?? "").trim() || null;
  const ends_on = String(form.get("ends_on") ?? "").trim() || null;
  if (!name) return { error: "Give it a name." };
  if (ends_on && !/^\d{4}-\d{2}-\d{2}$/.test(ends_on)) return { error: "Pick a valid end date." };
  if (id) {
    // January 1, 2027: the order page and its add-ons (only sent once migration 0091 is in)
    const extra: Record<string, unknown> = {};
    if (form.get("has_page")) {
      const keys = ["look", "top", "price_note", "bumps_intro", "button", "under", "bottom", "bump_title", "bump_text", "bump_image"] as const;
      const page = Object.fromEntries(keys.map((k) => [k, String(form.get(`page_${k}`) ?? "").trim().slice(0, 20000)]).filter(([k, x]) => x && !(k === "look" && x === "dark")));
      if (page.bump_image && !/^(https:\/\/|\/)\S+$/.test(page.bump_image)) return { error: "The add-on picture needs a link starting with https:// or /f/." };
      extra.page = Object.keys(page).length ? page : null;
      extra.bump_ids = [...new Set(form.getAll("bump_ids").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x) && x !== id))].slice(0, 5);
    }
    const { error } = await db.from("checkout_links").update({ name, product_id, note, ends_on, ...extra }).eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: "saved" };
  }
  const kind = form.get("kind") === "monthly" ? "monthly" : "once";
  const amount = Math.round(Number(String(form.get("amount") ?? "").replace(/[$,\s]/g, "")) * 100);
  const paymentsRaw = String(form.get("payments") ?? "").trim();
  const payments = kind === "monthly" && paymentsRaw ? Number(paymentsRaw) : null;
  const slug = slugify(String(form.get("slug") ?? "").trim() || name);
  if (!Number.isFinite(amount) || amount < 100) return { error: "Enter a price of at least $1." };
  if (payments !== null && (!Number.isInteger(payments) || payments < 2 || payments > 60)) return { error: "Number of payments: 2 to 60, or leave it empty for until she cancels." };
  if (slug.length < 3 || RESERVED.has(slug)) return { error: "Pick a different link ending." };
  const { error } = await db.from("checkout_links").insert({ name, kind, amount_cents: amount, payments, slug, product_id, note, ends_on });
  if (error) return { error: /duplicate|unique/i.test(error.message) ? "That link ending is taken. Pick another." : error.message };
  refresh();
  return { ok: slug };
}

export async function setActive(id: string, active: boolean) {
  const db = await coachDb();
  await db.from("checkout_links").update({ active }).eq("id", id);
  refresh();
}

/** Only an offer nobody has paid on can be deleted (sales keep their record); otherwise turn it off. */
export async function deleteLink(id: string) {
  const db = await coachDb();
  const { count } = await db.from("checkout_orders").select("id", { count: "exact", head: true }).eq("link_id", id).eq("status", "paid");
  if (count) return { error: "This offer has sales, so it can only be turned off." };
  await db.from("checkout_orders").delete().eq("link_id", id).eq("status", "started");
  await db.from("checkout_links").delete().eq("id", id);
  refresh();
  return { ok: true };
}

/* ---------- Personal pages (December 31: "Hi John!", Michael's video, then her options) ---------- */

const code4 = () => Array.from({ length: 4 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");

export async function savePersonalPage(id: string | null, v: { first_name: string; full_name: string; link_ids: string[]; script: string }) {
  const db = await coachDb();
  const first = v.first_name.trim().slice(0, 40);
  const ids = [...new Set(v.link_ids.filter(Boolean))].slice(0, 3);
  if (!first) return { error: "Type her first name." };
  if (!ids.length) return { error: "Pick at least one offer." };
  const row = { first_name: first, full_name: v.full_name.trim().slice(0, 80) || null, link_ids: ids, script: v.script.trim().slice(0, 6000) || null };
  if (id) {
    const { error } = await db.from("checkout_pages").update(row).eq("id", id);
    if (error) return { error: error.message };
  } else {
    let error = null;
    for (let i = 0; i < 4; i++) { // a short random ending so nobody can guess someone else's page
      ({ error } = await db.from("checkout_pages").insert({ ...row, slug: `${slugify(first) || "hi"}-${code4()}` }));
      if (!error) break;
    }
    if (error) return { error: error.message };
  }
  refresh();
  return { ok: true };
}

/** After the browser uploaded his video to program-videos/personal/…: save it on the page (and drop the old one). */
export async function setPageVideo(id: string, path: string | null, portrait: boolean | null) {
  const db = await coachDb();
  if (path && !/^personal\/[a-z0-9-]+\.(mp4|mov|m4v)$/.test(path)) return { error: "Unexpected file name." };
  const { data: old } = await db.from("checkout_pages").select("video_path").eq("id", id).maybeSingle();
  const { error } = await db.from("checkout_pages").update({ video_path: path, video_portrait: portrait }).eq("id", id);
  if (error) return { error: error.message };
  if (old?.video_path && old.video_path !== path) await db.storage.from("program-videos").remove([old.video_path as string]);
  refresh();
  return { ok: true };
}

export async function deletePersonalPage(id: string) {
  const db = await coachDb();
  const { data: old } = await db.from("checkout_pages").select("video_path").eq("id", id).maybeSingle();
  await db.from("checkout_pages").delete().eq("id", id);
  if (old?.video_path) await db.storage.from("program-videos").remove([old.video_path as string]);
  refresh();
  return { ok: true };
}
