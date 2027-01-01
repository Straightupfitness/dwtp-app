import { NextResponse, type NextRequest } from "next/server";
import { countHit, pageVersions, SLUG_RE } from "@/lib/sales-pages";

/** A button click on a sales page (the page sends its version letter). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) return new NextResponse(null, { status: 204 });
  const variant = (await req.text()).trim().slice(0, 1).toUpperCase();
  const page = (await pageVersions(slug)).find((v) => v.variant === variant && v.active);
  if (page) await countHit(page.id, "click");
  return new NextResponse(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
}
