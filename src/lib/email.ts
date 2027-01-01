/**
 * December 14 (Michael): his email broadcasts, sent through his Mailgun on mail.straightupfitness.com (the same
 * domain GoHighLevel sends from, so its reputation carries over).
 * Vercel: MAILGUN_API_KEY (secret), MAILGUN_REGION ("eu" only if his Mailgun is in the EU), MAILGUN_DOMAIN (optional),
 * MAILGUN_WEBHOOK_SIGNING_KEY (secret, for opens/clicks/bounces).
 * His sender name, address, reply-to and mailing address live in app_config (email_from_name, email_from,
 * email_reply_to, email_postal), set on the Email screen.
 */
import "server-only";
import { adminClient } from "./supabase/admin";
import { appUrl } from "./invite";
import { ghl } from "./ghl";

export const mgDomain = () => process.env.MAILGUN_DOMAIN?.trim() || "mail.straightupfitness.com";
const mgBase = () => (process.env.MAILGUN_REGION?.trim().toLowerCase() === "eu" ? "https://api.eu.mailgun.net" : "https://api.mailgun.net");
export const mailgunReady = () => !!process.env.MAILGUN_API_KEY;

export type EmailSettings = { from_name: string; from: string; reply_to: string; postal: string; track_clicks: boolean };
export async function emailSettings(): Promise<EmailSettings> {
  const { data } = await adminClient().from("app_config").select("key, value").in("key", ["email_from_name", "email_from", "email_reply_to", "email_postal", "email_track_clicks"]);
  const m = new Map((data ?? []).map((r) => [r.key as string, (r.value as string) ?? ""]));
  return { from_name: m.get("email_from_name") || "Michael Duivis", from: m.get("email_from") || `michael@${mgDomain()}`, reply_to: m.get("email_reply_to") || "", postal: m.get("email_postal") || "",
    // December 14: click tracking rewrites links through Mailgun; only once its tracking address has HTTPS turned on
    // (otherwise browsers warn "this site doesn't support a secure connection").
    track_clicks: m.get("email_track_clicks") === "1" };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * What he writes → the email. Plain writing with a little formatting: a blank line starts a new paragraph,
 * **bold**, *italic*, [words](https://link), a line starting "- " is a bullet, a line "[button: Text](https://link)"
 * is a gold button. {first} is her first name ("there" when unknown).
 * January 1, 2027 (Michael): spacing shows as he types it. One empty line between paragraphs is one empty line in
 * the email, and each extra empty line adds another (he likes airy, double-spaced emails).
 */
export function renderBody(body: string) {
  const inline = (t: string) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" style="color:#b86e00">$1</a>')
    .replace(/\{first\}/g, "%recipient.first%");
  // Lines with only spaces count as empty; the pieces alternate: a block, then the run of line breaks after it.
  const parts = body.replace(/\r/g, "").replace(/^[ \t]+$/gm, "").replace(/^\n+|\s+$/g, "").split(/(\n{2,})/);
  const gap = "1.55em"; // one empty line at the email's line height
  const spacer = '<p style="margin:0;line-height:1.55">&nbsp;</p>';
  const out: string[] = [];
  parts.forEach((b, i) => {
    if (i % 2 === 1) { out.push(spacer.repeat(Math.max(0, b.length - 2))); return; } // 2 breaks = the normal gap
    if (!b.trim()) return;
    const btn = b.trim().match(/^\[button:\s*([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i);
    if (btn) { out.push(`<p style="margin:8px 0 ${gap}"><a href="${esc(btn[2])}" style="display:inline-block;background:#f5a623;color:#111;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px">${esc(btn[1])}</a></p>`); return; }
    const lines = b.split("\n");
    if (lines.every((l) => /^[-•]\s+/.test(l))) { out.push(`<ul style="margin:0 0 ${gap};padding-left:22px">${lines.map((l) => `<li style="margin:4px 0">${inline(l.replace(/^[-•]\s+/, ""))}</li>`).join("")}</ul>`); return; }
    out.push(`<p style="margin:0 0 ${gap}">${lines.map(inline).join("<br>")}</p>`);
  });
  return out.join("\n");
}
export function renderText(body: string) {
  return body.replace(/\r/g, "")
    .replace(/^\[button:\s*([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/gim, "$1: $2")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
    .replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2").replace(/\{first\}/g, "%recipient.first%");
}

/** The whole email: his words, then the footer the law asks for (his address and a one-tap unsubscribe). */
export function emailHtml(body: string, preheader: string | null, s: EmailSettings) {
  return `<!doctype html><html><body style="margin:0;padding:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader ?? "")}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<div style="max-width:560px;margin:0 auto;padding:24px 18px;font-family:-apple-system,system-ui,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.55;color:#1a1a1a">
${renderBody(body)}
<hr style="border:none;border-top:1px solid #eee;margin:28px 0 14px">
<p style="font-size:12px;line-height:1.5;color:#888;margin:0">${esc(s.from_name)}${s.postal ? ` · ${esc(s.postal)}` : ""}<br>
You're getting this because you signed up with Straight-Up Fitness. <a href="%recipient.unsub%" style="color:#888">Unsubscribe</a></p>
</div></body></html>`;
}
export const emailText = (body: string, s: EmailSettings) =>
  `${renderText(body)}\n\n--\n${s.from_name}${s.postal ? `, ${s.postal}` : ""}\nUnsubscribe: %recipient.unsub%`;

/** "cindy" → "Cindy", "MARIA" → "Maria" (names in the list are typed every which way). */
const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "");

type Recipient = { email: string; first: string; unsub: string; unsubp: string; cid: string };

/** One Mailgun call for up to 1,000 people, each getting her own name and unsubscribe link. */
async function mgSend(rcpts: Recipient[], subject: string, html: string, text: string, s: EmailSettings, broadcastId: string | null) {
  const key = process.env.MAILGUN_API_KEY?.replace(/\s+/g, "");
  if (!key) throw new Error("MAILGUN_API_KEY is not set in Vercel.");
  const f = new FormData();
  f.append("from", `${s.from_name} <${s.from}>`);
  for (const r of rcpts) f.append("to", r.email);
  f.append("subject", subject);
  f.append("html", html);
  f.append("text", text);
  f.append("recipient-variables", JSON.stringify(Object.fromEntries(rcpts.map((r) => [r.email, { first: r.first, unsub: r.unsub, unsubp: r.unsubp, cid: r.cid }]))));
  if (s.reply_to) f.append("h:Reply-To", s.reply_to);
  // The unsubscribe button Gmail and Apple Mail show at the top: one tap, no page (RFC 8058).
  f.append("h:List-Unsubscribe", "<%recipient.unsubp%>");
  f.append("h:List-Unsubscribe-Post", "List-Unsubscribe=One-Click");
  f.append("o:tracking", "yes");
  f.append("o:tracking-opens", "yes");
  f.append("o:tracking-clicks", s.track_clicks ? "htmlonly" : "no");
  f.append("v:contact", "%recipient.cid%");
  if (broadcastId) { f.append("v:broadcast", broadcastId); f.append("o:tag", "broadcast"); } else f.append("o:tag", "test");
  const r = await fetch(`${mgBase()}/v3/${mgDomain()}/messages`, { method: "POST", body: f, headers: { Authorization: `Basic ${Buffer.from(`api:${key}`).toString("base64")}` } });
  if (!r.ok) throw new Error(`Mailgun said ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

const unsubUrl = (token: string) => `${appUrl()}/u/${token}`;
const unsubPost = (token: string) => `${appUrl()}/api/unsub/${token}`;

/** A test copy to him (or anyone he types), with "[Test]" in the subject. */
export async function sendTest(b: { subject: string; preheader: string | null; body: string }, to: string) {
  const s = await emailSettings();
  await mgSend([{ email: to, first: "Michael", unsub: `${appUrl()}/u/test`, unsubp: `${appUrl()}/api/unsub/test`, cid: "" }], `[Test] ${b.subject}`, emailHtml(b.body, b.preheader, s), emailText(b.body, s), s, null);
}

/** His copy of a broadcast that just went out, to the From address, with "[Your copy]" in the subject. */
async function sendCopy(b: { subject: string; preheader: string | null; body: string }, s: EmailSettings) {
  const to = (s.from || "").trim();
  if (!to) return;
  await mgSend([{ email: to, first: "Michael", unsub: `${appUrl()}/u/test`, unsubp: `${appUrl()}/api/unsub/test`, cid: "" }], `[Your copy] ${b.subject}`, emailHtml(b.body, b.preheader, s), emailText(b.body, s), s, null);
}

/**
 * Sends a broadcast (now, or when its time comes), 500 people at a time.
 * December 16: each batch is claimed in the database first ("sending"), then sent, then marked "sent", so nobody can
 * get the same email twice, even if a step fails or times out. After about 45 seconds it hands the rest to the next
 * run (the editor keeps going, and the every-5-minutes job picks it up too).
 */
export async function sendBroadcast(id: string, budgetMs = 45_000): Promise<{ sent: number; more?: boolean; note?: string }> {
  const db = adminClient();
  const t0 = Date.now();
  const touch = () => ({ updated_at: new Date().toISOString() });
  const { data: claimed } = await db.from("email_broadcasts").update({ status: "sending", error: null, ...touch() })
    .eq("id", id).in("status", ["draft", "scheduled", "failed"]).select("*").maybeSingle();
  if (!claimed) {
    const { data: now } = await db.from("email_broadcasts").select("status").eq("id", id).maybeSingle();
    return now?.status === "sending" ? { sent: 0, more: true, note: "busy" } : { sent: 0, note: "already sent" };
  }
  const b = claimed as { id: string; subject: string; preheader: string | null; body: string };
  try {
    const { error: qErr } = await db.rpc("queue_broadcast", { b: id });
    if (qErr) throw new Error(qErr.message);
    const s = await emailSettings();
    const html = emailHtml(b.body, b.preheader, s), text = emailText(b.body, s);
    const mark = async (ids: string[], st: string, reason?: string) => {
      const { error } = await db.rpc("set_send_status", { b: id, ids, st, reason: reason ?? null });
      if (error) throw new Error(`Couldn't record the send: ${error.message}`);
    };
    let sent = 0;
    for (;;) {
      if (Date.now() - t0 > budgetMs) {
        // Time's up for this run: the rest goes out on the next one.
        await db.from("email_broadcasts").update({ status: "scheduled", send_at: new Date().toISOString(), ...touch() }).eq("id", id).eq("status", "sending");
        return { sent, more: true };
      }
      const { data, error } = await db.rpc("claim_send_batch", { b: id, n: 500 });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { contact_id: string; email: string | null; first_name: string | null; unsub_token: string; subscribed: boolean }[];
      if (!rows.length) break;
      const live = rows.filter((r) => r.subscribed && r.email);
      const skipped = rows.filter((r) => !(r.subscribed && r.email)).map((r) => r.contact_id);
      if (skipped.length) await mark(skipped, "failed", "unsubscribed before sending");
      if (live.length) {
        try {
          await mgSend(live.map((r) => ({ email: r.email!, first: cap((r.first_name ?? "").trim().split(/\s+/)[0]) || "there", unsub: unsubUrl(r.unsub_token), unsubp: unsubPost(r.unsub_token), cid: r.contact_id })),
            b.subject, html, text, s, id);
        } catch (e) {
          await mark(live.map((r) => r.contact_id), "queued").catch(() => {}); // Mailgun refused it: nobody got it, try again later
          throw e;
        }
        await mark(live.map((r) => r.contact_id), "sent");
        sent += live.length;
      }
      await db.from("email_broadcasts").update(touch()).eq("id", id);
      if (rows.length === 500) await new Promise((r) => setTimeout(r, 6000)); // spread it out so the app stays quick
    }
    await db.from("email_broadcasts").update({ status: "sent", sent_at: new Date().toISOString(), ...touch() }).eq("id", id);
    // December 15 (Michael): a copy of every email to him, so he sees exactly what she got.
    await sendCopy(b, s).catch((e) => console.error("copy to Michael failed", (e as Error).message));
    return { sent };
  } catch (e) {
    await db.from("email_broadcasts").update({ status: "failed", error: (e as Error).message.slice(0, 500), ...touch() }).eq("id", id);
    throw e;
  }
}

/** Scheduled broadcasts whose time has come, and the rest of big ones (run by the every-5-minutes job). */
export async function sendDueBroadcasts() {
  if (!mailgunReady()) return 0;
  const db = adminClient();
  // A run that died part-way (it stops updating): hand it back. Anyone it was in the middle of stays "sending" and is not resent.
  await db.from("email_broadcasts").update({ status: "scheduled", send_at: new Date().toISOString() })
    .eq("status", "sending").lt("updated_at", new Date(Date.now() - 3 * 60_000).toISOString());
  const { data } = await db.from("email_broadcasts").select("id").eq("status", "scheduled").lte("send_at", new Date().toISOString()).limit(1);
  for (const b of data ?? []) await sendBroadcast(b.id as string, 40_000).catch((e) => console.error("scheduled broadcast failed", b.id, e));
  return (data ?? []).length;
}

/**
 * She unsubscribed (link, one-click button, spam complaint or a hard bounce): never email her again, and mark her
 * in GoHighLevel too (so its automations stop; needs the key's Contacts edit permission, best effort).
 */
export async function unsubscribe(contactId: string, reason: "link" | "complaint" | "bounce" | "manual") {
  const db = adminClient();
  const { data: c } = await db.from("contacts").update({ subscribed: false, unsub_reason: reason, unsub_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", contactId).eq("subscribed", true).select("ghl_id").maybeSingle();
  if (c?.ghl_id && reason !== "bounce") {
    await ghl(`/contacts/${encodeURIComponent(c.ghl_id as string)}`, { method: "PUT", write: true, body: { dndSettings: { Email: { status: "active", message: "Unsubscribed in the DWTP app" } } } })
      .catch((e) => console.error("GoHighLevel unsubscribe failed (needs GHL_WRITE_TOKEN)", (e as Error).message));
  }
  return !!c;
}
