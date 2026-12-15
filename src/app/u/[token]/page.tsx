import { redirect } from "next/navigation";
import { adminClient } from "@/lib/supabase/admin";
import { unsubscribe } from "@/lib/email";

export const dynamic = "force-dynamic";

/**
 * December 14: the unsubscribe link at the bottom of his emails. One tap on "Unsubscribe" here (a page with a button,
 * so an email app that opens links to scan them can't unsubscribe anyone by accident).
 */
async function confirm(form: FormData) {
  "use server";
  const token = String(form.get("t") ?? "");
  if (/^[0-9a-f]{20,80}$/.test(token)) {
    const { data: c } = await adminClient().from("contacts").select("id").eq("unsub_token", token).maybeSingle();
    if (c) await unsubscribe(c.id as string, "link");
  }
  redirect(`/u/${token}?done=1`);
}

export default async function Unsub({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const { token } = await params;
  const { done } = await searchParams;
  const { data: c } = /^[0-9a-f]{20,80}$/.test(token)
    ? await adminClient().from("contacts").select("email, subscribed").eq("unsub_token", token).maybeSingle()
    : { data: null };
  const off = done || (c && !c.subscribed);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 text-center">
      <p className="text-xs uppercase tracking-[0.15em] text-accent">Straight-Up Fitness</p>
      <h1 className="font-[family-name:var(--font-display)] text-3xl uppercase">{off ? "You're unsubscribed" : token === "test" ? "Test email" : "Unsubscribe?"}</h1>
      <p className="text-[15px] leading-relaxed text-[#a8a8a8]">
        {off ? "You won't get any more emails from Michael. Sorry to see you go." : token === "test"
          ? "This is the unsubscribe page your readers will see. Nothing happens from a test email."
          : c ? <>Stop emails to <b className="text-white">{c.email as string}</b>?</> : "This link isn't valid anymore."}
      </p>
      {!off && c && (
        <form action={confirm}><input type="hidden" name="t" value={token} />
          <button className="min-h-12 w-full rounded-xl bg-accent px-6 font-semibold text-black">Unsubscribe</button>
        </form>
      )}
    </main>
  );
}
