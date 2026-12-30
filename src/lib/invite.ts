import { createHash, randomBytes } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/notify";

export const INVITE_DAYS = 14;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "https://app.straightupfitness.com").replace(/\/$/, "");

/**
 * A personal link that signs her in with one tap. Good for 14 days (or `days`), and it keeps working until then
 * (October 31: single-use links sent clients in circles when an email app opened them first or she tapped an
 * older email). Newer links don't cancel older ones. The link only shows a button; signing in takes her tap.
 */
export async function createInvite(userId: string, days = INVITE_DAYS) {
  const db = adminClient();
  const token = randomBytes(32).toString("base64url");
  const { error } = await db.from("invites").insert({
    user_id: userId, token_hash: hash(token), expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
  });
  if (error) throw new Error(`Couldn't create the welcome link: ${error.message}`);
  return `${appUrl()}/welcome?t=${token}`;
}

/**
 * A 6-digit sign-in code (October 31: Supabase's own code is replaced every time she asks for another email, so the
 * code she was reading kept failing). Ours: every code sent in the last 2 hours works, not only the newest.
 */
export async function createSignInCode(userId: string) {
  const db = adminClient();
  for (let i = 0; i < 3; i++) {
    const code = String(randomBytes(4).readUInt32BE() % 1_000_000).padStart(6, "0");
    const { error } = await db.from("invites").insert({
      user_id: userId, token_hash: hash(`code:${userId}:${code}`), expires_at: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    });
    if (!error) return code;
  }
  return null;
}
export async function checkSignInCode(userId: string, code: string) {
  const { data } = await adminClient().from("invites").select("id, expires_at").eq("token_hash", hash(`code:${userId}:${code}`)).maybeSingle();
  return !!data && Date.parse(data.expires_at) > Date.now();
}

/** The invite behind a link, if it's still good. */
export async function findInvite(token: string) {
  if (!token) return null;
  const { data } = await adminClient().from("invites").select("id, user_id, expires_at, used_at").eq("token_hash", hash(token)).maybeSingle();
  if (!data) return null;
  return { ...data, valid: Date.parse(data.expires_at) > Date.now() };
}

export async function sendWelcome(userId: string, email: string, name: string | null, kind: "program" | "challenge" = "program") {
  const link = await createInvite(userId);
  const first = name?.split(" ")[0];
  if (kind === "challenge") return sendChallengeWelcome(email, first, link);
  const text = [
    first ? `Hi ${first},` : "Hi,",
    "Your DWTP app is ready. It's where your habits, food logging, weekly check-ins and messages with me live.",
    `Tap this link on your phone to open it. No password needed:\n${link}`,
    "Then, on iPhone: tap Share in Safari, then Add to Home Screen. On Android: tap the ⋮ menu, then Add to Home screen.",
    `The link is just for you and works for ${INVITE_DAYS} days. Keep this email: you can use it again on a new phone.`,
    "Talk to you soon,\nMichael",
  ].join("\n\n");
  const html = `<div style="background:#0a0a0a;padding:32px 16px;font-family:system-ui,-apple-system,sans-serif">
  <div style="max-width:440px;margin:0 auto;background:#141414;border:1px solid #1e1e1e;border-radius:18px;padding:28px 24px;color:#f5f5f5">
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#f5a623">Driven Woman Transformation Program</p>
    <h1 style="margin:0 0 14px;font-size:26px;line-height:1.2">Welcome${first ? `, ${first}` : ""}. Your app is ready.</h1>
    <p style="margin:0 0 22px;font-size:16px;line-height:1.5;color:#c8c8c8">It's where your habits, food logging, weekly check-ins and messages with me live. Tap the button on your phone to open it. No password needed.</p>
    <a href="${link}" style="display:block;text-align:center;background:#f5a623;color:#0a0a0a;text-decoration:none;font-weight:600;font-size:17px;padding:16px 20px;border-radius:14px">Open my DWTP app</a>
    <p style="margin:24px 0 6px;font-size:14px;font-weight:600;color:#f5f5f5">Then put it on your Home Screen</p>
    <p style="margin:0;font-size:14px;line-height:1.5;color:#c8c8c8">iPhone: tap Share in Safari, then <b>Add to Home Screen</b>.<br>Android: tap the ⋮ menu, then <b>Add to Home screen</b>.</p>
    <p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#8a8a8a">This link is just for you and works for ${INVITE_DAYS} days.<br>Talk to you soon,<br>Michael</p>
  </div>
</div>`;
  return sendEmail(email, "Welcome to DWTP: your app is ready", text, undefined, html);
}

/** December 30: the welcome for a Blinking Method buyer (her 7 days live in the same app). */
function sendChallengeWelcome(email: string, first: string | undefined, link: string) {
  const text = [
    first ? `Hi ${first},` : "Hi,",
    "You're in. Your 7 days of the Blinking Method are in my app, and Day 0 is open now.",
    `Tap this link on your phone to open it. No password needed:\n${link}`,
    "Watch Day 0 tonight and use the Blinking Method the first time you wake up. Every morning, answer the day's question in the app. I read every reply myself.",
    "Then, on iPhone: tap Share in Safari, then Add to Home Screen. On Android: tap the ⋮ menu, then Add to Home screen.",
    `The link is just for you and works for ${INVITE_DAYS} days. Keep this email: you can use it again on a new phone.`,
    "Talk to you tomorrow morning,\nMichael",
  ].join("\n\n");
  const html = `<div style="background:#0a0a0a;padding:32px 16px;font-family:system-ui,-apple-system,sans-serif">
  <div style="max-width:440px;margin:0 auto;background:#141414;border:1px solid #1e1e1e;border-radius:18px;padding:28px 24px;color:#f5f5f5">
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#f5a623">The Blinking Method</p>
    <h1 style="margin:0 0 14px;font-size:26px;line-height:1.2">You're in${first ? `, ${first}` : ""}. Day 0 is open.</h1>
    <p style="margin:0 0 22px;font-size:16px;line-height:1.5;color:#c8c8c8">Your 7 days live in my app. Watch Day 0 tonight and use the Blinking Method the first time you wake up. Tap the button on your phone to open it. No password needed.</p>
    <a href="${link}" style="display:block;text-align:center;background:#f5a623;color:#0a0a0a;text-decoration:none;font-weight:600;font-size:17px;padding:16px 20px;border-radius:14px">Open my 7 days</a>
    <p style="margin:24px 0 6px;font-size:14px;font-weight:600;color:#f5f5f5">Then put it on your Home Screen</p>
    <p style="margin:0;font-size:14px;line-height:1.5;color:#c8c8c8">iPhone: tap Share in Safari, then <b>Add to Home Screen</b>.<br>Android: tap the ⋮ menu, then <b>Add to Home screen</b>.</p>
    <p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#8a8a8a">This link is just for you and works for ${INVITE_DAYS} days.<br>Talk to you tomorrow morning,<br>Michael</p>
  </div>
</div>`;
  return sendEmail(email, "You're in: your 7 days of the Blinking Method", text, undefined, html);
}
