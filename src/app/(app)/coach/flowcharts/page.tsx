import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PlanTabs from "@/components/PlanTabs";
import FlowView from "./FlowView";
import type { FlowChart, FlowEdge, FlowNode } from "@/lib/flow";

export const dynamic = "force-dynamic";

/** December 13 (Michael): his flowcharts (Bubbl.us maps brought in), part of the Plan tab. One chart shows at a time. */
export default async function FlowchartsPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/today");
  const { c } = await searchParams;
  const { data: charts, error } = await supabase.from("flowcharts").select("id, name, source, position").order("position");
  const list = (charts ?? []) as FlowChart[];
  const chart = list.find((x) => x.id === c) ?? list[0] ?? null;
  let nodes: FlowNode[] = [], edges: FlowEdge[] = [];
  if (chart) {
    const [n, e] = await Promise.all([
      supabase.from("flow_nodes").select("id, chart_id, html, bg, fg, x, y").eq("chart_id", chart.id).limit(5000),
      supabase.from("flow_edges").select("id, chart_id, from_id, to_id").eq("chart_id", chart.id).limit(10000),
    ]);
    nodes = (n.data ?? []) as FlowNode[];
    edges = (e.data ?? []) as FlowEdge[];
  }
  return (
    <section className="mx-auto max-w-6xl space-y-3 pb-24">
      <PlanTabs />
      {error ? <p className="rounded-xl border border-[#3a2f12] bg-[#1a150a] p-3 text-[14px] text-[#e7d3a8]">Run the flowcharts SQL file (supabase/migrations/0066_flowcharts.sql) in Supabase to turn this on.</p>
        : <FlowView key={chart?.id ?? "none"} charts={list} chart={chart} nodes={nodes} edges={edges} />}
    </section>
  );
}
