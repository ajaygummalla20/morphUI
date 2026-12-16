import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  experimental: { cpus: 2 },
  env: { NEXT_PUBLIC_TEMPORARY_DEMO: "true" },
  outputFileTracingIncludes: { "/api/**": ["./drizzle/*.sql"] },
  webpack(config, {webpack}) {
    config.resolve.extensionAlias = { ".js": [".js", ".ts", ".tsx"] };
    config.plugins.push(new webpack.NormalModuleReplacementPlugin(
      /^cloudflare:workers$/, path.resolve("db/vercel-demo.ts")
    ));
    return config;
  },
};

export default nextConfig;
