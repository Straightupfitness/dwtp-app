import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // December 1: the Real Talk Tuesday thumbnail generator draws with @napi-rs/canvas (a native module) and
  // reads its fonts and logos from thumbnail-assets/ at run time.
  serverExternalPackages: ["@napi-rs/canvas"],
  outputFileTracingIncludes: { "/api/thumbnail": ["./thumbnail-assets/**/*"] },
  // January 1, 2027: sales-page pictures at app.straightupfitness.com/f/<name>, served from storage (Admin → Page images).
  async rewrites() {
    let origin = "";
    try { origin = new URL((process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim()).origin; } catch { return []; }
    return [{ source: "/f/:name", destination: `${origin}/storage/v1/object/public/program-videos/site/:name` }];
  },
};

export default nextConfig;
