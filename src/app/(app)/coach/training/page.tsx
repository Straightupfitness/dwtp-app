import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BigSection from "@/components/BigSection";
import SmoothDrawers from "@/components/SmoothDrawers";
import WorkoutsBody from "../workouts/WorkoutsBody";
import ProgramBody from "../program/ProgramBody";
import OffersSection from "../checkout/OffersSection";
import EmailSection from "../email/EmailSection";
import RttSection from "../rtt/RttSection";
import ProductsSection from "../products/ProductsSection";
import BuyersSection from "../buyers/BuyersSection";
import PageFilesSection from "../files/PageFilesSection";
import SalesPagesSection from "../sales-pages/SalesPagesSection";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * December 13 (Michael): the Admin tab (was Training). Offers (his checkout pages and sales) on top, then Email, Workouts
 * and Program. Collapsible sections, closed by default (Offers opens when he comes here from a sale).
 */
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ offers?: string; paid?: string; email?: string; buyers?: string; files?: string; pages?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  if (me?.role !== "coach") redirect("/workouts");
  const { offers, paid, email, buyers, files, pages } = await searchParams;
  return (
    <section className="mx-auto max-w-5xl space-y-6 pb-28">
      <BigSection eyebrow="Checkout pages and sales" title="Offers" open={!!offers || !!paid}><OffersSection paid={paid ?? null} /></BigSection>
      {/* December 30: his morning review of Blinking Method buyers. */}
      <BigSection eyebrow="The Blinking Method" title="Challenge buyers" open={!!buyers}><BuyersSection /></BigSection>
      {/* January 1, 2027: his sales pages and their pictures, hosted in the app. */}
      <BigSection eyebrow="Hosted in your app, with A/B tests" title="Sales pages" open={!!pages}><SalesPagesSection /></BigSection>
      <BigSection eyebrow="Pictures for your sales pages" title="Page images" open={!!files}><PageFilesSection /></BigSection>
      <BigSection eyebrow="Contacts and broadcasts" title="Email" open={!!email}><EmailSection /></BigSection>
      <BigSection eyebrow="Front end, order bumps and bonus" title="Low-ticket products" open={false}><ProductsSection /></BigSection>
      <BigSection eyebrow="Your library" title="Workouts" open={false}><WorkoutsBody inTraining /></BigSection>
      <BigSection eyebrow="The Driven Woman Transformation Program" title="Program" open={false}><ProgramBody inTraining /></BigSection>
      <BigSection eyebrow="Your weekly live call" title="Real Talk Tuesday" open={false}><RttSection /></BigSection>
      <SmoothDrawers />
    </section>
  );
}
