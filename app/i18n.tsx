"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Tool, ToolCategory } from "@/lib/tools";
import { categoryText, format, ui as englishUi, type CategoryText, type UiKey, type UiStrings } from "@/lib/i18n/en";
import { localizePath, type Locale } from "@/lib/i18n/locales";

type ToolNames = Record<string, readonly string[]>;
type I18n = { locale: Locale; ui: UiStrings; categories: CategoryText };

const I18nContext = createContext<I18n | null>(null);
const english: I18n = { locale: "en", ui: englishUi, categories: categoryText };

/** Page chrome strings for the current language. The layout passes only the small UI and category tables. */
export function I18nProvider({ value, children }: { value: I18n; children: ReactNode }) {
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  // Pages outside a layout (the global 404) fall back to English.
  const { locale, ui, categories } = useContext(I18nContext) ?? english;
  return {
    locale,
    t: (key: UiKey, values?: Record<string, string | number>) => values ? format(ui[key], values) : ui[key],
    category: (category: ToolCategory) => categories[category].name,
    href: (path: string) => localizePath(locale, path),
  };
}

// Tool names for client-side lists (search, sidebar, favorites) come in one chunk per language, loaded on demand.
const loaded = new Map<Locale, ToolNames>();
const loaders: Record<Exclude<Locale, "en">, () => Promise<{ default: { tools: ToolNames } }>> = {
  zh: () => import("@/lib/i18n/messages/zh.json"), es: () => import("@/lib/i18n/messages/es.json"), hi: () => import("@/lib/i18n/messages/hi.json"),
  ar: () => import("@/lib/i18n/messages/ar.json"), pt: () => import("@/lib/i18n/messages/pt.json"), bn: () => import("@/lib/i18n/messages/bn.json"),
  ru: () => import("@/lib/i18n/messages/ru.json"), ja: () => import("@/lib/i18n/messages/ja.json"), fr: () => import("@/lib/i18n/messages/fr.json"),
  de: () => import("@/lib/i18n/messages/de.json"), ko: () => import("@/lib/i18n/messages/ko.json"), id: () => import("@/lib/i18n/messages/id.json"),
  vi: () => import("@/lib/i18n/messages/vi.json"), ur: () => import("@/lib/i18n/messages/ur.json"), te: () => import("@/lib/i18n/messages/te.json"),
  ta: () => import("@/lib/i18n/messages/ta.json"), kn: () => import("@/lib/i18n/messages/kn.json"), nl: () => import("@/lib/i18n/messages/nl.json"),
  pl: () => import("@/lib/i18n/messages/pl.json"), tr: () => import("@/lib/i18n/messages/tr.json"), el: () => import("@/lib/i18n/messages/el.json"),
  mai: () => import("@/lib/i18n/messages/mai.json"), bho: () => import("@/lib/i18n/messages/bho.json"),
};

/**
 * Translated tool names for client-rendered lists. `ready` is false until the language's chunk has loaded
 * (always true for English), so lists can wait instead of flashing English names.
 */
export function useToolNames() {
  const { locale } = useI18n();
  const [names, setNames] = useState<ToolNames | undefined>(() => loaded.get(locale));
  useEffect(() => {
    if (locale === "en" || loaded.has(locale)) return;
    let live = true;
    void loaders[locale]().then((module) => {
      loaded.set(locale, module.default.tools);
      if (live) setNames(module.default.tools);
    });
    return () => { live = false; };
  }, [locale]);
  const current = names ?? loaded.get(locale);
  return {
    ready: locale === "en" || Boolean(current),
    localize: <T extends Tool>(tool: T): T => {
      const entry = current?.[tool.slug];
      return entry ? { ...tool, name: entry[0], description: entry[1] } : tool;
    },
  };
}
