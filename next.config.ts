import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit .next/standalone: one server.js plus only the node_modules actually
  // traced as reachable. This is here for the container image, which would
  // otherwise have to carry the whole dependency tree to run a build output.
  // Nothing in the application depends on it; `next dev` ignores it entirely.
  output: "standalone",

  // Cache Components is deliberately off. Nearly every screen here renders
  // per-user, must-be-fresh data (a running flight timer, a balance owed), so
  // caching buys nothing and a stale figure would be actively misleading.
  cacheComponents: false,

  // Upgrade reminders and `next upgrade --agent` only propose a move when the
  // installed version has a published security advisory.
  experimental: {
    agentUpgrade: "security",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
