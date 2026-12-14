"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { checkHandoff, sendSignInLink, signInWithCode } from "./actions";

const SAVED = "dwtp-signin-sent";
const LAST = "dwtp-last-email"; // December 14 (Ivy): her email, filled in for her next time

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [codeErr, setCodeErr] = useState("");
  // December 14 (Ivy): the email that's on its way, so this page can sign itself in once she taps its button.
  const [wait, setWait] = useState<{ rid: string; rs: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [homeApp, setHomeApp] = useState(false);
  useEffect(() => {
    // October 31: on iPhone the Home Screen app keeps its own sign-in, separate from Safari's.
    setHomeApp(window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true); // eslint-disable-line react-hooks/set-state-in-effect -- read once
  }, []);
  const homeNote = homeApp && <p className="rounded-[14px] border border-accent/40 bg-accent/10 px-3.5 py-2.5 text-[14px] leading-snug">You&apos;re in the app on your Home Screen. Tap the button in the email, then <b>come back to this app</b>: it signs in by itself. Or type the code from the email here.</p>;
  const router = useRouter();

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setCodeErr("");
    setChecking(true);
    // Our own codes (any email from the last 2 hours works); the server signs her in and goes to Today.
    const r = await signInWithCode(email, code).catch(() => ({ error: "Sign-in hiccup. Try again, or tap the button in the email." }));
    if (r?.error) {
      // Older emails carried Supabase's code: try that too before saying no.
      const { error } = await createClient().auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: "email" });
      if (!error) { forget(); router.replace("/"); return; }
      setCodeErr(r.error);
    } else { forget(); try { localStorage.setItem(LAST, email.trim().toLowerCase()); } catch {} }
    setChecking(false);
  }
  const forget = () => { try { localStorage.removeItem(SAVED); } catch {} };
  /** The email went out: keep it (and its sign-in request) for when this page reloads, and her email for next time. */
  function remember(r: { rid?: string; rs?: string }) {
    const e = email.trim().toLowerCase();
    try { localStorage.setItem(SAVED, JSON.stringify({ email: e, at: Date.now(), rid: r.rid, rs: r.rs })); localStorage.setItem(LAST, e); } catch {}
    setWait(r.rid && r.rs ? { rid: r.rid, rs: r.rs } : null);
  }
  // December 14 (Ivy): while the email is out, ask every few seconds (and whenever she comes back to this app) whether
  // she has tapped its button. Then this page is signed in too, even the Home Screen app.
  useEffect(() => {
    if (state !== "sent" || !wait) return;
    let stop = false;
    const check = async () => {
      if (stop || document.visibilityState === "hidden") return;
      const r = await checkHandoff(wait.rid, wait.rs).catch(() => "wait" as const);
      if (stop) return;
      if (r === "done") { stop = true; forget(); window.location.replace("/"); }
      else if (r === "expired") stop = true;
    };
    const t = setInterval(check, 3000);
    document.addEventListener("visibilitychange", check);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [state, wait]);

  // October 31: on iPhone the Home Screen app often reloads while she's in Mail, which used to drop her back on the
  // email box (and asking again sent a new code). Remember that an email went out, for 2 hours.
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SAVED) ?? "null") as { email: string; at: number; rid?: string; rs?: string } | null;
      if (s && Date.now() - s.at < 2 * 3_600_000) { setEmail(s.email); setState("sent"); setWait(s.rid && s.rs ? { rid: s.rid, rs: s.rs } : null); } // eslint-disable-line react-hooks/set-state-in-effect -- read once
      else { const last = localStorage.getItem(LAST); if (last) setEmail(last); }
    } catch {}
  }, []);

  // Coming back from a link that expired or was already used.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error")) {
      setState("error"); // eslint-disable-line react-hooks/set-state-in-effect -- read once from the URL
      setMessage("That sign-in link has expired or was already used. Enter your email and I'll send a fresh one.");
    }
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const r = await sendSignInLink(email, homeApp).catch(() => ({ ok: false as const, reason: "failed" as const }));
    if (!r.ok) {
      setMessage(r.reason === "notfound"
        ? "I couldn't find that email. Use the email you signed up with, or message Michael."
        : r.reason === "toomany"
          ? "Several sign-in emails were just sent. Check your inbox (and spam), or wait 15 minutes and try again."
          : "The email didn't go out. Try again in a minute, or message Michael.");
    }
    if (r.ok) remember(r);
    setState(r.ok ? "sent" : "error");
  }

  const [resend, setResend] = useState<"" | "sending" | "sent">("");
  const [resendMsg, setResendMsg] = useState("");
  async function sendAgain() {
    setResend("sending"); setResendMsg("");
    const r = await sendSignInLink(email, homeApp).catch(() => ({ ok: false as const, reason: "failed" as const }));
    if (r.ok) { setResend("sent"); remember(r); return; }
    setResend("");
    setResendMsg(r.reason === "toomany" ? "Several emails were just sent. Check your inbox and spam, or wait 15 minutes. Or text Michael for a code."
      : r.reason === "notfound" ? "I couldn't find that email. Tap “Wrong email? Change it”." : "The email didn't go out. Try again in a minute, or text Michael for a code.");
  }
  const display = "font-[family-name:var(--font-display)] uppercase";
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col px-6 pb-8 pt-[max(4.5rem,env(safe-area-inset-top))]">
      <div className="flex flex-col items-center gap-4">
        <Image src="/brand/dwtp-logo.png" alt="Driven Woman Transformation Program" width={236} height={114} priority className="mix-blend-lighten" />
        <p className={`${display} text-sm tracking-[0.2em] text-dim`}>
          Drained <span className="text-accent">·</span> Rested <span className="text-accent">·</span> Fueled <span className="text-accent">·</span> Driven
        </p>
      </div>
      {state === "sent" ? (
        <div className="mt-16 space-y-3">
          <h1 className={`${display} text-3xl font-semibold`}>Check your email</h1>
          <p className="text-[15px] leading-relaxed text-[#a8a8a8]">I sent a sign-in link to <b className="text-text">{email.trim().toLowerCase()}</b>. Tap the button in that email and you&apos;re in. Check spam if it isn&apos;t there in a minute.</p>
          {homeNote}
          <form onSubmit={verify} className="flex flex-col gap-2.5 pt-3">
            <label htmlFor="code" className="text-[13px] text-[#a8a8a8]">Or type the code from the email</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="min-h-[52px] rounded-[14px] border border-[#2a2a2a] bg-card px-4 text-[22px] tracking-[0.3em] outline-none focus:border-accent" />
            <button disabled={code.length !== 6 || checking} className="min-h-[50px] rounded-[14px] border border-accent text-[16px] font-semibold text-accent disabled:opacity-50">{checking ? "Checking…" : "Sign in with code"}</button>
            {codeErr && <p className="text-sm text-[var(--red)]">{codeErr}</p>}
          </form>
          <p className="text-[13px] text-dim">Any code from the last 2 hours works.</p>
          {/* November 13 (Connie: "doesn't send the email and doesn't ask for my email anymore"): a clear way to get a new one. */}
          <div className="flex flex-col gap-1.5 rounded-[14px] border border-border p-3">
            <p className="text-[13px] text-[#a8a8a8]">No email? Check spam, then:</p>
            <button type="button" disabled={resend === "sending"} onClick={sendAgain} className="min-h-11 rounded-xl bg-[#1d1d1d] text-[15px] font-semibold disabled:opacity-60">
              {resend === "sending" ? "Sending…" : resend === "sent" ? "Sent ✓ Check your email" : "Send me a new email"}
            </button>
            {resendMsg && <p className="text-sm text-[var(--red)]">{resendMsg}</p>}
            <button type="button" onClick={() => { forget(); setCode(""); setCodeErr(""); setState("idle"); }} className="min-h-11 text-sm text-accent">Wrong email? Change it</button>
            <p className="text-[12px] text-dim">Still stuck? Text Michael and he&apos;ll send you a code.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-16 space-y-2.5">
            <h1 className={`${display} text-[34px] font-semibold leading-tight`}>Welcome back</h1>
            <p className="text-[15px] leading-relaxed text-[#a8a8a8]">Enter the email you joined with. I&apos;ll send you a sign-in link. No password needed.</p>
          </div>
          {homeNote && <div className="mt-5">{homeNote}</div>}
          <form onSubmit={send} className="mt-7 flex flex-col gap-3.5">
            <label htmlFor="email" className="text-[13px] text-[#a8a8a8]">Email</label>
            <input id="email" type="email" required autoComplete="email" autoCapitalize="none" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)}
              className="-mt-2 min-h-[52px] rounded-[14px] border border-[#2a2a2a] bg-card px-4 text-[17px] outline-none focus:border-accent" />
            <button disabled={state === "sending"}
              className="min-h-[54px] rounded-[14px] bg-accent text-[17px] font-semibold text-black disabled:opacity-60">
              {state === "sending" ? "Sending…" : "Send my sign-in link"}
            </button>
            {state === "error" && <p className="text-sm text-[var(--red)]">{message}</p>}
            <button type="button" onClick={() => { if (/^\S+@\S+\.\S+$/.test(email.trim())) setState("sent"); else { setState("error"); setMessage("Type your email first, then tap this again."); } }}
              className="min-h-11 text-sm text-accent">I already have a code</button>
          </form>
        </>
      )}
      <div className="mt-auto space-y-1.5 pt-10 text-center">
        <p className="text-[13px] text-dim">New to DWTP? Your login is ready the day you join.</p>
        <p className="text-xs uppercase tracking-[0.15em] text-dim">Straight Up Fitness</p>
      </div>
    </main>
  );
}
