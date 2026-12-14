/**
 * December 13 (Michael): his weekly business report, emailed Sunday at 8 am (Los Angeles time). Covers the week that
 * just ended (Sunday to Saturday) next to the week before: his daily numbers (calls booked and held, sales, content
 * posted), checkout-page sales, new clients, new leads and check-ins.
 */
import "server-only";
import { adminClient } from "./supabase/admin";
import { appUrl } from "./invite";
import { sendEmail } from "./notify";
import { laNow } from "./pay";

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nice = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const usd = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
/** Midnight in Los Angeles at the start of a date, as a UTC time (8 hours ahead in winter, 7 in summer). */
const laStart = (iso: string) => {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23" }).format(new Date(`${iso}T12:00:00Z`)));
  return new Date(`${iso}T${String(12 - h).padStart(2, "0")}:00:00Z`).toISOString();
};

type Week = { from: string; to: string; booked: number; held: number; posted: number; checkout: number; checkoutCount: number; other: number; logged: number; newClients: number; leads: number; checkins: number };

async function week(from: string): Promise<Week> {
  const db = adminClient();
  const to = addDays(from, 6), start = laStart(from), end = laStart(addDays(from, 7));
  const [daily, orders, clients, leads, checkins] = await Promise.all([
    db.from("kpi_daily").select("calls_booked, calls_held, other_revenue, content_posted").gte("day", from).lte("day", to),
    db.from("checkout_orders").select("amount_cents").eq("status", "paid").gte("paid_at", start).lt("paid_at", end),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "client").gte("created_at", start).lt("created_at", end),
    db.from("leads").select("id", { count: "exact", head: true }).gte("created_at", start).lt("created_at", end),
    db.from("checkins").select("id", { count: "exact", head: true }).gte("submitted_at", start).lt("submitted_at", end),
  ]);
  const d = daily.data ?? [];
  const sum = (k: "calls_booked" | "calls_held" | "content_posted" | "other_revenue") => d.reduce((a, r) => a + Number(r[k] ?? 0), 0);
  const o = orders.data ?? [];
  return {
    from, to, booked: sum("calls_booked"), held: sum("calls_held"), posted: sum("content_posted"), other: sum("other_revenue"), logged: d.length,
    checkout: o.reduce((a, r) => a + Number(r.amount_cents) / 100, 0), checkoutCount: o.length,
    newClients: clients.count ?? 0, leads: leads.count ?? 0, checkins: checkins.count ?? 0,
  };
}

/** The report for the week ending the Saturday before `today` (a Los Angeles date). */
export async function buildWeeklyReport(today = laNow().date) {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const lastSunday = addDays(today, -dow - 7); // the Sunday that started last week
  const [w, prev] = await Promise.all([week(lastSunday), week(addDays(lastSunday, -7))]);
  const rate = (a: Week) => (a.booked ? `${Math.round((a.held / a.booked) * 100)}%` : "–");
  const change = (a: number, b: number, money = false) => {
    if (a === b) return "same as the week before";
    const diff = a - b;
    return `${diff > 0 ? "▲" : "▼"} ${money ? usd(Math.abs(diff)) : Math.abs(diff)} vs ${money ? usd(b) : b} the week before`;
  };
  const rows: [string, string, string][] = [
    ["Assessment calls booked", String(w.booked), change(w.booked, prev.booked)],
    ["Calls held", String(w.held), change(w.held, prev.held)],
    ["Show rate (held ÷ booked)", rate(w), `${rate(prev)} the week before`],
    ["Sales revenue", usd(w.checkout + w.other), change(w.checkout + w.other, prev.checkout + prev.other, true)],
    ["  from checkout pages", `${usd(w.checkout)} (${w.checkoutCount} sale${w.checkoutCount === 1 ? "" : "s"})`, ""],
    ["  other sales you logged", usd(w.other), ""],
    ["Content posted", String(w.posted), change(w.posted, prev.posted)],
    ["New clients in the app", String(w.newClients), change(w.newClients, prev.newClients)],
    ["New leads", String(w.leads), change(w.leads, prev.leads)],
    ["Check-ins submitted", String(w.checkins), change(w.checkins, prev.checkins)],
  ];
  const title = `Your week: ${nice(w.from)} – ${nice(w.to)}`;
  const missing = 7 - w.logged;
  const text = [
    title, "",
    ...rows.map(([k, v, c]) => `${k}: ${v}${c ? ` (${c})` : ""}`), "",
    missing > 0 ? `You logged your numbers on ${w.logged} of 7 days.` : "You logged your numbers every day. =)",
    `Log or fix a day: ${appUrl()}/coach/plan`,
  ].join("\n");
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;color:#111;max-width:560px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#b86e00;margin:0">Weekly report</p>
<h1 style="font-size:24px;margin:4px 0 16px">${esc(title)}</h1>
<table style="border-collapse:collapse;width:100%;font-size:15px">${rows.map(([k, v, c]) => {
    const sub = k.startsWith("  ");
    return `<tr style="border-bottom:1px solid #eee"><td style="padding:8px 4px;${sub ? "padding-left:20px;color:#666;font-size:13px" : ""}">${esc(k.trim())}</td><td style="padding:8px 4px;text-align:right;font-weight:${sub ? 400 : 700};${sub ? "color:#666;font-size:13px" : ""}">${esc(v)}</td><td style="padding:8px 4px;text-align:right;color:#666;font-size:12px">${esc(c)}</td></tr>`;
  }).join("")}</table>
<p style="font-size:14px;color:#444;margin-top:16px">${missing > 0 ? `You logged your numbers on ${w.logged} of 7 days.` : "You logged your numbers every day. =)"} <a href="${appUrl()}/coach/plan" style="color:#b86e00">Log or fix a day</a></p>
</div>`;
  return { subject: title, text, html, week: w };
}

/** Sends it to Michael (every coach account). */
export async function sendWeeklyReport(today?: string) {
  const db = adminClient();
  const r = await buildWeeklyReport(today);
  const { data: coaches } = await db.from("profiles").select("email, full_name").eq("role", "coach");
  let sent = 0;
  for (const c of coaches ?? []) if (c.email && await sendEmail(c.email as string, r.subject, r.text, undefined, r.html)) sent++;
  return { ...r, sent };
}
