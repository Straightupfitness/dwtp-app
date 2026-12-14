"use server";
import { redirect } from "next/navigation";
import { checkSignInCode, createInvite, createSignInCode } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/notify";
import { createHash, randomBytes } from "crypto";

const sha = (x: string) => createHash("sha256").update(x).digest("hex");

export type SendResult = { ok: true; rid?: string; rs?: string } | { ok: false; reason: "notfound" | "toomany" | "failed" };

/**
 * Sends her a sign-in link by email (through Resend, from Michael's address).
 * The link is a personal link good for 3 days, so it works in any browser or email app,
 * not only the one she typed her email into, and an email app scanning it can't use it up.
 */
export async function sendSignInLink(raw: string, standalone = false): Promise<SendResult> {
  const email = raw.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return { ok: false, reason: "notfound" };
  const admin = adminClient();
  // Only people Michael has added can sign in: never create an account from this page.
  const { data: known } = await admin.from("profiles").select("id").ilike("email", email.replace(/[%_\\]/g, "\\$&")).maybeSingle();
  if (!known) return { ok: false, reason: "notfound" };
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token || !data.user) {
    return { ok: false, reason: error && !/not.?found|no user|does not exist/i.test(error.message) ? "failed" : "notfound" };
  }

  // At most 5 links in 15 minutes.
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { count } = await admin.from("notification_log").select("key", { count: "exact", head: true })
    .eq("user_id", data.user.id).like("key", "signin:%").gte("sent_at", since);
  if ((count ?? 0) >= 5) return { ok: false, reason: "toomany" };
  await admin.from("notification_log").insert({ user_id: data.user.id, key: `signin:${Date.now()}` });

  // The button: a personal link that keeps working for 3 days (October 31: one-time links got used up by email
  // apps that open links to scan them, and an older email's link stopped working when she asked for a new one).
  // December 14 (Ivy): this page waits for her to tap the email's button (in Safari, Mail or another phone) and then
  // signs itself in too. The secret never leaves this page; the email's link only carries the request's id.
  const rs = randomBytes(24).toString("base64url");
  const { data: req } = await admin.from("signin_requests").insert({ user_id: data.user.id, secret_hash: sha(rs), standalone }).select("id").single();
  const link = `${await createInvite(data.user.id, 3)}${req ? `&r=${req.id}` : ""}`;

  const { data: p } = await admin.from("profiles").select("full_name").eq("id", data.user.id).maybeSingle();
  const first = p?.full_name?.split(" ")[0];
  const code = (await createSignInCode(data.user.id)) ?? data.properties.email_otp;
  const text = `${first ? `Hi ${first},\n\n` : ""}Tap the link below to sign in to your DWTP app. It works for 3 days.\n\n${link}\n\nOr type this code in the app: ${code}\n\nDidn't ask for this? You can ignore this email.`;
  const html = `<div style="background:#0a0a0a;padding:32px 16px;font-family:system-ui,-apple-system,sans-serif">
  <div style="max-width:420px;margin:0 auto;background:#141414;border:1px solid #1e1e1e;border-radius:18px;padding:28px 24px;color:#f5f5f5">
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#f5a623">Driven Woman Transformation Program</p>
    <h1 style="margin:0 0 14px;font-size:24px;line-height:1.2">${first ? `Hi ${first}, here's` : "Here's"} your sign-in link</h1>
    <p style="margin:0 0 22px;font-size:16px;line-height:1.5;color:#c8c8c8">Tap the button to open your app. It works for 3 days.</p>
    <a href="${link}" style="display:block;text-align:center;background:#f5a623;color:#0a0a0a;text-decoration:none;font-weight:600;font-size:17px;padding:15px 20px;border-radius:14px">Sign in to DWTP</a>
    <p style="margin:22px 0 4px;font-size:13px;color:#a8a8a8">Using the app from your Home Screen? Type this code instead (it works for 2 hours):</p>
    <p style="margin:0;font-size:30px;letter-spacing:6px;font-weight:700;color:#ffcc75">${code}</p>
    <p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#8a8a8a">Didn't ask for this? You can ignore this email.<br>Michael</p>
  </div>
</div>`;
  const sent = await sendEmail(email, "Your DWTP sign-in link", text, undefined, html);
  return sent ? { ok: true, rid: req?.id, rs: req ? rs : undefined } : { ok: false, reason: "failed" };
}

/**
 * Signs her in with the code from any sign-in email in the last 2 hours. At most 10 wrong tries an hour.
 */
export async function signInWithCode(raw: string, rawCode: string): Promise<{ error: string } | undefined> {
  const email = raw.trim().toLowerCase();
  const code = rawCode.replace(/\D/g, "");
  const admin = adminClient();
  const { data: p } = await admin.from("profiles").select("id, email").ilike("email", email.replace(/[%_\\]/g, "\\$&")).maybeSingle();
  if (!p?.email) return { error: "I couldn't find that email. Use the email you signed up with, or message Michael." };
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await admin.from("notification_log").select("key", { count: "exact", head: true })
    .eq("user_id", p.id).like("key", "codefail:%").gte("sent_at", since);
  if ((count ?? 0) >= 10) return { error: "Too many tries. Tap the button in the email instead, or wait an hour." };
  if (code.length !== 6 || !(await checkSignInCode(p.id, code))) {
    await admin.from("notification_log").insert({ user_id: p.id, key: `codefail:${Date.now()}` });
    return { error: "That code didn't work. Check the 6 digits, or tap the button in the email instead." };
  }
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: p.email });
  if (error || !data?.properties?.hashed_token) return { error: "Sign-in hiccup. Tap the button in the email instead, or message Michael." };
  const { error: vErr } = await (await createClient()).auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (vErr) return { error: "Sign-in hiccup. Tap the button in the email instead, or message Michael." };
  redirect("/");
}

/**
 * December 14 (Ivy): the login page asks every few seconds "has she tapped the email's button yet?". Once she has,
 * this signs in this page too (for 30 minutes after the email; once per email).
 */
export async function checkHandoff(rid: string, rs: string): Promise<"wait" | "done" | "expired"> {
  if (!/^[0-9a-f-]{36}$/.test(rid) || !rs) return "expired";
  const admin = adminClient();
  const { data: r } = await admin.from("signin_requests").select("*").eq("id", rid).maybeSingle();
  if (!r || r.secret_hash !== sha(rs) || r.consumed_at || Date.now() - Date.parse(r.created_at) > 30 * 60_000) return "expired";
  if (!r.approved_at) return "wait";
  const { data: claim } = await admin.from("signin_requests").update({ consumed_at: new Date().toISOString() }).eq("id", rid).is("consumed_at", null).select("id").maybeSingle();
  if (!claim) return "expired";
  const { data: p } = await admin.from("profiles").select("email").eq("id", r.user_id).single();
  if (!p?.email) return "expired";
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: p.email });
  if (error || !data?.properties?.hashed_token) return "expired";
  const { error: vErr } = await (await createClient()).auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  return vErr ? "expired" : "done";
}
