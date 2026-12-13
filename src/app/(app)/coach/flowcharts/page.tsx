import { redirect } from "next/navigation";

/** December 13: Flowcharts live inside the Plan tab now. */
export default function FlowchartsPage() {
  redirect("/coach/plan");
}
