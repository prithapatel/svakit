import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { siteUrl } from "@/lib/site";
import { allLocales, localeInfo, localizePath, type Locale } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { tools } from "@/lib/tools";
import { I18nProvider } from "./i18n";
import { AppShell } from "./shell";
import "./globals.css";

// Shared by the two root layouts: app/(en) for English and app/[locale] for the other languages.

const inter = localFont({
  src: "./fonts/inter-latin-variable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-ui",
});

const site = siteUrl();

/** The link-preview card, drawn by app/social-card.png/route.tsx. */
const socialCard = { url: "/social-card.png", width: 1200, height: 630, type: "image/png", alt: `Svakit: ${tools.length} free tools that run in your browser. No sign-up, no upload.` };

export async function rootMetadata(locale: Locale): Promise<Metadata> {
  const { ui } = await getMessages(locale);
  return {
    ...(site ? { metadataBase: new URL(site) } : {}),
    title: { default: ui.siteTitle, template: "%s | Svakit" },
    description: ui.siteDescription,
    applicationName: "Svakit",
    icons: { apple: "/apple-touch-icon.png" },
    openGraph: { images: [socialCard] },
    twitter: { card: "summary_large_image", images: [socialCard] },
  };
}

/** Canonical and hreflang links for a page path that exists in every language. */
export function alternates(locale: Locale, path: string): Metadata["alternates"] {
  return {
    canonical: localizePath(locale, path),
    languages: { ...Object.fromEntries(allLocales.map((entry) => [entry.hreflang, localizePath(entry.code, path)])), "x-default": path },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f7f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1613" },
  ],
};

// Applies the saved theme and sidebar width before first paint, so neither flashes in the wrong state.
const themeScript = `(function(){try{var t=localStorage.getItem("svakit-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;if(localStorage.getItem("svakit-sidebar")==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}})()`;

export async function RootDocument({ locale, children }: { locale: Locale; children: ReactNode }) {
  const { ui, categories } = await getMessages(locale);
  const info = localeInfo(locale);
  return <html lang={info.hreflang} dir={info.rtl ? "rtl" : "ltr"} className={inter.variable} suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
    <body><I18nProvider value={{ locale, ui, categories }}><AppShell>{children}</AppShell></I18nProvider></body>
  </html>;
}
