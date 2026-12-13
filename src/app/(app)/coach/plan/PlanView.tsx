"use client";
import { Matrix, usePlan } from "../kpis/Planner";
import type { CalEvent, PlanItem } from "../kpis/items";

/** December 13 (Michael): plan of attack, calendar and Eisenhower matrix, moved here from the KPIs tab. */
export default function PlanView({ items, events }: { items: PlanItem[]; events: CalEvent[] }) {
  const plan = usePlan(items);
  return <Matrix plan={plan} events={events} />;
}
