import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Database drivers load from node_modules at runtime instead of the bundle:
  // the embedded laptop database reads its own WebAssembly files.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
};

export default nextConfig;
