/**
 * December 14 (Michael): reading his GoHighLevel account (read only) to move everything into the app.
 * GHL_TOKEN in Vercel: a Private Integration key with "view" scopes. The sub-account id is in app_config
 * (ghl_location_id), so it isn't in the code.
 */
import "server-only";
import { adminClient } from "./supabase/admin";

const BASE = "https://services.leadconnectorhq.com";

export async function ghlLocation() {
  const { data } = await adminClient().from("app_config").select("value").eq("key", "ghl_location_id").maybeSingle();
  return (data?.value as string | undefined) ?? null;
}

export async function ghl<T = unknown>(path: string, init: { method?: string; body?: unknown; version?: string } = {}): Promise<T> {
  const token = process.env.GHL_TOKEN?.replace(/\s+/g, "");
  if (!token) throw new Error("GHL_TOKEN is not set in Vercel.");
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${BASE}${path}`, {
      method: init.method ?? "GET", body: init.body ? JSON.stringify(init.body) : undefined,
      headers: { Authorization: `Bearer ${token}`, Version: init.version ?? "2021-07-28", Accept: "application/json", "Content-Type": "application/json" },
    });
    if (r.status === 429 && attempt < 4) { await new Promise((res) => setTimeout(res, 1500 * (attempt + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${path} → ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
    return j as T;
  }
}

/** Every contact (past the 10,000 limit of normal paging), 500 at a time. */
export async function ghlContacts(loc: string) {
  type C = { id: string; email?: string; phone?: string; firstName?: string; lastName?: string; tags?: string[]; dnd?: boolean;
    dndSettings?: Record<string, { status?: string }>; dateAdded?: string; source?: string; searchAfter?: unknown[] };
  const all: C[] = [];
  let after: unknown[] | undefined;
  for (let i = 0; i < 100; i++) {
    const j = await ghl<{ contacts?: C[] }>("/contacts/search", { method: "POST", body: { locationId: loc, pageLimit: 500, ...(after ? { searchAfter: after } : {}) } });
    const list = j.contacts ?? [];
    all.push(...list);
    if (list.length < 500) break;
    after = list[list.length - 1].searchAfter;
    if (!after) break;
  }
  return all;
}
