import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PlanTabs from "@/components/PlanTabs";
import FlowView from "./FlowView";
import type { FlowChart, FlowEdge, FlowNode } from "@/lib/flow";

export const dynamic = "force-dynamic";

// December 13: the fonts on his Miro board (loaded from Google Fonts when the page opens).
const FONTS = "https://fonts.googleapis.com/css2?family=Bangers&family=Graduate&family=Noto+Sans:wght@400;700&family=Titan+One&display=swap";
const fontVars = { "--f-bangers": "'Bangers', cursive", "--f-graduate": "'Graduate', serif", "--f-titan": "'Titan One', cursive", "--f-noto": "'Noto Sans', sans-serif" } as React.CSSProperties;

/** December 13 (Michael): his flowcharts (Bubbl.us maps brought in), part of the Plan tab. One chart shows at a time. */
export default async function FlowchartsPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/today");
  const { c } = await searchParams;
  const { data: charts, error } = await supabase.from("flowcharts").select("*").order("position");
  const list = (charts ?? []) as FlowChart[];
  const chart = list.find((x) => x.id === c) ?? list[0] ?? null;
  let nodes: FlowNode[] = [], edges: FlowEdge[] = [];
  if (chart) {
    const [n, e] = await Promise.all([
      supabase.from("flow_nodes").select("*").eq("chart_id", chart.id).limit(5000),
      supabase.from("flow_edges").select("*").eq("chart_id", chart.id).limit(10000),
    ]);
    nodes = (n.data ?? []) as FlowNode[];
    edges = (e.data ?? []) as FlowEdge[];
  }
  return (
    <section className="mx-auto max-w-6xl space-y-3 pb-24" style={fontVars}>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <PlanTabs />
      {error ? <p className="rounded-xl border border-[#3a2f12] bg-[#1a150a] p-3 text-[14px] text-[#e7d3a8]">Run the flowcharts SQL file (supabase/migrations/0066_flowcharts.sql) in Supabase to turn this on.</p>
        : <FlowView key={chart?.id ?? "none"} charts={list} chart={chart} nodes={nodes} edges={edges} />}
    </section>
  );
}
