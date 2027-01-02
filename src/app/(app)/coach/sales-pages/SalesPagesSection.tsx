import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/invite";
import SalesPages from "./SalesPages";

/** January 1, 2027 (Michael): Admin → Sales pages. His pages live in the app at /p/<name>, with an A/B split. */
export default async function SalesPagesSection() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("sales_pages")
    .select("id, slug, variant, label, title, weight, active, views, clicks, counted_since, updated_at, html").order("slug").order("variant");
  if (error) return <p className="rounded-xl border border-[#3a3020] bg-[#161310] p-3 text-sm text-[#d9c9a8]">Run SQL 90 (sales pages) in Supabase first.</p>;
  // January 1, 2027 (Michael): paid orders that came from each version (her order remembers "slug.A"), counted since
  // that version's counts were last reset. Left at zero until migration 0092 is run.
  const { data: orders } = await supabase.from("checkout_orders").select("sp, amount_cents, paid_at").eq("status", "paid").not("sp", "is", null).limit(5000);
  const rows = (data ?? []).map((r) => {
    const mine = (orders ?? []).filter((o) => o.sp === `${r.slug}.${r.variant}` && (o.paid_at as string) >= (r.counted_since as string));
    return { ...r, html: undefined, bytes: (r.html as string).length, sales: mine.length, revenue: mine.reduce((a, o) => a + (o.amount_cents as number), 0) };
  }) as Row[];
  return <SalesPages rows={rows} base={`${appUrl()}/p/`} />;
}
export type Row = { id: string; slug: string; variant: string; label: string | null; title: string | null; weight: number; active: boolean; views: number; clicks: number; counted_since: string; updated_at: string; bytes: number;
  sales: number; revenue: number; // January 1, 2027: paid orders from this version, and what they paid in cents (add-ons included)
};
