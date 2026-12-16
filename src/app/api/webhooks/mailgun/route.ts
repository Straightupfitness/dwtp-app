import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { adminClient } from "@/lib/supabase/admin";
import { unsubscribe } from "@/lib/email";

/**
 * December 14: Mailgun tells the app what happened to each email: delivered, opened, clicked, failed (a permanent
 * failure = a bad address: never sent to again), complained (marked as spam: unsubscribed) or unsubscribed.
 * Signed with MAILGUN_WEBHOOK_SIGNING_KEY.
 */
type Ev = { signature?: { timestamp: string; token: string; signature: string };
  "event-data"?: { id?: string; event?: string; severity?: string; url?: string; timestamp?: number; reason?: string;
    "delivery-status"?: { description?: string; message?: string; code?: number }; "user-variables"?: { broadcast?: string; contact?: string } } };

export async function POST(req: Request) {
  const key = process.env.MAILGUN_WEBHOOK_SIGNING_KEY?.trim();
  if (!key) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const j = (await req.json().catch(() => ({}))) as Ev;
  const s = j.signature;
  if (!s) return NextResponse.json({ error: "no signature" }, { status: 400 });
  const want = createHmac("sha256", key).update(s.timestamp + s.token).digest("hex");
  if (want.length !== s.signature.length || !timingSafeEqual(Buffer.from(want), Buffer.from(s.signature)) || Math.abs(Date.now() / 1000 - Number(s.timestamp)) > 3600)
    return NextResponse.json({ error: "bad signature" }, { status: 406 });

  const e = j["event-data"] ?? {};
  const broadcast = e["user-variables"]?.broadcast, contact = e["user-variables"]?.contact;
  if (!contact || !/^[0-9a-f-]{36}$/.test(contact)) return NextResponse.json({ ok: true, ignored: true }); // test sends
  // December 16, 8:30am: the database is catching up after the first big send. Until 9:30am LA, answer "try later"
  // without touching it; Mailgun retries for about 8 hours, so nothing is lost. (Safe to delete after that.)
  if (Date.now() < Date.parse("2026-12-16T17:30:00Z")) return NextResponse.json({ retry: true }, { status: 503 });
  const event = e.event === "failed" ? (e.severity === "permanent" ? "bounced" : "deferred") : e.event ?? "unknown";
  // December 16: "delivered" and "deferred" receipts come in by the thousand right after a big send. They don't touch
  // the database (that overwhelmed the app once); "sent" minus "didn't get it" is the delivered count.
  if (event === "delivered" || event === "deferred" || event === "accepted") return NextResponse.json({ ok: true, skipped: event });
  const at = e.timestamp ? new Date(e.timestamp * 1000).toISOString() : new Date().toISOString();
  const ds = e["delivery-status"] ?? {};
  const msg = `${ds.message ?? ""} ${ds.description ?? ""} ${e.reason ?? ""}`;
  const db = adminClient();
  const { data: fresh, error } = await db.rpc("record_email_event", {
    p_broadcast: broadcast && /^[0-9a-f-]{36}$/.test(broadcast) ? broadcast : null, p_contact: contact, p_event: event, p_url: e.url ?? null, p_at: at,
    p_mg: e.id ?? null, p_reason: (ds.description || ds.message || e.reason || "bounced").slice(0, 200),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 }); // Mailgun tries again later
  if (!fresh) return NextResponse.json({ ok: true, duplicate: true });

  if (event === "bounced") {
    // December 15: only a real bad address (a 5xx answer) takes her off the list. A full inbox or a problem on our
    // side (like "Sender address rejected") is not her fault: she stays subscribed.
    const code = Number(ds.code) || Number((msg.match(/\b([45])\.\d\.\d+\b/) ?? [])[1]) * 100 || 0;
    if (code >= 500 && !/sender address rejected|sender domain|domain not found/i.test(msg)) await unsubscribe(contact, "bounce");
  }
  if (event === "complained") await unsubscribe(contact, "complaint");
  if (event === "unsubscribed") await unsubscribe(contact, "link");
  return NextResponse.json({ ok: true });
}
