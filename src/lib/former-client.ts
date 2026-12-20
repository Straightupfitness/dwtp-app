import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * December 20 (Michael): one move for a client who stops, wherever he starts it (her page, the Clients list or the
 * KPIs). Her lead gets Source "Former client", online / in person and her time slot from the KPIs, what she paid and
 * when she started. Her old lead (same email, phone or name) is reused. She comes off the KPIs (her past payments keep
 * her name) and off his Clients list (status "cancelled": no reminders, nothing deleted, Restore brings her back).
 */
export async function moveToFormerClient(db: SupabaseClient, ids: { profileId?: string | null; kpiId?: string | null }): Promise<{ error?: string; ok?: boolean }> {
  const { data: kpi } = ids.kpiId
    ? await db.from("kpi_clients").select("*").eq("id", ids.kpiId).maybeSingle()
    : ids.profileId ? await db.from("kpi_clients").select("*").eq("profile_id", ids.profileId).limit(1).maybeSingle() : { data: null };
  const profileId = ids.profileId ?? (kpi?.profile_id as string | null) ?? null;
  const { data: p } = profileId
    ? await db.from("profiles").select("id, full_name, email, phone, plan, program_start, role").eq("id", profileId).maybeSingle()
    : { data: null };
  if (!kpi && !p) return { error: "Client not found." };
  const name = String((p?.full_name as string | null) ?? kpi?.name ?? "").trim();
  const [first, ...rest] = name.split(/\s+/);

  const slot = kpi?.slot_id ? (await db.from("kpi_slots").select("name").eq("id", kpi.slot_id).maybeSingle()).data?.name as string | undefined ?? null : null;
  const online = !!slot && /online/i.test(slot);
  const money = (x: unknown) => `$${Math.round(Number(x) || 0).toLocaleString("en-US")}`;
  const was = [
    Number(kpi?.monthly) ? `${money(kpi!.monthly)}/mo` : Number(kpi?.paid_amount) ? `paid in full ${money(kpi!.paid_amount)}${kpi!.paid_weeks ? ` for ${kpi!.paid_weeks} weeks` : ""}` : null,
    p?.plan ? `plan: ${p.plan}` : null,
    kpi?.started_on ? `signed up ${kpi.started_on}` : p?.program_start ? `started ${p.program_start}` : null,
    kpi?.expires_on ? `paid until ${kpi.expires_on}` : null,
    slot ? (online ? "online" : `in person, ${slot}`) : null,
  ].filter(Boolean).join(", ");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const line = [`Former client (moved ${today})${was ? `: ${was}` : ""}.`, kpi?.notes].filter(Boolean).join("\n");

  // Her old lead, if she was one.
  const email = (p?.email as string | null)?.trim().toLowerCase() || null;
  const digits = String(p?.phone ?? "").replace(/\D/g, "").slice(-10);
  const { data: leads } = await db.from("leads").select("id, first_name, last_name, email, phone, notes");
  const full = (l: { first_name: string | null; last_name: string | null }) => `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim().toLowerCase();
  const old = (leads ?? []).find((l) => (email && String(l.email ?? "").trim().toLowerCase() === email)
    || (digits.length === 10 && String(l.phone ?? "").replace(/\D/g, "").slice(-10) === digits))
    ?? (name.includes(" ") ? (leads ?? []).find((l) => full(l) === name.toLowerCase()) : undefined);
  const where = slot ? { lead_type: online ? "online" : "in_person", time_slot: online ? null : slot } : {};
  const { error: e1 } = old
    ? await db.from("leads").update({ lead_source: "Former client", ...where, notes: [line, old.notes].filter(Boolean).join("\n"), updated_at: new Date().toISOString() }).eq("id", old.id)
    : await db.from("leads").insert({ first_name: first ?? "", last_name: rest.join(" "), email, phone: (p?.phone as string | null) ?? null, source: "manual", lead_source: "Former client", ...where, notes: line });
  if (e1) return { error: /does not exist|schema cache/i.test(e1.message) ? "Run the leads SQL files in Supabase first." : e1.message };

  if (kpi) {
    await db.from("kpi_payments").update({ name: kpi.name }).eq("client_id", kpi.id).eq("name", "");
    const { error } = await db.from("kpi_clients").delete().eq("id", kpi.id);
    if (error) return { error: error.message };
  }
  if (p && p.role === "client") {
    const { error } = await db.from("profiles").update({ status: "cancelled" }).eq("id", p.id).eq("role", "client");
    if (error) return { error: error.message };
  }
  return { ok: true };
}
