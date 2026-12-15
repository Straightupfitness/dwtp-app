import Link from "next/link";

/** December 15: Real Talk Tuesday tools in Admin. To add a tool, add a line here. */
const TOOLS: { label: string; href: string; note?: string }[] = [
  { label: "Thumbnail generator", href: "/thumbnail", note: "Make this week's video thumbnail" },
];

export default function RttSection() {
  return (
    <ul className="space-y-2">
      {TOOLS.map((t) => (
        <li key={t.href}>
          <Link href={t.href} className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3 hover:border-accent">
            <span>
              <span className="block text-[16px] font-semibold">{t.label}</span>
              {t.note && <span className="block text-[13px] text-dim">{t.note}</span>}
            </span>
            <span className="text-accent" aria-hidden>›</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
