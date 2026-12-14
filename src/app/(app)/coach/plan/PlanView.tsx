"use client";
import { Matrix, usePlan } from "../kpis/Planner";
import type { CalEvent, DayNumbers, PlanItem } from "../kpis/items";

/** December 13 (Michael): plan of attack, calendar and Eisenhower matrix, moved here from the KPIs tab. */
export default function PlanView({ items, events, daily = [], sales = {} }: { items: PlanItem[]; events: CalEvent[]; daily?: DayNumbers[]; sales?: Record<string, number> }) {
  const plan = usePlan(items);
  return <Matrix plan={plan} events={events} daily={daily} sales={sales} />;
}
