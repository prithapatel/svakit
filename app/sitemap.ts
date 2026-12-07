import type { MetadataRoute } from "next";
import { categoryPath, toolCategories, toolPath, tools } from "@/lib/tools";
import { siteUrl } from "@/lib/site";
import { allLocales, localizePath } from "@/lib/i18n/locales";

// Required for output: "export" so the sitemap is written as a static file.
export const dynamic = "force-static";

type Entry = MetadataRoute.Sitemap[number];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  // Without a known address a sitemap can't contain valid absolute URLs, so it stays empty.
  if (!base) return [];
  // Every page is listed once per language, each with links to all its translations.
  const page = (path: string, changeFrequency: Entry["changeFrequency"], priority: number): Entry[] => {
    const languages = Object.fromEntries(allLocales.map((locale) => [locale.hreflang, base + localizePath(locale.code, path)]));
    return allLocales.map((locale) => ({ url: base + localizePath(locale.code, path), changeFrequency, priority, alternates: { languages } }));
  };
  return [
    ...page("/", "weekly", 1),
    ...toolCategories.flatMap((category) => page(categoryPath(category), "weekly", 0.7)),
    ...tools.flatMap((tool) => page(toolPath(tool.slug), "monthly", 0.8)),
    ...page("/faq/", "monthly", 0.4),
    ...page("/privacy/", "yearly", 0.3),
  ];
}
