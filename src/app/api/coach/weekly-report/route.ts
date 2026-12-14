import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";
import { buildWeeklyReport, sendWeeklyReport } from "@/lib/weekly-report";

/** December 13: Michael's weekly report, to look at now (?send=1 also emails it to him). */
export async function GET(req: Request) {
  if (!(await coachDb())) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const send = new URL(req.url).searchParams.get("send") === "1";
  const r = send ? await sendWeeklyReport() : await buildWeeklyReport();
  return new NextResponse(`${r.html}${send ? `<p style="font-family:system-ui;color:#060">Emailed (${(r as { sent?: number }).sent ?? 0}).</p>` : ""}`, { headers: { "content-type": "text/html; charset=utf-8" } });
}
