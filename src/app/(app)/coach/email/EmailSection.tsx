import { createClient } from "@/lib/supabase/server";
import { emailSettings, mailgunReady } from "@/lib/email";
import EmailAdmin, { type Broadcast, type Stats } from "./EmailAdmin";

/** December 14 (Michael): Admin → Email (contacts, broadcasts, how each did). */
export default async function EmailSection() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: contacts }, { data: broadcasts }, { data: stats }, settings, { data: me }] = await Promise.all([
    supabase.rpc("contact_stats"),
    supabase.from("email_broadcasts").select("id, subject, preheader, body, include_tags, exclude_tags, status, send_at, sent_at, recipients, error, created_at").order("created_at", { ascending: false }).limit(100),
    supabase.rpc("broadcast_stats"),
    emailSettings(),
    supabase.from("profiles").select("email").eq("id", user!.id).single(),
  ]);
  const c = (contacts ?? { total: 0, subscribed: 0, unsubscribed: 0, tags: [] }) as { total: number; subscribed: number; unsubscribed: number; tags: [string, number][] };
  return (
    <EmailAdmin contacts={c} broadcasts={(broadcasts ?? []) as Broadcast[]} stats={(stats ?? {}) as Stats} settings={settings} me={(me?.email as string) ?? ""}
      ready={{ mailgun: mailgunReady(), webhook: !!process.env.MAILGUN_WEBHOOK_SIGNING_KEY, ghl: !!process.env.GHL_TOKEN }} />
  );
}
