import type { NextConfig } from "next";

// Conservative security headers that cannot break third-party scripts (GA4, PayPal, Vapi):
// no full Content-Security-Policy and no HSTS here. Both are deployment decisions (see
// reports/MARINA_MUSE_PRODUCTION_DEPLOYMENT_CHECKLIST.md): HSTS belongs on the HTTPS proxy, and a
// script CSP needs an audit of every third-party origin first.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["mongodb"],
  async headers() {
    // Canonical URLs are set per page with the Metadata API (alternates.canonical), not a global header.
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [
      // One canonical host for Google: www → non-www, permanent (301/308).
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.marinamuseinternational.com" }],
        destination: "https://marinamuseinternational.com/:path*",
        permanent: true,
      },
      { source: "/shop", destination: "/retail", permanent: false },
    ];
  },
  images: {
    qualities: [75, 80, 95],
    // Smaller files for browsers that support them; optimized images are kept 30 days instead of 60 seconds.
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2_592_000,
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "images.pexels.com" },
      { protocol: "https", hostname: "flagcdn.com" },
      { protocol: "https", hostname: "marinamuseinternational.com" },
      { protocol: "http", hostname: "localhost" },
    ],
  },
};

export default nextConfig;
