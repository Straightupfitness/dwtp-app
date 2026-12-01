import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // December 1: the Real Talk Tuesday thumbnail generator draws with @napi-rs/canvas (a native module) and
  // reads its fonts and logos from thumbnail-assets/ at run time.
  serverExternalPackages: ["@napi-rs/canvas"],
  outputFileTracingIncludes: { "/api/thumbnail": ["./thumbnail-assets/**/*"] },
};

export default nextConfig;
