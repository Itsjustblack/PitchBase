import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keeps the dev button off Sign out.
  devIndicators: { position: "bottom-right" },
  headers: async () => [
    // The pages emailed links open: their address goes nowhere else.
    ...["/join", "/set-password"].map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "no-referrer" }] })),
    // The client's page: not listed by search engines, and its address is not passed to other sites.
    {
      source: "/p/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
};

export default nextConfig;
