import type { MetadataRoute } from "next";

const SITE_URL = "https://th-labs.uz";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // API routes carry no indexable content.
      disallow: ["/api/", "/dashboard", "/dashboard-app/", "/pipeline-api/", "/pipeline-media/", "/verify-signup"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
