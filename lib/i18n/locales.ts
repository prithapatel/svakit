/** Languages besides English. English pages have no prefix; the others live under /<code>/. */
export const locales = [
  { code: "zh", hreflang: "zh-CN", name: "简体中文", english: "Chinese (Simplified)" },
  { code: "es", hreflang: "es", name: "Español", english: "Spanish" },
  { code: "hi", hreflang: "hi", name: "हिन्दी", english: "Hindi" },
  { code: "ar", hreflang: "ar", name: "العربية", english: "Arabic", rtl: true },
  { code: "pt", hreflang: "pt", name: "Português", english: "Portuguese" },
  { code: "bn", hreflang: "bn", name: "বাংলা", english: "Bengali" },
  { code: "ru", hreflang: "ru", name: "Русский", english: "Russian" },
  { code: "ja", hreflang: "ja", name: "日本語", english: "Japanese" },
  { code: "fr", hreflang: "fr", name: "Français", english: "French" },
  { code: "de", hreflang: "de", name: "Deutsch", english: "German" },
  { code: "ko", hreflang: "ko", name: "한국어", english: "Korean" },
  { code: "id", hreflang: "id", name: "Bahasa Indonesia", english: "Indonesian" },
  { code: "vi", hreflang: "vi", name: "Tiếng Việt", english: "Vietnamese" },
  { code: "ur", hreflang: "ur", name: "اردو", english: "Urdu", rtl: true },
  { code: "te", hreflang: "te", name: "తెలుగు", english: "Telugu" },
  { code: "ta", hreflang: "ta", name: "தமிழ்", english: "Tamil" },
  { code: "kn", hreflang: "kn", name: "ಕನ್ನಡ", english: "Kannada" },
  { code: "nl", hreflang: "nl", name: "Nederlands", english: "Dutch" },
  { code: "pl", hreflang: "pl", name: "Polski", english: "Polish" },
  { code: "tr", hreflang: "tr", name: "Türkçe", english: "Turkish" },
  { code: "el", hreflang: "el", name: "Ελληνικά", english: "Greek" },
  { code: "mai", hreflang: "mai", name: "मैथिली", english: "Maithili" },
  { code: "bho", hreflang: "bho", name: "भोजपुरी", english: "Bhojpuri" },
] as const;

export type LocaleCode = (typeof locales)[number]["code"];
export type Locale = "en" | LocaleCode;

export const allLocales: readonly { code: Locale; hreflang: string; name: string; english: string; rtl?: boolean }[] =
  [{ code: "en", hreflang: "en", name: "English", english: "English" }, ...locales];

export const isLocale = (value: string): value is LocaleCode => locales.some((locale) => locale.code === value);
export const localeInfo = (code: Locale) => allLocales.find((locale) => locale.code === code)!;

/** Adds the language prefix to an internal page path ("/tools/x/" → "/fr/tools/x/"). Files and other sites are left alone. */
export function localizePath(locale: Locale, href: string): string {
  if (locale === "en" || !href.startsWith("/") || href.startsWith("//")) return href;
  const path = href.split(/[?#]/)[0];
  if (/\.\w+$/.test(path) || isLocale(path.split("/")[1] ?? "")) return href;
  return "/" + locale + href;
}

/** Strips a language prefix: "/fr/tools/x/" → { locale: "fr", path: "/tools/x/" }. */
export function splitLocale(pathname: string): { locale: Locale; path: string } {
  const first = pathname.split("/")[1] ?? "";
  return isLocale(first) ? { locale: first, path: pathname.slice(first.length + 1) || "/" } : { locale: "en", path: pathname };
}
