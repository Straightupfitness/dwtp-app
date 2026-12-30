import BottomNav from "@/components/BottomNav";
import UndoKeys from "@/components/UndoKeys";
import RecordMyself from "@/components/RecordMyself";
import TopBar from "@/components/TopBar";
import TimezoneSync from "@/components/TimezoneSync";
import AppBadge from "@/components/AppBadge";
import StillHere from "@/components/StillHere";
import { InstallCatcher } from "@/components/InstallHelp";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { recordSeen } from "@/lib/seen";
import { createClient, viewAsInfo } from "@/lib/supabase/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

/** December 30: what a Blinking Method buyer can open (her challenge, its bonus pages, chat, account, alerts, recipes in a bump). */
const BUYER_PATHS = ["/challenge", "/chat", "/me", "/notifications", "/food/recipes", "/faq"];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = user ? await supabase.from("profiles").select("role, full_name, avatar_path, program_start, timezone, status").eq("id", user.id).single() : { data: null };
  const coach = me?.role === "coach";
  const viewing = user && !coach ? await viewAsInfo() : null;
  // December 30: a buyer (the $27 challenge) only has her challenge; anything else takes her there.
  // (In "See her app", user and me are already hers.)
  const buyer = me?.role === "buyer";
  if (buyer) {
    const path = (await headers()).get("x-dwtp-path") ?? "";
    if (!BUYER_PATHS.some((b) => path === b || path.startsWith(b + "/"))) redirect("/challenge");
  }
  // Last seen (for Michael's "not in the app for 48 hours"): at most one write every 15 minutes.
  if (user && !coach && !viewing) after(async () => {
    const uid = user.id;
    const now = new Date(), cutoff = new Date(now.getTime() - 15 * 60_000).toISOString();
    const db = adminClient();
    const { data: bumped, error } = await db.from("profiles").update({ last_seen_at: now.toISOString() }).eq("id", uid).or(`last_seen_at.is.null,last_seen_at.lt.${cutoff}`).select("id");
    // November 1: one row per day she's in the app, for Michael's 7-day ✓/✗ strip.
    if (bumped?.length || error) await recordSeen(db, uid, me?.timezone ?? null);
  });
  // Unread messages: hers from Michael, or (for Michael) every client's to him.
  let q = supabase.from("messages").select("id", { count: "exact", head: true }).is("read_at", null).neq("sender_id", user?.id ?? "");
  if (!coach) q = q.eq("client_id", user?.id ?? "");
  // November 11: notifications she hasn't opened (the number on the app icon). Missing table before 0040: 0.
  // December 13: both counts asked at the same time (one wait instead of two, on every page).
  const [{ count }, { count: alerts }] = user
    ? await Promise.all([q, supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null).not("url", "like", "/coach/inbox%")])
    : [{ count: 0 }, { count: 0 }];
  return (
    <>
      {viewing && (
        <div className="relative z-30 flex items-center gap-2 bg-[#7c3aed] px-3 py-1.5 text-[13px] text-white">
          <span className="min-w-0 flex-1 truncate">👀 You&apos;re seeing <b>{viewing.name ?? "her"}</b>&apos;s app · look only, nothing you tap is saved</span>
          <a href={`/coach/view-as/exit?to=/coach/clients/${viewing.id}`} className="shrink-0 rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-[#5b21b6]">Exit</a>
        </div>
      )}
      <TopBar coach={coach} buyer={buyer} unread={count ?? 0} alerts={alerts ?? 0} name={me?.full_name ?? null} avatarPath={me?.avatar_path ?? null} />
      {/* November 1: Michael's screens use the full width on a computer. */}
      <main className={`mx-auto px-4 pb-28 pt-4 ${coach ? "max-w-md md:max-w-none md:px-6" : "max-w-md"}`}>
        {/* November 15: a removed client can't use the app; she sees this instead. */}
        {!coach && !viewing && me?.status === "cancelled" ? (
          <div className="mt-16 space-y-3 text-center">
            <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold uppercase">Your program has ended</h1>
            <p className="text-[15px] leading-relaxed text-[#a8a8a8]">Thank you for being part of the Driven Woman Transformation Program. Want to keep going? Text or email Michael and he&apos;ll get you set up.</p>
            <a href="mailto:michael@straightupfitness.com" className="inline-grid min-h-12 place-items-center rounded-xl bg-accent px-6 font-semibold text-black">Email Michael</a>
          </div>
        ) : children}
      </main>
      <BottomNav coach={coach} buyer={buyer} />
      {user && !viewing && <TimezoneSync saved={me?.timezone ?? null} />}
      <InstallCatcher />
      {user && !viewing && <AppBadge count={alerts ?? 0} />}
      {user && !viewing && <UndoKeys />}
      {/* November 20 (Michael): "Record myself" on every page of his app, and while he looks at hers. */}
      {user && (coach || viewing) && <RecordMyself viewing={viewing ? { id: viewing.id, first: (viewing.name ?? "her").split(" ")[0] } : null} />}
      {user && !coach && !viewing && !buyer && <StillHere />}
    </>
  );
}
