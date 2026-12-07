import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Required for output: "export" so robots.txt is written as a static file.
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: { userAgent: "*", allow: "/" },
    ...(base ? { sitemap: base + "/sitemap.xml" } : {}),
  };
}
