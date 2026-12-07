/**
 * The public address of the site, used for the sitemap, robots.txt, and absolute metadata URLs.
 * Set SITE_URL in the host's build settings (e.g. https://svakit.vercel.app).
 * On Vercel the production address is detected automatically.
 */
export function siteUrl(): string | null {
  const explicit = process.env.SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return "https://" + vercel.replace(/\/+$/, "");
  return null;
}

/** The project's public profiles, shown in the page footer, on the Privacy page, and in the FAQ. */
export const projectLinks = {
  github: "https://github.com/prithapatel/svakit",
  x: "https://x.com/consoledotlog",
} as const;
