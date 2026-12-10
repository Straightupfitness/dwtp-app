import type { Breakdown } from "@/lib/food";

/**
 * December 10 (a client asked to see her fats): the day's protein, fats and carbs, each on its own line,
 * with the parts underneath: saturated, unsaturated and trans under fats; sugars and fiber under carbs.
 */
const g = (n: number) => `${Math.round(n)} g`;

function Main({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <p className="flex items-baseline justify-between text-[14px]">
      <span className="flex items-center gap-2 font-semibold"><span className="size-2 rounded-full" style={{ background: color }} aria-hidden="true" />{label}</span>
      <span className="font-semibold tabular-nums">{g(value)}</span>
    </p>
  );
}
function Parts({ parts }: { parts: [string, number][] }) {
  return (
    <p className="ml-4 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-dim">
      {parts.map(([l, v]) => <span key={l}>{l} <b className="font-semibold tabular-nums text-[#cfcfcf]">{g(v)}</b></span>)}
    </p>
  );
}

export default function MacroBreakdown({ b }: { b: Breakdown }) {
  if (!b.foods) return null;
  const missing = b.foods - b.withFats;
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <Main label="Protein" value={b.protein} color="#f97316" />
      <div>
        <Main label="Fats" value={b.fat} color="#facc15" />
        <Parts parts={[["Saturated", b.sat], ["Unsaturated", b.unsat], ["Trans", b.trans]]} />
      </div>
      <div>
        <Main label="Carbs" value={b.carbs} color="#38bdf8" />
        <Parts parts={[["Sugars", b.sugar], ["Fiber", b.fiber]]} />
      </div>
      {missing > 0 && (
        <p className="text-[11px] text-dim">
          {missing === b.foods ? "Fats and carbs show for meals logged from Dec 10 on." : `${missing} of ${b.foods} foods were logged before fats and carbs were added, so they aren't counted.`}
        </p>
      )}
    </div>
  );
}
