import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";
import { ghlImportStep, ghlLocation } from "@/lib/ghl";

export const maxDuration = 60;

/** December 14: one step of bringing his GoHighLevel contacts into the app (the Email screen repeats it until done). */
export async function POST(req: Request) {
  if (!(await coachDb())) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const loc = await ghlLocation();
  if (!loc) return NextResponse.json({ error: "No GoHighLevel sub-account id saved" }, { status: 400 });
  const { after } = (await req.json().catch(() => ({}))) as { after?: unknown[] | null };
  try {
    return NextResponse.json(await ghlImportStep(loc, Array.isArray(after) ? after : null));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
