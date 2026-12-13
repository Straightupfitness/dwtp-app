"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function coach() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}

/** What can be saved in each KPI table (anything else is ignored). */
const FIELDS = {
  kpi_expenses: { name: "text", category: "text", amount: "num", frequency: "text", canceling: "bool", notes: "text", position: "int", draw_day: "int" },
  kpi_slots: { name: "text", rent: "num", plan_2027: "num", plan_note: "text", position: "int" },
  kpi_clients: { name: "text", slot_id: "text", monthly: "num", paid_amount: "num", paid_weeks: "int", expires_on: "date", renewal_offer: "num", notes: "text", position: "int", started_on: "date", pay_day: "int" },
  kpi_payments: { name: "text", client_id: "text", amount: "num", paid_on: "date", notes: "text" },
} as const;
export type KpiTable = keyof typeof FIELDS;

function clean(table: KpiTable, data: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, kind] of Object.entries(FIELDS[table])) {
    if (!(k in data)) continue;
    const v = data[k];
    if (kind === "bool") out[k] = !!v;
    else if (kind === "num" || kind === "int") {
      const s = String(v ?? "").replace(/[$,\s]/g, "");
      const n = s === "" ? null : Number(s);
      out[k] = n === null || Number.isNaN(n) ? (k === "amount" || k === "rent" ? 0 : null) : kind === "int" ? Math.round(n) : n;
    } else if (kind === "date") out[k] = /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? v : null;
    else out[k] = String(v ?? "").trim().slice(0, 2000) || null;
  }
  return out;
}

/** November 17: add or change one row on the KPIs tab. */
export async function saveKpi(table: KpiTable, id: string | null, data: Record<string, unknown>) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  if (!(table in FIELDS)) return { error: "Unknown table" };
  const row = clean(table, data);
  // December 12 (Michael): dragging a client to another time slot saves only slot_id, so only ask for a name when adding
  // a row or when the name itself is being changed (this was what made the drag bounce back).
  if ("name" in FIELDS[table] && (!id || "name" in row) && !row.name && table !== "kpi_payments") return { error: "Give it a name." };
  let { error } = id ? await db.from(table).update(row).eq("id", id) : await db.from(table).insert(row);
  // December 13: blank "Pays per month" is saved as empty (SQL 0065). Before that SQL runs, save it as 0 like before.
  if (error && /null value in column "monthly"/.test(error.message) && table === "kpi_clients") {
    row.monthly = 0;
    ({ error } = id ? await db.from(table).update(row).eq("id", id) : await db.from(table).insert(row));
  }
  // November 29: a newer column whose SQL hasn't run yet (e.g. pay_day before SQL 42): save everything else.
  const col = error?.message.match(/column "?(?:\w+\.)?(\w+)"? (?:of relation "\w+" )?does not exist|Could not find the '(\w+)' column/);
  const missingCol = col?.[1] ?? col?.[2];
  if (error && missingCol && missingCol in row) {
    delete row[missingCol];
    ({ error } = id ? await db.from(table).update(row).eq("id", id) : await db.from(table).insert(row));
  }
  if (error) return { error: /does not exist|schema cache/i.test(error.message) ? "Run the KPIs SQL file in Supabase first." : error.message };
  revalidatePath("/coach/kpis");
  return { ok: true };
}

export async function deleteKpi(table: KpiTable, id: string) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  if (!(table in FIELDS)) return { error: "Unknown table" };
  const { error } = await db.from(table).delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/coach/kpis");
  return { ok: true };
}

/**
 * November 29 (Michael): a client who stops moves to Leads instead of being deleted. Her lead is marked
 * Source "Former client" (online or in person and her time slot carried over, plus what she paid in the notes),
 * her past payments keep her name, and she comes off the KPIs.
 */
export async function moveClientToLeads(id: string) {
  const db = await coach();
  if (!db) return { error: "Coach only" };
  const { data: c, error: e1 } = await db.from("kpi_clients").select("*").eq("id", id).single();
  if (e1 || !c) return { error: e1?.message ?? "Client not found" };
  const slot = c.slot_id ? (await db.from("kpi_slots").select("name").eq("id", c.slot_id).single()).data?.name ?? null : null;
  const online = !!slot && /online/i.test(slot);
  const [first, ...rest] = String(c.name ?? "").trim().split(/\s+/);
  const money = (x: unknown) => `$${Math.round(Number(x) || 0).toLocaleString("en-US")}`;
  const was = [
    Number(c.monthly) ? `${money(c.monthly)}/mo` : Number(c.paid_amount) ? `paid in full ${money(c.paid_amount)}${c.paid_weeks ? ` for ${c.paid_weeks} weeks` : ""}` : null,
    c.started_on ? `signed up ${c.started_on}` : null,
    c.expires_on ? `paid until ${c.expires_on}` : null,
  ].filter(Boolean).join(", ");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const notes = [`Former client (moved from KPIs ${today})${was ? `: ${was}` : ""}.`, c.notes].filter(Boolean).join("\n");
  const { error: e2 } = await db.from("leads").insert({
    first_name: first ?? "", last_name: rest.join(" "), source: "manual", lead_source: "Former client",
    lead_type: slot ? (online ? "online" : "in_person") : null, time_slot: slot && !online ? slot : null, notes,
  });
  if (e2) return { error: e2.message };
  // Her past payments keep her name once she's off the KPIs.
  await db.from("kpi_payments").update({ name: c.name }).eq("client_id", id).eq("name", "");
  const { error: e3 } = await db.from("kpi_clients").delete().eq("id", id);
  if (e3) return { error: e3.message };
  revalidatePath("/coach/kpis");
  revalidatePath("/coach/leads");
  return { ok: true };
}
