import { NextResponse } from "next/server";
import { coachDb } from "@/lib/coach-api";
import { ghl, ghlContacts, ghlLocation } from "@/lib/ghl";

export const maxDuration = 60;

/**
 * December 14 (Michael): what's in his GoHighLevel account, read only. ?part=setup (workflows, funnels and pages,
 * forms, surveys, calendars, pipelines, tags, custom fields, campaigns, email templates) or ?part=contacts
 * (counts: total, with email, unsubscribed, by tag). Nothing in GoHighLevel changes.
 */
export async function GET(req: Request) {
  if (!(await coachDb())) return NextResponse.json({ error: "Coach only" }, { status: 403 });
  const loc = await ghlLocation();
  if (!loc) return NextResponse.json({ error: "No GoHighLevel sub-account id saved" }, { status: 400 });
  const part = new URL(req.url).searchParams.get("part") ?? "setup";
  const safe = async <T,>(name: string, f: () => Promise<T>) => { try { return await f(); } catch (e) { return { error: `${name}: ${(e as Error).message}` }; } };

  if (part === "contacts") {
    const all = await ghlContacts(loc);
    const tags: Record<string, number> = {};
    let email = 0, phone = 0, dnd = 0, dndEmail = 0;
    for (const c of all) {
      if (c.email) email++;
      if (c.phone) phone++;
      if (c.dnd) dnd++;
      if (c.dnd || c.dndSettings?.Email?.status === "active") dndEmail++;
      for (const t of c.tags ?? []) tags[t] = (tags[t] ?? 0) + 1;
    }
    return NextResponse.json({ total: all.length, withEmail: email, withPhone: phone, dndAll: dnd, dndEmail, tags: Object.entries(tags).sort((a, b) => b[1] - a[1]) });
  }

  const [workflows, funnels, forms, surveys, calendars, pipelines, tags, fields, campaigns, templates] = await Promise.all([
    safe("workflows", () => ghl<{ workflows: unknown[] }>(`/workflows/?locationId=${loc}`)),
    safe("funnels", async () => {
      const out: { _id: string; name: string; steps?: unknown[]; type?: string; updatedAt?: string; domainName?: string; url?: string }[] = [];
      for (let offset = 0; offset < 2000; offset += 50) {
        const j = await ghl<{ funnels: typeof out; count: number }>(`/funnels/funnel/list?locationId=${loc}&limit=50&offset=${offset}`);
        out.push(...(j.funnels ?? []));
        if ((j.funnels ?? []).length < 50) break;
      }
      return out;
    }),
    safe("forms", () => ghl(`/forms/?locationId=${loc}&limit=50`)),
    safe("surveys", () => ghl(`/surveys/?locationId=${loc}&limit=50`)),
    safe("calendars", () => ghl(`/calendars/?locationId=${loc}`)),
    safe("pipelines", () => ghl(`/opportunities/pipelines?locationId=${loc}`)),
    safe("tags", () => ghl(`/locations/${loc}/tags`)),
    safe("customFields", () => ghl(`/locations/${loc}/customFields`)),
    safe("campaigns", () => ghl(`/campaigns/?locationId=${loc}`)),
    safe("templates", () => ghl(`/emails/builder?locationId=${loc}&limit=100`)),
  ]);
  return NextResponse.json({ workflows, funnels, forms, surveys, calendars, pipelines, tags, fields, campaigns, templates });
}
