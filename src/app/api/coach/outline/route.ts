import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";

/**
 * December 13: all of his Workflowy at once. Supabase hands out 1,000 rows per request, so the pages are asked for
 * at the same time (was one after another: ~8 seconds for 16,000+ bullets).
 */
export async function GET() {
  const db = await coachDb();
  if (!db) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const head = await db.from("outline_items").select("id", { count: "exact", head: true });
  if (head.error) return NextResponse.json({ error: "Run the Workflowy SQL file (0064) in Supabase to turn this on." });
  const total = head.count ?? 0, pages = Math.ceil(total / 1000) + 1;
  const res = await Promise.all(Array.from({ length: pages }, (_, i) =>
    db.from("outline_items").select("id, parent_id, text, note, position, done, collapsed").order("id").range(i * 1000, i * 1000 + 999)));
  const bad = res.find((r) => r.error);
  if (bad?.error) return NextResponse.json({ error: bad.error.message }, { status: 500 });
  return NextResponse.json({ rows: res.flatMap((r) => r.data ?? []) }, { headers: { "cache-control": "private, no-store" } });
}
