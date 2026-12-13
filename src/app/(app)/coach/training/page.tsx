import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BigSection from "@/components/BigSection";
import SmoothDrawers from "@/components/SmoothDrawers";
import WorkoutsBody from "../workouts/WorkoutsBody";
import ProgramBody from "../program/ProgramBody";

export const dynamic = "force-dynamic";

/**
 * December 13 (Michael): Workouts and Program share one tab in the bottom bar to make room for Plan.
 * Two collapsible sections; tap the one you want.
 */
export default async function TrainingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/workouts");
  return (
    <section className="mx-auto max-w-5xl space-y-6 pb-28">
      <BigSection eyebrow="Your library" title="Workouts" open={false}><WorkoutsBody inTraining /></BigSection>
      <BigSection eyebrow="The Driven Woman Transformation Program" title="Program" open={false}><ProgramBody inTraining /></BigSection>
      <SmoothDrawers />
    </section>
  );
}
