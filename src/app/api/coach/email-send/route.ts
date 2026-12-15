import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";
import { sendBroadcast, sendTest } from "@/lib/email";
import { adminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

/** December 14: send an email now (to everyone it's for), or a test copy ({ test: "address" }). */
export async function POST(req: Request) {
  if (!(await coachDb())) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const { id, test } = (await req.json().catch(() => ({}))) as { id?: string; test?: string };
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Which email?" }, { status: 400 });
  try {
    if (test) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(test)) return NextResponse.json({ error: "Type a valid address for the test." }, { status: 400 });
      const { data: b } = await adminClient().from("email_broadcasts").select("subject, preheader, body").eq("id", id).single();
      if (!b) return NextResponse.json({ error: "Not found" }, { status: 404 });
      await sendTest(b as { subject: string; preheader: string | null; body: string }, test.trim());
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json(await sendBroadcast(id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
