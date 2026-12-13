import { NextResponse } from "next/server";
import { adminClient, safeError } from "@/lib/supabase/admin";
import { linkBySlug, orderById, stripeSession } from "@/lib/pay";

/** Step 1 of a checkout: her name and email (saved, so an unfinished checkout can be followed up), then Stripe's form. */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { slug?: string; first?: string; last?: string; email?: string; phone?: string; order?: string };
    const link = await linkBySlug(String(b.slug ?? ""));
    if (!link?.active) return NextResponse.json({ error: "This checkout isn't available." }, { status: 404 });
    const first = String(b.first ?? "").trim().slice(0, 60), last = String(b.last ?? "").trim().slice(0, 60);
    const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200), phone = String(b.phone ?? "").trim().slice(0, 30) || null;
    if (!first) return NextResponse.json({ error: "Enter your first name." }, { status: 400 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
    const db = adminClient();
    const prev = b.order ? await orderById(b.order) : null;
    let id: string;
    if (prev && prev.status === "started" && prev.link_id === link.id) {
      id = prev.id;
      await db.from("checkout_orders").update({ first_name: first, last_name: last || null, email, phone, provider: null, provider_ref: null }).eq("id", id);
    } else {
      const { data, error } = await db.from("checkout_orders").insert({ link_id: link.id, first_name: first, last_name: last || null, email, phone, amount_cents: link.amount_cents }).select("id").single();
      if (error) throw error;
      id = data.id as string;
    }
    const order = (await orderById(id))!;
    const clientSecret = process.env.STRIPE_SECRET_KEY ? await stripeSession(link, order) : null;
    return NextResponse.json({ order: id, clientSecret });
  } catch (e) {
    console.error("checkout start failed", safeError(e));
    return NextResponse.json({ error: "Something went wrong starting the checkout. Please try again." }, { status: 500 });
  }
}
