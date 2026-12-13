"use client";
import { useMemo, useState, useTransition } from "react";
import { Grip, useDnd } from "@/components/useDnd";
import { deleteKpi, moveClientToLeads, saveKpi, type KpiTable } from "./actions";
import { Matrix, usePlan } from "./Planner";
import type { CalEvent, PlanItem } from "./items";

type Expense = { id: string; name: string; category: "business" | "personal"; amount: number; frequency: "weekly" | "biweekly" | "monthly" | "yearly"; canceling: boolean; notes: string | null; position: number; draw_day?: number | null };
type Slot = { id: string; name: string; rent: number; plan_2027: number | null; plan_note: string | null; position: number };
type Client = { id: string; slot_id: string | null; name: string; monthly: number | null; paid_amount: number | null; paid_weeks: number | null; expires_on: string | null; renewal_offer: number | null; notes: string | null; position: number; started_on?: string | null; created_at?: string; pay_day?: number | null };
type Payment = { id: string; client_id: string | null; name: string; amount: number; paid_on: string; notes: string | null };
export type Data = { expenses: Expense[]; slots: Slot[]; clients: Client[]; payments: Payment[]; leads: (string | null)[]; today: string; items: PlanItem[]; planReady: boolean; events: CalEvent[] };

const n = (x: unknown) => Number(x ?? 0) || 0;
const money = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toLocaleString("en-US", { maximumFractionDigits: Math.abs(x) % 1 ? 2 : 0, minimumFractionDigits: Math.abs(x) % 1 ? 2 : 0 })}`;
const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, yearly: 1 / 12 } as const;
const perMonth = (e: Expense) => Math.round(n(e.amount) * PER_MONTH[e.frequency] * 100) / 100;
const dateNice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const isOnline = (s: Slot | undefined) => !!s && /online/i.test(s.name);
const addDaysTo = (d: string, days: number) => new Date(Date.parse(d + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
const monthsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / (86_400_000 * 30.44));
/** When she signed up: the date he entered, or worked out from when it expires and how long she paid for. */
const startOf = (c: Client) => c.started_on ?? (c.expires_on && c.paid_weeks ? addDaysTo(c.expires_on, -7 * c.paid_weeks) : c.created_at?.slice(0, 10) ?? null);
const byDay = (a: Expense, b: Expense) => (a.draw_day ?? 99) - (b.draw_day ?? 99) || perMonth(b) - perMonth(a);
const ordinal = (x: number) => `${x}${x % 10 === 1 && x !== 11 ? "st" : x % 10 === 2 && x !== 12 ? "nd" : x % 10 === 3 && x !== 13 ? "rd" : "th"}`;

type Field = { k: string; label: string; kind: "text" | "num" | "date" | "area" | "bool" | "select"; options?: [string, string][]; wide?: boolean };
type Edit = { table: KpiTable; id: string | null; title: string; f: Record<string, unknown> };

/**
 * November 17 (Michael): his KPIs. November 19: rebuilt as big numbers that open when tapped: in-person income (time
 * slots, drag names between them), online income (every client by sign-up date), business and personal expenses (with
 * the day each comes out), net profit; then his action plan, Eisenhower matrix and outline. Tap any row to edit it.
 */
export default function KpiView({ d }: { d: Data }) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const [moveSure, setMoveSure] = useState(false);
  const [pending, start] = useTransition();
  const plan = usePlan(d.items);
  const [expSort, setExpSort] = useState<{ by: "cost" | "az" | "day"; dir: 1 | -1 }>({ by: "cost", dir: 1 });
  // November 29 (Michael): sort clients by name, payment date (day of the month) or amount. Tap again to flip.
  // November 29 (Michael): both client lists share the same columns; tap a column title to sort (tap again to flip).
  const [cSort, setCSort] = useState<{ by: SortBy; dir: 1 | -1 }>({ by: "amount", dir: 1 });
  const sortBy = (by: SortBy) => setCSort((cur) => ({ by, dir: cur.by === by ? (cur.dir === 1 ? -1 : 1) : 1 }));
  const planReady = d.planReady;

  // November 19: drag a client to another time slot. Shown right away; saved in the background.
  const [moved, setMoved] = useState<Record<string, string>>({});
  // Fresh numbers from the server (after a save, or an undo) replace what was shown for the move.
  const [seenClients, setSeenClients] = useState(d.clients);
  if (seenClients !== d.clients) { setSeenClients(d.clients); setMoved({}); }
  const clients = useMemo(() => d.clients.map((c) => (moved[c.id] ? { ...c, slot_id: moved[c.id] } : c)), [d.clients, moved]);
  const dnd = useDnd((id, target) => {
    if (target === "none") return;
    if (clients.find((c) => c.id === id)?.slot_id === target) return;
    setMoved((m) => ({ ...m, [id]: target }));
    start(async () => { const r = await saveKpi("kpi_clients", id, { slot_id: target }); if (r?.error) { setErr(r.error); setMoved((m) => { const n = { ...m }; delete n[id]; return n; }); } });
  });

  const k = useMemo(() => {
    const slotOf = new Map(d.slots.map((s) => [s.id, s]));
    const sum = (xs: Expense[]) => Math.round(xs.reduce((a, e) => a + perMonth(e), 0) * 100) / 100;
    // In person: every time slot that isn't "Online".
    const inSlots = d.slots.filter((s) => !isOnline(s)).map((s) => {
      const list = clients.filter((c) => c.slot_id === s.id);
      const income = list.reduce((a, c) => a + n(c.monthly), 0);
      return { s, list, income, paying: list.filter((c) => n(c.monthly) > 0).length, profit: income - n(s.rent) };
    });
    const inList = inSlots.flatMap((x) => x.list);
    const inIncome = inSlots.reduce((a, x) => a + x.income, 0), rent = inSlots.reduce((a, x) => a + n(x.s.rent), 0);
    const inPaying = inList.filter((c) => n(c.monthly) > 0).length;
    const inFull = inList.filter((c) => !n(c.monthly) && n(c.paid_amount) > 0).length; // November 19: paid in full counts as $0 a month here
    // Online: monthly payers, plus paid-in-full spread over the months she paid for (while it's still running).
    const onSlot = new Set(d.slots.filter(isOnline).map((s) => s.id));
    const onList = clients.filter((c) => c.slot_id && onSlot.has(c.slot_id)).map((c) => {
      const start = startOf(c);
      const running = !!c.paid_amount && (!c.expires_on || c.expires_on >= d.today);
      const months = c.paid_weeks ? c.paid_weeks / (52 / 12) : start && c.expires_on ? Math.max(1, monthsBetween(start, c.expires_on)) : null;
      // December 13 (Michael): a 0 typed in "Pays per month" means count $0 (that money is already spent); blank spreads it.
      const zeroed = c.monthly !== null && c.monthly !== undefined && String(c.monthly) !== "" && n(c.monthly) === 0;
      const spread = running && months && !zeroed ? n(c.paid_amount) / months : 0;
      return { c, start, running, months, perMonth: n(c.monthly) + spread };
    });
    const onIncome = onList.reduce((a, x) => a + x.perMonth, 0);
    const onMonthly = onList.filter((x) => n(x.c.monthly) > 0).length, onFull = onList.filter((x) => !n(x.c.monthly) && x.running).length;
    const loose = clients.filter((c) => !c.slot_id || !slotOf.has(c.slot_id));
    const biz = d.expenses.filter((e) => e.category === "business").sort(byDay), per = d.expenses.filter((e) => e.category === "personal").sort(byDay);
    const bizNow = sum(biz), perNow = sum(per), bizAfter = sum(biz.filter((e) => !e.canceling)), perAfter = sum(per.filter((e) => !e.canceling));
    const net = inIncome - rent + onIncome - bizNow - perNow, netAfter = inIncome - rent + onIncome - bizAfter - perAfter;
    return {
      slotOf, inSlots, inList, inIncome, rent, inPaying, inFull, inFree: inList.length - inPaying - inFull, inAvg: inPaying ? (inIncome - rent) / inPaying : 0,
      onList, onIncome, onMonthly, onFull, onFree: onList.length - onMonthly - onFull, onAvg: onMonthly + onFull ? onIncome / (onMonthly + onFull) : 0,
      loose, biz, per, bizNow, perNow, bizAfter, perAfter, net, netAfter, canceling: d.expenses.filter((e) => e.canceling),
    };
  }, [d, clients]);

  // ── Editing ─────────────────────────────────────────────
  const slotOptions: [string, string][] = [["", "No time slot"], ...d.slots.map((s) => [s.id, s.name] as [string, string])];
  const FORMS: Record<KpiTable, Field[]> = {
    kpi_expenses: [
      { k: "name", label: "Name", kind: "text", wide: true },
      { k: "category", label: "Business or personal", kind: "select", options: [["business", "Business"], ["personal", "Personal"]] },
      { k: "amount", label: "Amount ($)", kind: "num" },
      { k: "frequency", label: "How often", kind: "select", options: [["monthly", "Every month"], ["biweekly", "Every 2 weeks"], ["weekly", "Every week"], ["yearly", "Every year"]] },
      { k: "draw_day", label: "Day of the month it comes out (1–31)", kind: "num" },
      { k: "canceling", label: "Planning to cancel", kind: "bool" },
      { k: "notes", label: "Notes", kind: "area", wide: true },
    ],
    kpi_slots: [
      { k: "name", label: "Time slot (e.g. 5am, Online)", kind: "text", wide: true },
      { k: "rent", label: "Rent per month ($)", kind: "num" },
      { k: "plan_2027", label: "2027 plan: profit per month ($)", kind: "num" },
      { k: "plan_note", label: "2027 plan note", kind: "text", wide: true },
      { k: "position", label: "Order (1 = first)", kind: "num" },
    ],
    kpi_clients: [
      { k: "name", label: "Name", kind: "text", wide: true },
      { k: "slot_id", label: "Time slot", kind: "select", options: slotOptions },
      { k: "monthly", label: "Pays per month ($) · paid in full: blank = spread over the weeks, 0 = count $0", kind: "num" },
      { k: "pay_day", label: "Payment goes through on (day of the month, 1–31)", kind: "num" },
      { k: "paid_amount", label: "Paid in full ($)", kind: "num" },
      { k: "paid_weeks", label: "…for how many weeks", kind: "num" },
      { k: "started_on", label: "Signed up on", kind: "date" },
      { k: "expires_on", label: "Paid until / expires", kind: "date" },
      { k: "renewal_offer", label: "Renewal offer ($)", kind: "num" },
      { k: "notes", label: "Notes", kind: "area", wide: true },
    ],
    kpi_payments: [
      { k: "name", label: "Who / what", kind: "text", wide: true },
      { k: "client_id", label: "Client (optional)", kind: "select", options: [["", "—"], ...d.clients.map((c) => [c.id, c.name] as [string, string])] },
      { k: "amount", label: "Amount ($)", kind: "num" },
      { k: "paid_on", label: "Paid on", kind: "date" },
      { k: "notes", label: "Notes", kind: "area", wide: true },
    ],
  };
  const open = (table: KpiTable, title: string, row?: Record<string, unknown>, defaults: Record<string, unknown> = {}) => {
    const f: Record<string, unknown> = {};
    for (const fl of FORMS[table]) f[fl.k] = row ? (row[fl.k] ?? (fl.kind === "bool" ? false : "")) : (defaults[fl.k] ?? (fl.kind === "bool" ? false : fl.kind === "select" ? fl.options?.[0]?.[0] ?? "" : ""));
    setEdit({ table, id: (row?.id as string) ?? null, title, f }); setErr(""); setSure(false); setMoveSure(false);
  };

  // ── Pieces ──────────────────────────────────────────────
  const add = "inline-flex min-h-9 items-center rounded-lg border border-dashed border-[#3a3a3a] px-3 text-[13px] font-semibold text-accent";
  return (
    <div className="space-y-4">
      <BigSection eyebrow="Your business" title="KPIs">
      {/* 1. In person */}
      <Summary label="In-person training income / mo" icon="inperson" big={money(k.inIncome)}
        stats={[`${k.inList.length} clients`, `${money(k.inIncome - k.rent)} profit`, `${money(Math.round(k.inAvg))} profit per client`]}>
        <p className="text-[12px] text-dim">Drag a name to another time slot (on a phone, use the dots). Tap a time slot to see its clients. Tap a name to edit it, or Edit to change the slot&apos;s rent.</p>
        <div className="space-y-2.5">
          {k.inSlots.map(({ s, list, income, paying, profit }) => (
            <div key={s.id} data-drop={s.id} className={`overflow-hidden rounded-xl border transition ${dnd.over === s.id ? "border-accent ring-2 ring-accent" : "border-border"}`}>
              {/* November 20: each time slot opens to show its clients (you can still drop a name on it closed). */}
              <details data-drawer className="group/slot">
              <summary className="flex w-full cursor-pointer list-none items-center justify-between gap-2 bg-[#151515] px-3 py-2 text-left text-[13px]">
                <span className="flex items-center gap-2"><b>{s.name}</b><span className="text-dim transition group-open/slot:rotate-180">⌄</span>
                  <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); open("kpi_slots", "Edit time slot", s); }} className="min-h-7 rounded-md border border-border px-2 text-[11px] text-dim hover:text-accent">Edit</button></span>
                <span className="text-right text-dim">{money(income)} income · {n(s.rent) ? `${money(n(s.rent))} rent` : "no rent"} · <b className="text-text">{money(profit)}</b> profit<span className="block text-[11px]">{list.length} client{list.length === 1 ? "" : "s"} · {paying} paying{s.plan_2027 != null ? ` · 2027 plan ${money(n(s.plan_2027))}` : ""}</span></span>
              </summary>
              <ClientGrid sort={cSort} onSort={sortBy} today={d.today} empty="Nobody yet. Drag someone here."
                rows={list.map((c) => ({ c, start: startOf(c), perMonth: n(c.monthly) }))} rowProps={(c) => dnd.bind(c.id, c.name)} onOpen={(c) => open("kpi_clients", "Edit client", c)} />
              <div className="px-3 py-2"><button type="button" onClick={() => open("kpi_clients", `Add a client to ${s.name}`, undefined, { slot_id: s.id })} className={add}>+ Client</button></div>
              </details>
            </div>
          ))}
        </div>
        {k.loose.length > 0 && (
          <div data-drop="none" className="overflow-hidden rounded-xl border border-border">
            <div className="bg-[#151515] px-3 py-2 text-[13px] font-semibold">No time slot (drag them into one)</div>
            <ul className="divide-y divide-border">{k.loose.map((c) => (
              <li key={c.id} {...dnd.bind(c.id, c.name)} className="flex items-center gap-2 px-2"><Grip /><button type="button" onClick={() => open("kpi_clients", "Edit client", c)} className="min-h-10 flex-1 text-left text-[14px]">{c.name}</button></li>
            ))}</ul>
          </div>
        )}
        <button type="button" onClick={() => open("kpi_slots", "Add a time slot", undefined, { position: d.slots.length + 1 })} className={add}>+ Time slot</button>
        {dnd.ghost}
      </Summary>

      {/* 2. Online */}
      <Summary label="Online training income / mo" icon="online" big={money(Math.round(k.onIncome))}
        stats={[`${k.onList.length} clients`, `${money(Math.round(k.onAvg))} average profit per client`]}>
        <p className="text-[12px] text-dim">{k.onMonthly} paying monthly · {k.onFull} paid in full (spread over the months she paid for){k.onFree ? ` · ${k.onFree} free or expired` : ""}</p>
        <div className="overflow-hidden rounded-xl border border-border">
          <ClientGrid sort={cSort} onSort={sortBy} today={d.today} rows={k.onList} onOpen={(c) => open("kpi_clients", "Edit client", c)} />
        </div>
        <button type="button" onClick={() => open("kpi_clients", "Add an online client", undefined, { slot_id: d.slots.find(isOnline)?.id ?? "", started_on: d.today })} className={add}>+ Online client</button>
      </Summary>

      {/* 3 and 4. Expenses */}
      {([["business", "Business expenses / mo", k.biz, k.bizNow, k.bizAfter], ["personal", "Personal expenses / mo", k.per, k.perNow, k.perAfter]] as const).map(([cat, title, list, now, after]) => (
        <Summary key={cat} label={title} icon={cat} big={money(now)}>
          {after !== now && <p className="text-[12px] text-dim">{money(after)} a month after canceling {list.filter((e) => e.canceling).length}</p>}
          {/* November 20: tap Name, Day of the month or Cost to sort (tap again to flip). */}
          <div className="overflow-hidden rounded-xl border border-border">
            <div className="flex items-center gap-3 bg-[#151515] px-3 py-1.5 text-[11px] uppercase tracking-wide text-dim">
              {([["az", "Name", "min-w-0 flex-1 text-left"], ["day", "Day of the month", "w-36 shrink-0 whitespace-nowrap text-left"], ["cost", "Cost", "w-20 shrink-0 text-right"]] as const).map(([v, l, cls]) => (
                <button key={v} type="button" onClick={() => setExpSort((cur) => ({ by: v, dir: cur.by === v ? (cur.dir === 1 ? -1 : 1) : 1 }))}
                  className={`${cls} min-h-8 uppercase hover:text-accent ${expSort.by === v ? "text-accent" : ""}`}>{l} {expSort.by === v ? (expSort.dir === 1 ? "▲" : "▼") : "↕"}</button>
              ))}
            </div>
            <ul className="divide-y divide-border">
              {[...list].sort((a, b) => (expSort.by === "az" ? a.name.localeCompare(b.name) : expSort.by === "day" ? (a.draw_day ?? 99) - (b.draw_day ?? 99) : perMonth(b) - perMonth(a)) * expSort.dir || a.name.localeCompare(b.name)).map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => open("kpi_expenses", "Edit expense", e)} className={`flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-[#161616] ${e.canceling ? "opacity-60" : ""}`}>
                    <span className="min-w-0 flex-1 text-[14px]">{e.name}{e.canceling && <span className="ml-1.5 rounded bg-[#3a1d1d] px-1.5 text-[11px] text-[#ff8a8a]">canceling</span>}
                      {e.frequency !== "monthly" && <span className="block text-[12px] text-dim">{money(n(e.amount))} every {e.frequency === "biweekly" ? "2 weeks" : e.frequency === "weekly" ? "week" : "year"}</span>}</span>
                    <span className="w-36 shrink-0 text-[13px] text-[#cfcfcf]">{e.draw_day ? `the ${ordinal(e.draw_day)}` : <span className="text-dim">tap to add</span>}</span>
                    <span className={`w-20 shrink-0 text-right text-[14px] tabular-nums ${e.canceling ? "line-through" : ""}`}>{money(perMonth(e))}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <button type="button" onClick={() => open("kpi_expenses", `Add a ${cat} expense`, undefined, { category: cat, frequency: "monthly" })} className={add}>+ Expense</button>
        </Summary>
      ))}

      {/* 5. Net */}
      <Summary label="Net profit / loss per month" icon="net" big={money(Math.round(k.net))} tone={k.net < 0 ? "bad" : "good"} />

      </BigSection>

      {/* November 20: Schedule (the calendar, then the Eisenhower matrix). */}
      <BigSection eyebrow="Your week" title="Schedule">
        {planReady ? <Matrix plan={plan} events={d.events} />
          : <p className="rounded-xl border border-[#3a2f12] bg-[#1a150a] p-3 text-[14px] text-[#e7d3a8]">Run the 32 KPI planner SQL file in Supabase to turn on the Eisenhower matrix.</p>}
      </BigSection>

      {edit && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={edit.title}>
          <form onSubmit={(e) => { e.preventDefault();
            // December 11 (Michael): Delanie's "paid until" saved as May 30, 2026, before she even signed up, so she looked
            // unchanged. Catch a wrong year before saving.
            const f = edit.f as Record<string, unknown>;
            if (edit.table === "kpi_clients" && f.expires_on && f.started_on && String(f.expires_on) < String(f.started_on)) { setErr(`"Paid until" (${dateNice(String(f.expires_on))}) is before she signed up (${dateNice(String(f.started_on))}). Check the year.`); return; }
            start(async () => { const r = await saveKpi(edit.table, edit.id, edit.f); if (r?.error) setErr(r.error); else setEdit(null); }); }}
            className="max-h-[90dvh] w-full max-w-lg space-y-2.5 overflow-y-auto rounded-[20px] border border-border bg-[#121212] p-4">
            <div className="flex items-baseline justify-between">
              <h2 className="font-[family-name:var(--font-display)] text-xl uppercase">{edit.title}</h2>
              <button type="button" onClick={() => setEdit(null)} className="min-h-9 px-2 text-dim" aria-label="Close">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {FORMS[edit.table].map((fl) => {
                const v = edit.f[fl.k];
                const set = (x: unknown) => setEdit({ ...edit, f: { ...edit.f, [fl.k]: x } });
                const box = "min-h-11 rounded-xl border border-border bg-card px-3 text-[15px] text-text outline-none focus:border-accent";
                if (fl.kind === "bool") return (
                  <label key={fl.k} className="col-span-2 flex min-h-11 items-center gap-2 text-[14px]"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} className="size-5 accent-[var(--accent)]" />{fl.label}</label>
                );
                return (
                  <label key={fl.k} className={`flex flex-col gap-1 text-[12px] text-dim ${fl.wide || fl.kind === "area" ? "col-span-2" : ""}`}>
                    {fl.label}
                    {fl.kind === "area" ? <textarea value={String(v ?? "")} onChange={(e) => set(e.target.value)} rows={2} className="rounded-xl border border-border bg-card p-2.5 text-[15px] text-text outline-none focus:border-accent" />
                      : fl.kind === "select" ? <select value={String(v ?? "")} onChange={(e) => set(e.target.value)} className={box}>{fl.options!.map(([ov, ol]) => <option key={ov} value={ov}>{ol}</option>)}</select>
                      : <input type={fl.kind === "date" ? "date" : "text"} inputMode={fl.kind === "num" ? "decimal" : undefined} value={String(v ?? "")} onChange={(e) => set(e.target.value)} autoFocus={fl.k === "name" && !edit.id} className={box} />}
                  </label>
                );
              })}
            </div>
            {err && <p className="text-sm text-[var(--red)]">{err}</p>}
            <button disabled={pending} className="min-h-12 w-full rounded-xl bg-accent font-semibold text-black disabled:opacity-50">{pending ? "Saving…" : edit.id ? "Save" : "Add"}</button>
            {/* November 29: a client who stops goes to Leads (Source: Former client) instead of being deleted. */}
            {edit.id && edit.table === "kpi_clients" && (moveSure
              ? <button type="button" disabled={pending} onClick={() => start(async () => { const r = await moveClientToLeads(edit.id!); if (r?.error) setErr(r.error); else { setEdit(null); setMoveSure(false); } })} className="min-h-11 w-full rounded-xl border border-accent text-[14px] font-semibold text-accent">Yes, move {String(edit.f.name ?? "her").split(" ")[0]} to Leads</button>
              : <button type="button" onClick={() => setMoveSure(true)} className="min-h-11 w-full rounded-xl border border-border text-[14px]">Not continuing? Move to Leads (as a former client)</button>)}
            {edit.id && (sure
              ? <button type="button" disabled={pending} onClick={() => start(async () => { const r = await deleteKpi(edit.table, edit.id!); if (r?.error) setErr(r.error); else setEdit(null); })} className="min-h-11 w-full rounded-xl border border-[var(--red)] text-[14px] text-[var(--red)]">Yes, delete it</button>
              : <button type="button" onClick={() => setSure(true)} className="min-h-11 w-full text-[14px] text-[var(--red)]">Delete</button>)}
          </form>
        </div>
      )}
    </div>
  );
}

type SortBy = "az" | "plan" | "amount" | "pm" | "day" | "start" | "expires";
type GridRow = { c: Client; start: string | null; perMonth: number };
const planOf = (c: Client) => (n(c.monthly) > 0 ? "monthly" : n(c.paid_amount) > 0 ? "full" : "free");
const PLAN_ORDER = { monthly: 0, full: 1, free: 2 } as const;
// One template for every client row and its titles, so each column lines up under its title (and across time slots).
const GRID = "grid grid-cols-[14px_minmax(150px,1.4fr)_150px_92px_84px_72px_100px_118px_minmax(110px,1fr)] items-center gap-x-3 px-2 min-w-[1010px]";
const COLS_C: [SortBy | null, string, string][] = [
  [null, "", ""], ["az", "Client", ""], ["plan", "Plan", ""], ["amount", "Amount", "text-right"], ["pm", "Per month", "text-right"],
  ["day", "Pays on", "text-right"], ["start", "Signed up", ""], ["expires", "Expires", ""], [null, "Notes", ""],
];

/**
 * November 29 (Michael): clients as a real table. Every column sits right under its title, the same in every time
 * slot and in Online: Client · Plan (monthly / paid in full / free) · Amount · Per month · Pays on · Signed up ·
 * Expires · Notes, all on one line. Tap a title to sort.
 */
function ClientGrid({ rows, sort, onSort, onOpen, today, empty, rowProps }: {
  rows: GridRow[]; sort: { by: SortBy; dir: 1 | -1 }; onSort: (by: SortBy) => void; onOpen: (c: Client) => void; today: string;
  empty?: string; rowProps?: (c: Client) => Record<string, unknown>;
}) {
  const key = (r: GridRow): number | string => {
    const c = r.c;
    switch (sort.by) {
      case "az": return c.name.toLowerCase();
      case "plan": return PLAN_ORDER[planOf(c)];
      case "amount": return -(n(c.monthly) || n(c.paid_amount));
      case "pm": return -r.perMonth;
      case "day": return c.pay_day ?? 99;
      case "start": return r.start ? -Date.parse(r.start) : Infinity;
      case "expires": return c.expires_on ?? "9999";
    }
  };
  const sorted = [...rows].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.c.name.localeCompare(b.c.name); });
  const dash = <span className="text-dim">—</span>;
  return (
    <div className="overflow-x-auto">
      <div className={`${GRID} border-b border-border bg-[#111] py-1.5 text-[10.5px] uppercase tracking-wide text-dim`}>
        {COLS_C.map(([by, label, cls], i) => <span key={i} className={cls}>{by
          ? <button type="button" onClick={() => onSort(by)} className={`uppercase hover:text-accent ${sort.by === by ? "text-accent" : ""}`}>{label}{sort.by === by ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button>
          : label}</span>)}
      </div>
      {sorted.map((r) => {
        const c = r.c, plan = planOf(c), expired = !!c.expires_on && c.expires_on < today;
        return (
          <div key={c.id} {...(rowProps?.(c) ?? {})} onClick={() => onOpen(c)} className={`${GRID} min-h-9 cursor-pointer border-b border-border/50 py-1 text-[13px] tabular-nums last:border-0 hover:bg-[#161616]`}>
            {rowProps ? <Grip /> : <span />}
            <span className="truncate text-[14px]">{c.name}</span>
            <span className={`whitespace-nowrap ${plan === "monthly" ? "" : plan === "full" ? "text-[#9fd8ff]" : "text-dim"}`}>{plan === "monthly" ? "Monthly" : plan === "full" ? `Paid in full${c.paid_weeks ? ` · ${c.paid_weeks} wk` : ""}` : "Free"}</span>
            <span className="text-right font-semibold">{plan === "monthly" ? `${money(n(c.monthly))}/mo` : plan === "full" ? money(n(c.paid_amount)) : dash}</span>
            <span className={`text-right ${r.perMonth ? "" : "text-dim"}`}>{r.perMonth ? money(Math.round(r.perMonth)) : "$0"}</span>
            <span className="text-right text-[#cfcfcf]">{c.pay_day ? `the ${ordinal(c.pay_day)}` : dash}</span>
            <span className="whitespace-nowrap text-[#cfcfcf]">{r.start ? dateNice(r.start) : dash}</span>
            <span className={`whitespace-nowrap ${expired ? "text-[#ff8a8a]" : "text-[#cfcfcf]"}`}>{c.expires_on ? `${dateNice(c.expires_on)}${expired ? " (expired)" : ""}` : dash}</span>
            <span className="truncate text-[12px] text-dim">{c.notes ?? ""}</span>
          </div>
        );
      })}
      {!rows.length && empty && <p className="px-3 py-2 text-[12px] text-dim">{empty}</p>}
    </div>
  );
}

/** November 20: an orange icon beside each big number. */
const ICONS: Record<string, React.ReactNode> = {
  inperson: <path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11" />,
  online: <><rect x="3" y="4.5" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16.5V20" /></>,
  business: <><rect x="3" y="7.5" width="18" height="12" rx="2" /><path d="M8.5 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v2M3 13h18" /></>,
  personal: <><path d="M3.5 11 12 4l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5h4v5" /></>,
  net: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
};

/**
 * One of the big numbers at the top. November 20: an orange icon, the number, and a few short stats beside it.
 * Tap it to open the details (it slides open).
 */
function Summary({ label, icon, big, stats = [], children, tone }: { label: string; icon: string; big: string; stats?: string[]; children?: React.ReactNode; tone?: "good" | "bad" }) {
  const head = (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[icon]}</svg>
      </span>
      <span className="shrink-0 md:w-[19rem]">
        <span className="block text-[12px] font-semibold uppercase tracking-[0.1em] text-[#d6d6d6]">{label}</span>
        <span className={`mt-0.5 block font-[family-name:var(--font-display)] text-[34px] leading-[36px] tabular-nums ${tone === "good" ? "text-[#7ddc8f]" : tone === "bad" ? "text-[#ff8a8a]" : ""}`}>{big}</span>
      </span>
      {stats.length > 0 && (
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-y-1 self-end pb-1 text-[15px] font-semibold text-[#ececec]">
          {stats.map((t, i) => <span key={t} className={`whitespace-nowrap ${i ? "ml-4 border-l border-[#3a3a3a] pl-4" : ""}`}>{t}</span>)}
        </span>
      )}
      {!stats.length && <span className="flex-1" />}
    </>
  );
  if (!children) return <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-card px-4 py-3">{head}</div>;
  return (
    <details data-drawer className="group rounded-2xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-3.5 px-4 py-3">
        {head}
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" strokeWidth="2" aria-hidden="true" className="shrink-0 transition group-open:rotate-180"><path d="M6 9l6 6 6-6" /></svg>
      </summary>
      <div className="space-y-2.5 px-3 pb-3">{children}</div>
    </details>
  );
}

/** November 20: a big collapsible title (KPIs, Schedule), in the same style as the page title. */
function BigSection({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <details open data-drawer className="group/big">
      <summary className="flex cursor-pointer list-none items-end gap-2 pb-1">
        <span>
          <span className="block text-[11px] uppercase tracking-[0.15em] text-accent">{eyebrow}</span>
          <span className="mt-1 block font-[family-name:var(--font-display)] text-[30px] font-semibold uppercase leading-none">{title}</span>
        </span>
        <span className="pb-0.5 text-[22px] text-dim transition group-open/big:rotate-180">⌄</span>
      </summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}
