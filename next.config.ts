import type { NextConfig } from "next";

const embedOrigins = (process.env.EMBED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter((origin) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin));

const nextConfig: NextConfig = {
  async headers() {
    // Only Sozal itself, plus any dashboard listed in EMBED_ORIGINS, may show Sozal in a frame.
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: `frame-ancestors ${["'self'", ...embedOrigins].join(" ")}` },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.sozal.pro" }],
        destination: "https://sozal.pro/:path*",
        permanent: true,
      },
      // Sozal signs people in and creates accounts from one page, so common sign-up URLs go there.
      { source: "/signup", destination: "/login", permanent: true },
      { source: "/register", destination: "/login", permanent: true },
      { source: "/sign-up", destination: "/login", permanent: true },
      { source: "/forgot-password", destination: "/login", permanent: true },
      { source: "/dashboard/queue", destination: "/dashboard", permanent: false },
      // The old sidebar "YouTube" link pointed at /youtube, a separate app that is not served here (404). My Channel replaces it.
      { source: "/youtube", destination: "/dashboard/channel", permanent: false },
      { source: "/youtube/:path*", destination: "/dashboard/channel", permanent: false },
    ];
  },
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["pg", "pg-boss", "@prisma/client", "prisma"],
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
