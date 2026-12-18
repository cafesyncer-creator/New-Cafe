import type { NextConfig } from "next";
import { loadMonorepoPublicEnv, getAllowedDevOrigins } from "../../packages/shared/src/lib/supabase/root-public-env";

const nextConfig: NextConfig = {
  env: loadMonorepoPublicEnv(__dirname),
  allowedDevOrigins: getAllowedDevOrigins(),
  output: "export",
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
  transpilePackages: ["@cafesync/shared"],
  productionBrowserSourceMaps: false,
  enablePrerenderSourceMaps: false,
  turbopack: {},
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-select",
      "@radix-ui/react-popover",
      "date-fns",
      "recharts",
      "@supabase/supabase-js",
      "@tanstack/react-query",
    ],
    webpackMemoryOptimizations: true,
    preloadEntriesOnStart: false,
    turbopackMemoryEviction: "full",
    turbopackGc: true,
    cpus: 1,
    staticGenerationMaxConcurrency: 2,
    staticGenerationMinPagesPerWorker: 100,
  },
  webpack: (config, { dev, isServer }) => {
    if (dev) {
      config.cache = false;
      config.devtool = false;
      config.parallelism = 1;
      config.watchOptions = {
        ...config.watchOptions,
        ignored: /(node_modules|\.next|out|supabase)/,
      };
    }
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        stream: false,
        crypto: false,
        zlib: false,
      };
    }
    return config;
  },
};

export default nextConfig;
