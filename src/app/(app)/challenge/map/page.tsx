import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CHALLENGE_DAYS, loadChallenge } from "@/lib/challenge";
import PrintButton from "./PrintButton";

/**
 * December 30 (Michael): the 7 Mornings Map, built from the challenge itself so it always matches: the Blinking
 * Method steps on top, the 7 actions with a box per day, the 3 numbers at the bottom. Prints on one page.
 */
export default async function MapPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const c = await loadChallenge(supabase, user!.id);
  const steps = c?.items.find((i) => i.code === "BM-01")?.action ?? "";
  const days = (c?.items ?? []).filter((i) => i.product_id === c?.front?.id && (i.unlock_day ?? 0) >= 1 && (i.unlock_day ?? 0) <= CHALLENGE_DAYS - 1);
  return (
    <section className="space-y-4 print:text-black">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/challenge" className="inline-flex min-h-11 items-center text-sm text-dim">← The Blinking Method</Link>
        <PrintButton />
      </div>
      <div className="space-y-4 rounded-[18px] border border-border bg-card p-5 print:border-black print:bg-white">
        <header className="text-center">
          <p className="text-[11px] uppercase tracking-[0.2em] text-accent print:text-black">The Blinking Method</p>
          <h1 className="font-[family-name:var(--font-display)] text-[30px] font-semibold uppercase leading-tight">The 7 Mornings Map</h1>
        </header>
        <div className="rounded-2xl bg-[#1f1708] p-4 print:border print:border-black print:bg-white">
          <p className="text-[12px] font-semibold uppercase tracking-[0.15em] text-accent print:text-black">Awake at 3am? Do this</p>
          <p className="mt-1 whitespace-pre-wrap text-[17px] font-semibold leading-relaxed">{steps}</p>
        </div>
        <table className="w-full border-collapse text-[14px]">
          <thead><tr className="text-[11px] uppercase tracking-[0.1em] text-dim print:text-black"><th className="py-1 text-left font-semibold">Every morning, add one</th>{Array.from({ length: 7 }, (_, d) => <th key={d} className="w-7 font-semibold">{d + 1}</th>)}</tr></thead>
          <tbody>
            {days.map((i) => (
              <tr key={i.id} className="border-t border-border print:border-black">
                <td className="py-2 pr-2 leading-snug"><b>Day {i.unlock_day}:</b> {i.title}</td>
                {Array.from({ length: 7 }, (_, d) => <td key={d} className="text-center"><span className={`inline-block size-5 rounded border ${d + 1 >= (i.unlock_day ?? 1) ? "border-[#8a8a8a] print:border-black" : "border-transparent"}`} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[["40 g", "protein every meal"], ["90 min", "after waking, first coffee"], ["10 hrs", "before bed, last caffeine"]].map(([n, t]) => (
            <div key={n} className="rounded-2xl border border-border p-2 print:border-black"><b className="block text-[20px]">{n}</b><span className="text-[12px] leading-tight text-dim print:text-black">{t}</span></div>
          ))}
        </div>
        <p className="text-center text-[12px] text-dim print:text-black">Reply to Michael every day in your app: app.straightupfitness.com</p>
      </div>
    </section>
  );
}
