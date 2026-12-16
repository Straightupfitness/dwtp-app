import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";
import { mgDomain } from "@/lib/email";

export const maxDuration = 60;

/**
 * December 16: how many copies of one email Mailgun took for each person (from Mailgun's own log), for a time window.
 * Used once to find who got the holiday email more than once. Coach only, read-only.
 */
export async function GET(req: Request) {
  if (!(await coachDb())) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const u = new URL(req.url);
  const b = u.searchParams.get("b") ?? "", from = Number(u.searchParams.get("from")), to = Number(u.searchParams.get("to"));
  if (!/^[0-9a-f-]{36}$/.test(b) || !from || !to || to <= from) return NextResponse.json({ error: "b, from, to" }, { status: 400 });
  const key = process.env.MAILGUN_API_KEY?.trim();
  if (!key) return NextResponse.json({ error: "No Mailgun key" }, { status: 503 });
  const base = process.env.MAILGUN_REGION?.trim().toLowerCase() === "eu" ? "https://api.eu.mailgun.net" : "https://api.mailgun.net";
  const auth = { Authorization: `Basic ${Buffer.from(`api:${key}`).toString("base64")}` };
  let url: string | null = `${base}/v3/${mgDomain()}/events?${new URLSearchParams({ event: "accepted", begin: String(from), end: String(to), ascending: "yes", limit: "300" })}`;
  const copies: Record<string, number> = {};
  let events = 0, pages = 0;
  const t0 = Date.now();
  while (url && pages < 60 && Date.now() - t0 < 50_000) {
    const r = await fetch(url, { headers: auth });
    if (!r.ok) return NextResponse.json({ error: `Mailgun said ${r.status}: ${(await r.text()).slice(0, 200)}`, copies, events, pages }, { status: 502 });
    const j = (await r.json()) as { items: { recipient?: string; "user-variables"?: { broadcast?: string } }[]; paging?: { next?: string } };
    pages++;
    if (!j.items.length) break;
    for (const it of j.items) {
      const v = it["user-variables"];
      const who = it.recipient?.toLowerCase(); // a batch send carries each person's id in recipient variables, so go by address
      if (v?.broadcast !== b || !who) continue;
      events++;
      copies[who] = (copies[who] ?? 0) + 1;
    }
    url = j.paging?.next ?? null;
  }
  const people = Object.keys(copies).length;
  const hist: Record<number, number> = {};
  for (const n of Object.values(copies)) hist[n] = (hist[n] ?? 0) + 1;
  return NextResponse.json({ events, people, hist, pages, done: !url || pages >= 60 ? "check" : "time", copies });
}
