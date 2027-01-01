"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { PAGE_BUCKET, PAGE_DIR, PAGE_TYPES, pageFileName } from "@/lib/page-files";

async function coachDb() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}

const MAX = 100 * 1024 * 1024;

/**
 * Copy pictures from links (e.g. his Go High Level media) into the app, so his pages keep working after he leaves GHL.
 * One per line: "name | link", or just the link (the name then comes from the link).
 */
export async function importFromLinks(text: string) {
  const db = await coachDb();
  if (!db) return { error: "Coach only" };
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 60);
  const results: { line: string; name?: string; error?: string }[] = [];
  for (const line of lines) {
    const bar = line.lastIndexOf("|");
    const rawUrl = (bar >= 0 ? line.slice(bar + 1) : line).trim();
    const label = bar >= 0 ? line.slice(0, bar).trim() : "";
    let url: URL;
    try { url = new URL(rawUrl); } catch { results.push({ line, error: "That isn't a link" }); continue; }
    if (url.protocol !== "https:") { results.push({ line, error: "Only https links" }); continue; }
    const fromUrl = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const ext = fromUrl.match(/\.([a-z0-9]+)$/i)?.[1] ?? "jpg";
    const name = pageFileName(label ? `${label}.${ext}` : fromUrl);
    if (!name) { results.push({ line, error: "Not a picture or video (jpg, png, webp, gif, mp4)" }); continue; }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "follow" });
      if (!res.ok) { results.push({ line, error: `The link answered ${res.status}` }); continue; }
      if (Number(res.headers.get("content-length") ?? 0) > MAX) { results.push({ line, error: "Over 100 MB" }); continue; }
      const type = PAGE_TYPES[name.split(".").pop()!];
      const got = (res.headers.get("content-type") ?? "").split(";")[0];
      if (got && !/^(image|video)\//.test(got)) { results.push({ line, error: `That link is ${got}, not a picture` }); continue; }
      const body = await res.arrayBuffer();
      if (body.byteLength > MAX) { results.push({ line, error: "Over 100 MB" }); continue; }
      const { error } = await db.storage.from(PAGE_BUCKET).upload(`${PAGE_DIR}/${name}`, body, { contentType: got || type, upsert: true, cacheControl: "86400" });
      results.push(error ? { line, error: /mime/i.test(error.message) ? "PNG/WebP need SQL 89 run in Supabase first" : error.message } : { line, name });
    } catch (e) {
      results.push({ line, error: e instanceof Error && e.name === "TimeoutError" ? "The link took too long" : "Couldn't download it" });
    }
  }
  revalidatePath("/coach/training");
  return { results };
}

export async function removePageFile(name: string) {
  const db = await coachDb();
  if (!db) return { error: "Coach only" };
  if (!pageFileName(name) || pageFileName(name) !== name) return { error: "Bad name" };
  const { error } = await db.storage.from(PAGE_BUCKET).remove([`${PAGE_DIR}/${name}`]);
  revalidatePath("/coach/training");
  return error ? { error: error.message } : { ok: true };
}

/** After an upload from the browser: refresh the list. */
export async function refreshPageFiles() {
  revalidatePath("/coach/training");
}
