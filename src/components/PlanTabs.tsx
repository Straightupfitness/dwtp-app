"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/coach/plan", label: "Schedule" },
  { href: "/coach/outline", label: "Workflowy" },
  { href: "/coach/flowcharts", label: "Flowcharts" },
];

/** December 13 (Michael): the Plan tab's pages, one tap apart. Remembers the last one he used. */
export default function PlanTabs({ light = false }: { light?: boolean }) {
  const path = usePathname();
  return (
    <nav className="flex gap-2" aria-label="Plan">
      {TABS.map((t) => {
        const on = path === t.href;
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
            onClick={() => { try { localStorage.setItem("dwtp-plan-tab", t.href); } catch {} }}
            className={`inline-flex min-h-10 items-center rounded-full border px-4 text-[14px] font-semibold ${on
              ? (light ? "border-[#111] bg-[#111] text-white" : "border-accent bg-accent text-black")
              : (light ? "border-[#ddd] text-[#555]" : "border-border text-dim")}`}>{t.label}</Link>
        );
      })}
    </nav>
  );
}
