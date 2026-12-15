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

export async function ghl<T = unknown>(path: string, init: { method?: string; body?: unknown; version?: string; write?: boolean } = {}): Promise<T> {
  // December 14: changes (only marking unsubscribes) use a second key with just "Contacts (edit)", GHL_WRITE_TOKEN,
  // because GoHighLevel doesn't let a key's permissions change after it's made.
  const token = (init.write ? process.env.GHL_WRITE_TOKEN : process.env.GHL_TOKEN)?.replace(/\s+/g, "");
  if (!token && init.write) throw new Error("GHL_WRITE_TOKEN is not set in Vercel.");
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

/**
 * One step of the contacts import: up to 2,000 contacts after `after` (GoHighLevel's paging marker), saved into the
 * app's contacts. Returns the next marker (null when done).
 */
export async function ghlImportStep(loc: string, after: unknown[] | null) {
  type C = { id: string; email?: string; phone?: string; firstName?: string; lastName?: string; tags?: string[]; dnd?: boolean;
    dndSettings?: Record<string, { status?: string }>; dateAdded?: string; searchAfter?: unknown[] };
  const got: C[] = [];
  let next: unknown[] | null = after, total: number | null = null, done = false;
  for (let i = 0; i < 4; i++) {
    const j = await ghl<{ contacts?: C[]; total?: number }>("/contacts/search", { method: "POST", body: { locationId: loc, pageLimit: 500, ...(next ? { searchAfter: next } : {}) } });
    const list = j.contacts ?? [];
    if (typeof j.total === "number") total = j.total;
    got.push(...list);
    next = list.length ? list[list.length - 1].searchAfter ?? null : null;
    if (list.length < 500 || !next) { done = true; break; }
  }
  const seen = new Set<string>();
  const rows = got.flatMap((c) => {
    const email = (c.email ?? "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seen.has(email)) return [];
    seen.add(email);
    const unsub = !!c.dnd || c.dndSettings?.Email?.status === "active";
    return [{ email, first: c.firstName ?? "", last: c.lastName ?? "", phone: c.phone ?? "", tags: c.tags ?? [], unsub, ghl_id: c.id, added: c.dateAdded ?? "" }];
  });
  let saved = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const { data, error } = await adminClient().rpc("import_contacts", { rows: rows.slice(i, i + 1000) });
    if (error) throw new Error(`saving contacts: ${error.message}`);
    saved += Number(data ?? 0);
  }
  return { read: got.length, saved, total, next: done ? null : next };
}
