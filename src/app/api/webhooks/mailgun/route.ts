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
  const db = adminClient();
  const at = e.timestamp ? new Date(e.timestamp * 1000).toISOString() : new Date().toISOString();
  const event = e.event === "failed" ? (e.severity === "permanent" ? "bounced" : "deferred") : e.event ?? "unknown";
  const { error: dup } = await db.from("email_events").insert({ broadcast_id: broadcast ?? null, contact_id: contact, event, url: e.url ?? null, at, mg_id: e.id ?? null });
  if (dup && /duplicate|unique/i.test(dup.message)) return NextResponse.json({ ok: true, duplicate: true });

  if (event === "delivered" && broadcast) await db.from("email_sends").update({ status: "delivered" }).eq("broadcast_id", broadcast).eq("contact_id", contact).neq("status", "failed");
  if (event === "opened") {
    if (broadcast) await db.from("email_sends").update({ opened_at: at }).eq("broadcast_id", broadcast).eq("contact_id", contact).is("opened_at", null);
    await db.from("contacts").update({ last_open_at: at }).eq("id", contact);
  }
  if (event === "clicked") {
    if (broadcast) await db.from("email_sends").update({ clicked_at: at }).eq("broadcast_id", broadcast).eq("contact_id", contact).is("clicked_at", null);
    await db.from("contacts").update({ last_click_at: at }).eq("id", contact);
  }
  if (event === "bounced") {
    if (broadcast) await db.from("email_sends").update({ status: "failed", failed_reason: (e["delivery-status"]?.description || e["delivery-status"]?.message || e.reason || "bounced").slice(0, 200) }).eq("broadcast_id", broadcast).eq("contact_id", contact);
    // December 15: only a real bad address (a 5xx answer) takes her off the list. A full inbox or a problem on our
    // side (like "Sender address rejected") is not her fault: she stays subscribed.
    const ds = e["delivery-status"] ?? {};
    const msg = `${ds.message ?? ""} ${ds.description ?? ""} ${e.reason ?? ""}`;
    const code = Number(ds.code) || Number((msg.match(/\b([45])\.\d\.\d+\b/) ?? [])[1]) * 100 || 0;
    if (code >= 500 && !/sender address rejected|sender domain|domain not found/i.test(msg)) await unsubscribe(contact, "bounce");
  }
  if (event === "complained") await unsubscribe(contact, "complaint");
  if (event === "unsubscribed") await unsubscribe(contact, "link");
  return NextResponse.json({ ok: true });
}
