/**
 * A big collapsible section with a small orange eyebrow and a large title (KPIs, Plan, Training).
 * Opens and closes smoothly when the page has <SmoothDrawers />.
 */
export default function BigSection({ eyebrow, title, open = false, children }: { eyebrow: string; title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} data-drawer className="group/big">
      <summary className="flex cursor-pointer list-none items-end gap-2 pb-1">
        <span>
          <span className="block text-[11px] uppercase tracking-[0.15em] text-accent">{eyebrow}</span>
          <span className="mt-1 block font-[family-name:var(--font-display)] text-[30px] font-semibold uppercase leading-none">{title}</span>
        </span>
        <span className="pb-0.5 text-[22px] text-dim transition group-open/big:rotate-180">⌄</span>
      </summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}
