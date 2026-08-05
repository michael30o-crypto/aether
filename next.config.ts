import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite ships WASM + fs access; it must run as a real Node package,
  // not be bundled by Turbopack.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
