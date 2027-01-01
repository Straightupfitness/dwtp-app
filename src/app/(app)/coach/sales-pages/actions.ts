"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function coachDb() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}
const SLUG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
const refresh = () => revalidatePath("/coach/training");
const sqlHint = (m: string) => (/sales_pages|schema cache|relation/i.test(m) ? "Run SQL 90 (sales pages) in Supabase first." : m);

export type VersionInput = { id: string | null; slug: string; variant: string; label: string; title: string; html: string | null; weight: number; active: boolean };

export async function saveVersion(v: VersionInput) {
  const db = await coachDb();
  if (!db) return { error: "Coach only" };
  const slug = v.slug.trim().toLowerCase();
  const variant = v.variant.trim().toUpperCase();
  if (!SLUG.test(slug)) return { error: "The link name: small letters, numbers and dashes (like blinking-method)." };
  if (!/^[A-Z]$/.test(variant)) return { error: "The version is one letter, like A or B." };
  if (!Number.isInteger(v.weight) || v.weight < 0 || v.weight > 100) return { error: "Share of visitors: 0 to 100." };
  const row: Record<string, unknown> = { slug, variant, label: v.label.trim() || null, title: v.title.trim() || null, weight: v.weight, active: v.active, updated_at: new Date().toISOString() };
  if (v.html !== null) {
    if (v.html.length > 2_000_000) return { error: "That page is over 2 MB. Link pictures instead of pasting them in." };
    row.html = v.html;
  }
  const { error } = v.id ? await db.from("sales_pages").update(row).eq("id", v.id) : await db.from("sales_pages").insert({ html: "", ...row });
  if (error) return { error: /duplicate|unique/i.test(error.message) ? `${slug} already has a version ${variant}.` : sqlHint(error.message) };
  refresh();
  return { ok: true };
}

export async function resetCounts(id: string) {
  const db = await coachDb();
  if (!db) return { error: "Coach only" };
  const { error } = await db.from("sales_pages").update({ views: 0, clicks: 0, counted_since: new Date().toISOString() }).eq("id", id);
  refresh();
  return error ? { error: error.message } : { ok: true };
}

export async function deleteVersion(id: string) {
  const db = await coachDb();
  if (!db) return { error: "Coach only" };
  const { error } = await db.from("sales_pages").delete().eq("id", id);
  refresh();
  return error ? { error: error.message } : { ok: true };
}
