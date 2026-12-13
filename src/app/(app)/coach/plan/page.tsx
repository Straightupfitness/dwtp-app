import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SmoothDrawers from "@/components/SmoothDrawers";
import PlanSections from "./PlanSections";

export const dynamic = "force-dynamic";

// The fonts on his Miro board (Flowcharts), loaded from Google Fonts.
const FONTS = "https://fonts.googleapis.com/css2?family=Bangers&family=Graduate&family=Noto+Sans:wght@400;700&family=Titan+One&display=swap";
const fontVars = { "--f-bangers": "'Bangers', cursive", "--f-graduate": "'Graduate', serif", "--f-titan": "'Titan One', cursive", "--f-noto": "'Noto Sans', sans-serif" } as React.CSSProperties;

/**
 * December 13 (Michael): the Plan tab, between KPIs and Leads. Three collapsible sections, closed when it opens:
 * Schedule (plan of attack, calendar, Eisenhower matrix), Workflowy and Flowcharts. Each loads when opened.
 */
export default async function PlanPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/today");
  return (
    <section className="mx-auto max-w-6xl space-y-6 pb-28" style={fontVars}>
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <PlanSections />
      <SmoothDrawers />
    </section>
  );
}
