import type { NextConfig } from "next";

const staticExport = process.env.INSIGHT_STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  output: staticExport ? "export" : undefined,
  trailingSlash: staticExport ? true : undefined,
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
