import type { NextConfig } from "next";
import { resolve } from "node:path";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: resolve(import.meta.dirname, "../.."),
  transpilePackages: [
    "@myllabus/config",
    "@myllabus/core",
    "@myllabus/db",
    "@myllabus/queue",
  ],
};

export default nextConfig;
