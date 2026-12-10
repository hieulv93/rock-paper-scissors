
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,

  // Allow Playwright (127.0.0.1) and phones on the local network (private IPv4 ranges) to access Next.js development
  // resources. Without the LAN entries, `next dev` blocks the HMR socket for a phone opening http://<LAN-IP>:3000,
  // the page never hydrates and controls such as PLAY NOW do nothing. Development only; production is unaffected.
  allowedDevOrigins: ["127.0.0.1", "192.168.*.*", "10.*.*.*"],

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
