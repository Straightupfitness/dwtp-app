import { NextResponse } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";

/** December 13 (Michael): pictures on his flowchart boards, kept in the private "flow" bucket. Coach only. */
async function coach() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}
const PATH = /^[a-z0-9_-]+\/[a-z0-9_.-]+$/i;

/** GET ?p=miro/123.webp → the picture. */
export async function GET(req: Request) {
  const db = await coach();
  if (!db) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const p = new URL(req.url).searchParams.get("p") ?? "";
  if (!PATH.test(p)) return NextResponse.json({ error: "Bad path" }, { status: 400 });
  const { data, error } = await db.storage.from("flow").download(p);
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Not found" }, { status: 404 });
  return new NextResponse(data, { headers: { "content-type": data.type || "image/webp", "cache-control": "private, max-age=604800, immutable" } });
}

/**
 * POST { url, path } → copies a picture into the bucket (shrunk to at most 1600 px, as WebP). Only Miro's own file
 * links (r.miro.com) or a picture sent as a data URL are accepted.
 */
export async function POST(req: Request) {
  const db = await coach();
  if (!db) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const { url, path } = (await req.json().catch(() => ({}))) as { url?: string; path?: string };
  if (!path || !PATH.test(path) || !url) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  let buf: Buffer;
  if (url.startsWith("data:image/")) buf = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  else {
    let u: URL;
    try { u = new URL(url); } catch { return NextResponse.json({ error: "Bad url" }, { status: 400 }); }
    if (u.protocol !== "https:" || u.hostname !== "r.miro.com") return NextResponse.json({ error: "Only Miro picture links" }, { status: 400 });
    const r = await fetch(u, { redirect: "follow" });
    if (!r.ok) return NextResponse.json({ error: `Miro said ${r.status}` }, { status: 502 });
    buf = Buffer.from(await r.arrayBuffer());
  }
  if (buf.length > 25_000_000) return NextResponse.json({ error: "Too big" }, { status: 413 });
  const out = await sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
  const { error } = await db.storage.from("flow").upload(path, out, { contentType: "image/webp", upsert: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, path, bytes: out.length });
}
