"use client";
/** Ka-ching and confetti when she earns Capacity Points. Sound can be turned off under Me; confetti respects reduced motion. */
const SOUND_KEY = "dwtp-sound";
export type Sound = "ka-ching" | "quiz-passed" | "checkin-sent" | "wrong-answer" | "habit-done" | "set-done" | "rest-over";

export function soundOn() {
  try { return localStorage.getItem(SOUND_KEY) !== "off"; } catch { return true; }
}
export function setSound(on: boolean) {
  try { localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch { /* private mode */ }
}

/**
 * Michael's sounds (October 27): ka-ching for a right answer, quiz-passed for the answer that passes the quiz,
 * wrong-answer for a wrong one, habit-done for checking off a habit, checkin-sent for sending her check-in.
 * Workouts (October 28): set-done (a plate clink) when she checks off a set, rest-over (a timer double beep) when rest ends.
 *
 * November 2: played through Web Audio as "ambient" sound, so they mix with her music instead of stopping it
 * (an <audio> element takes over the phone's audio and paused Spotify, sometimes for good), and so the rest
 * timer can ding on its own after she has tapped once (iPhone blocked the old ding because no tap started it).
 */
let ctx: AudioContext | null = null;
const buffers: Partial<Record<Sound, Promise<AudioBuffer>>> = {};
function audio() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "ambient"; // mix with her music; quiet when the ringer is off (iPhone)
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      ctx = AC ? new AC() : null;
    } catch { ctx = null; }
  }
  return ctx;
}
function load(name: Sound) {
  const c = audio();
  if (!c) return null;
  return (buffers[name] ??= fetch(`/sounds/${name}.mp3`).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)));
}
/** Call from a tap (starting a workout): wakes the sound up and loads these sounds, so later dings work on their own. */
export function primeSounds(names: Sound[]) {
  const c = audio();
  if (c && c.state !== "running") void c.resume().catch(() => {});
  names.forEach((n) => void load(n)?.catch(() => {}));
}
export function play(name: Sound) {
  if (!soundOn()) return;
  const c = audio(), buf = load(name);
  if (!c || !buf) return;
  if (c.state !== "running") void c.resume().catch(() => {});
  buf.then((b) => {
    const src = c.createBufferSource(), gain = c.createGain();
    src.buffer = b; gain.gain.value = 0.85;
    src.connect(gain).connect(c.destination);
    src.start();
  }).catch(() => { /* no sound */ });
}
export const kaChing = () => play("ka-ching");

/** A short burst of gold confetti from an element (or the middle of the screen). */
export function confetti(from?: Element | null) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = from?.getBoundingClientRect();
  const ox = r ? r.left + r.width / 2 : window.innerWidth / 2, oy = r ? r.top + r.height / 2 : window.innerHeight / 3;
  const c = document.createElement("canvas");
  const dpr = window.devicePixelRatio || 1;
  c.width = window.innerWidth * dpr; c.height = window.innerHeight * dpr;
  Object.assign(c.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "60" });
  document.body.appendChild(c);
  const ctx = c.getContext("2d")!;
  ctx.scale(dpr, dpr);
  const colors = ["#f5a623", "#ffcc75", "#fff3d6", "#22c55e", "#818cf8"];
  const bits = Array.from({ length: 70 }, () => {
    const a = Math.random() * Math.PI * 2, v = 4 + Math.random() * 7;
    return { x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, s: 4 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.35 };
  });
  const t0 = performance.now();
  const frame = (t: number) => {
    const k = (t - t0) / 1400;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const b of bits) {
      b.vy += 0.28; b.vx *= 0.985; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.fillStyle = b.c;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
      if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.s / 2, 0, Math.PI * 2); ctx.fill(); } else ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
      ctx.restore();
    }
    if (k < 1) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}

export function celebrate(sound: Sound | null, from?: Element | null) { if (sound) play(sound); confetti(from); }

/** She already celebrated these points where she earned them, so the Today counter doesn't celebrate them twice. */
export function markSeen(points: number) {
  try {
    const v = localStorage.getItem("dwtp-cps-seen");
    if (v !== null && Number.isFinite(Number(v))) localStorage.setItem("dwtp-cps-seen", String(Number(v) + points));
  } catch { /* private mode */ }
}

/**
 * December 13 (Michael): a big celebration when a new client lands on Start here right after paying: gold confetti
 * raining across the whole screen for a few seconds, after a burst from the middle.
 */
export function confettiShower(ms = 4200) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  confetti();
  const c = document.createElement("canvas");
  const dpr = window.devicePixelRatio || 1, W = window.innerWidth, H = window.innerHeight;
  c.width = W * dpr; c.height = H * dpr;
  Object.assign(c.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "60" });
  document.body.appendChild(c);
  const ctx = c.getContext("2d")!;
  ctx.scale(dpr, dpr);
  const colors = ["#f5a623", "#ffcc75", "#fff3d6", "#ffffff", "#22c55e", "#818cf8", "#f472b6"];
  const make = (y: number) => ({ x: Math.random() * W, y, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, s: 6 + Math.random() * 6,
    rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, sway: Math.random() * 6, c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.3 });
  const bits = Array.from({ length: Math.round(Math.min(220, W / 2.2)) }, () => make(-Math.random() * H));
  const t0 = performance.now();
  const frame = (t: number) => {
    const el = t - t0, fade = el > ms ? Math.max(0, 1 - (el - ms) / 900) : 1;
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = fade;
    for (const b of bits) {
      b.x += b.vx + Math.sin((el / 400) + b.sway); b.y += b.vy; b.rot += b.vr;
      if (b.y > H + 20 && el < ms) Object.assign(b, make(-20));
      ctx.fillStyle = b.c;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
      if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.s / 2, 0, Math.PI * 2); ctx.fill(); } else ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
      ctx.restore();
    }
    if (fade > 0) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}
