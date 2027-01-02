import { NextResponse, type NextRequest } from "next/server";
import { cookieName, countHit, pageDocument, pageVersions, pickVersion, SLUG_RE } from "@/lib/sales-pages";
import { siteFor } from "@/lib/site-domains";

export const dynamic = "force-dynamic";

/**
 * January 1, 2027: a sales page from Admin → Sales pages. With two versions live, each new visitor gets one by
 * weight and keeps it (a cookie). ?v=B shows version B without counting the visit (for checking a page).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) return new NextResponse("Not found", { status: 404 });
  const versions = await pageVersions(slug);
  const forced = req.nextUrl.searchParams.get("v")?.toUpperCase();
  const preview = !!forced;
  const page = forced ? versions.find((v) => v.variant === forced && v.html.trim()) ?? null : pickVersion(versions, req.cookies.get(cookieName(slug))?.value);
  if (!page) return new NextResponse("Not found", { status: 404 });
  if (!preview) await countHit(page.id, "view");
  const res = new NextResponse(pageDocument(page, { count: !preview, hitUrl: `/p/${slug}/hit` }), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": preview ? "noindex" : "index, follow",
      // On the app's own domain, the page runs as its own origin: its scripts (e.g. Conversian's tracker) can't read
      // clients' sign-in. On its own domain (theblinkingmethod.com) this isn't needed.
      ...(req.nextUrl.hostname.startsWith("app.") ? { "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" } : {}),
    },
  });
  // On its own domain the page is at "/", so the version cookie covers the whole site there.
  const own = siteFor(req.headers.get("host")) === slug;
  if (!preview) res.cookies.set(cookieName(slug), page.variant, { maxAge: 60 * 60 * 24 * 90, path: own ? "/" : `/p/${slug}`, sameSite: "lax", secure: true });
  return res;
}
