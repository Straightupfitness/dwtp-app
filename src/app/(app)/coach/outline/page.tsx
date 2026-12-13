import { redirect } from "next/navigation";

/** December 13: Workflowy lives inside the Plan tab now. */
export default function OutlinePage() {
  redirect("/coach/plan");
}
