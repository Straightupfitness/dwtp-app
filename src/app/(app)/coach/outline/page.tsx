import PlanTabs from "@/components/PlanTabs";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Outline from "./Outline";
import type { OItem } from "./actions";

export const dynamic = "force-dynamic";

/** December 12 (Michael): his Workflowy, moved into the app. All bullets load at once (in pages of 1,000). */
export default async function OutlinePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/today");
  const rows: OItem[] = [];
  let missing = false;
  for (let from = 0; from < 200_000; from += 1000) {
    const { data, error } = await supabase.from("outline_items").select("id, parent_id, text, note, position, done, collapsed").order("id").range(from, from + 999);
    if (error) { missing = true; break; }
    rows.push(...((data ?? []) as OItem[]));
    if (!data || data.length < 1000) break;
  }
  // December 13: part of the Plan tab (Schedule · Workflowy buttons on top).
  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <PlanTabs />
      {missing
        ? <p className="mx-auto max-w-3xl rounded-xl border border-[#3a2f12] bg-[#1a150a] p-3 text-[14px] text-[#e7d3a8]">Run the Workflowy SQL file (supabase/migrations/0064_workflowy.sql) in Supabase to turn this on.</p>
        : <Outline initial={rows} />}
    </div>
  );
}
