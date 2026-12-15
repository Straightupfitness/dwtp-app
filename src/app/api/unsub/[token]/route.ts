import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { unsubscribe } from "@/lib/email";

/** December 14: the one-tap unsubscribe button mail apps show at the top of his emails (POST, no page). */
export async function POST(_: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (/^[0-9a-f]{20,80}$/.test(token)) {
    const { data: c } = await adminClient().from("contacts").select("id").eq("unsub_token", token).maybeSingle();
    if (c) await unsubscribe(c.id as string, "link");
  }
  return new NextResponse("Unsubscribed", { status: 200 });
}
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  return NextResponse.redirect(new URL(`/u/${(await params).token}`, req.url), 303);
}
