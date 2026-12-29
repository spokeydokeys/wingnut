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

  // The app is browsed at http://127.0.0.1:3000 in development, never
  // localhost, because that is the only redirect the local auth server accepts
  // (supabase/config.toml). The dev server trusts only localhost by default and
  // refuses its own HMR socket to any other host, and without that socket the
  // page never hydrates: it renders, but no button with a click handler does
  // anything. Development only; production ignores this.
  allowedDevOrigins: ["127.0.0.1"],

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
