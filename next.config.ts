import type { NextConfig } from "next";

const studio = (process.env.NEXT_PUBLIC_MAIN_APP_URL || "https://isoqovjorabek2--th-labs-dubbing-web.modal.run").replace(/\/$/, "");

const nextConfig: NextConfig = {
  // Emits .next/standalone with a self-contained server.js, so the runtime
  // image carries only the traced dependencies instead of the whole
  // node_modules tree. public/ and .next/static are NOT part of the standalone
  // output and are copied in explicitly by the Dockerfile.
  output: "standalone",
  async redirects() {
    return [{ source: "/plans/:path*", destination: "/dashboard/plans/:path*", permanent: false }];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/dashboard/:path*", destination: "/dashboard-app/index.html" },
        { source: "/pipeline-api/:path*", destination: `${studio}/api/:path*` },
      ],
    };
  },
  async headers() {
    return [
      { source: "/dashboard/:path*", headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ] },
      { source: "/verify-signup", headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "no-store" },
      ] },
    ];
  },
};

export default nextConfig;
