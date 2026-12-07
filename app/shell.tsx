"use client";

import Link from "@/app/locale-link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { clearStored, readStored, useStorageReady, useStored, writeStored } from "./local-store";
import { deleteAllCopies } from "./recent-files";
import { deleteLatexProjects } from "./latex-store";
import type { ReactNode } from "react";
import { CircleHelp, Clock, Globe, House, Menu, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings as SettingsIcon, Shield, Star, Sun, X } from "lucide-react";
import { categoryPath, toolCategories, toolInCategory, toolPath, tools } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import type { CsvOptions } from "@/lib/tabular-data";
import { allLocales, localizePath, splitLocale } from "@/lib/i18n/locales";
import { useI18n } from "./i18n";
import { homeSearchId, ToolFinder } from "./tool-finder";
import { LogoMark } from "./logo";
import { GitHubIcon, XIcon } from "./brand-icons";
import { projectLinks } from "@/lib/site";
import { offlineEnabled, startOffline, stopOffline } from "./offline";
import { CategoryIcon, cx, segmentSelected } from "./ui";

type Slug = Tool["slug"];
export type Theme = "system" | "light" | "dark";
type Workspace = {
  favorites: Slug[];
  recents: Slug[];
  toggleFavorite: (slug: Slug) => void;
  visitTool: (slug: Slug) => void;
  clearHistory: () => void;
  removeRecent: (slug: Slug) => void;
  /** Puts a saved list back exactly as it was, in the same order (for Undo). */
  restoreSaved: (list: "favorites" | "recent", slugs: Slug[]) => void;
  openFiles: (slug: Slug, files: File[]) => void;
  openToolFile: (slug: Slug, file: File, csvOptions?: CsvOptions) => void;
  pending: { slug: Slug; file: File; csvOptions?: CsvOptions; additionalFiles?: File[] } | null;
  dismissFile: () => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  /** Removes everything this app saved in the browser (favorites, history, drafts, preferences). */
  eraseLocalData: () => void;
  /** Opens the site-wide search with these words already typed. */
  searchAll: (query: string) => void;
};

/** Every localStorage key this app writes starts with one of these. */
export const storagePrefixes = ["svakit-"];
/** Tools whose screen is an editor beside its output, given the full page width. */
const wideTools = ["latex-editor"];

const WorkspaceContext = createContext<Workspace | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Workspace controls require the app shell.");
  return value;
}

/** A saved list of tool slugs, keeping only tools that still exist. */
function parseSlugs(raw: string | null): Slug[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(saved) ? saved.filter((slug) => tools.some((tool) => tool.slug === slug)) : [];
  } catch { return []; }
}

function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { t, href } = useI18n();
  const pathname = usePathname() ?? "/";
  const searchDialog = useRef<HTMLDialogElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  // The finder lists every tool before anything is typed, so it is only mounted while the dialog is open.
  const [searchOpen, setSearchOpen] = useState(false);
  // Saved in this browser (see local-store): read as an external store, so there is nothing to copy into state.
  const favoritesRaw = useStored("svakit-favorites"), recentsRaw = useStored("svakit-recents");
  const favorites = useMemo(() => parseSlugs(favoritesRaw), [favoritesRaw]);
  const recents = useMemo(() => parseSlugs(recentsRaw), [recentsRaw]);
  const [pending, setPending] = useState<Workspace["pending"]>(null);
  const savedTheme = useStored("svakit-theme");
  const theme: Theme = savedTheme === "light" || savedTheme === "dark" ? savedTheme : "system";
  const sidebarCollapsed = useStored("svakit-sidebar") === "collapsed";

  useEffect(() => {
    if (theme !== "system") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme]);

  const setTheme = (next: Theme) => {
    applyTheme(next);
    writeStored("svakit-theme", next === "system" ? null : next);
  };

  const [searchQuery, setSearchQuery] = useState("");
  const searchAll = useCallback((query: string) => {
    drawer.current?.close();
    setSearchQuery(query);
    setSearchOpen(true);
    if (!searchDialog.current?.open) searchDialog.current?.showModal();
  }, []);
  const openSearch = useCallback(() => {
    setSearchQuery("");
    drawer.current?.close();
    const homeSearch = document.getElementById(homeSearchId);
    if (homeSearch) {
      homeSearch.focus();
      homeSearch.scrollIntoView({ block: "center" });
      return;
    }
    setSearchOpen(true);
    if (!searchDialog.current?.open) searchDialog.current?.showModal();
  }, []);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openSearch();
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [openSearch]);

  useEffect(() => { drawer.current?.close(); }, [pathname]);

  useEffect(() => {
    // Offline use is opt-in (Settings). When it's off, remove any worker left from before it was turned off.
    if (!offlineEnabled()) { void stopOffline(); return; }
    // Pages are kept as they load; this first page's files loaded before the worker took over, so hand them over.
    void startOffline().then((worker) => {
      const loaded = performance.getEntriesByType("resource").map((entry) => entry.name).filter((url) => url.startsWith(location.origin));
      worker?.postMessage({ type: "remember", urls: [location.href, ...loaded] });
    });
  }, []);

  const visitTool = useCallback((slug: Slug) => {
    const current = parseSlugs(readStored("svakit-recents"));
    writeStored("svakit-recents", JSON.stringify([slug, ...current.filter((entry) => entry !== slug)].slice(0, 24)));
  }, []);
  const toggleFavorite = (slug: Slug) => {
    writeStored("svakit-favorites", JSON.stringify(favorites.includes(slug) ? favorites.filter((entry) => entry !== slug) : [...favorites, slug]));
  };
  const clearHistory = () => writeStored("svakit-recents", null);
  const removeRecent = (slug: Slug) => writeStored("svakit-recents", JSON.stringify(recents.filter((entry) => entry !== slug)));
  const restoreSaved = (list: "favorites" | "recent", slugs: Slug[]) => writeStored(list === "favorites" ? "svakit-favorites" : "svakit-recents", JSON.stringify(slugs));
  const setSidebarCollapsed = (collapsed: boolean) => {
    // CSS picks the sidebar from this attribute (set before first paint by the script in root.tsx).
    if (collapsed) document.documentElement.dataset.sidebar = "collapsed"; else delete document.documentElement.dataset.sidebar;
    writeStored("svakit-sidebar", collapsed ? "collapsed" : null);
  };
  const eraseLocalData = () => {
    clearStored(storagePrefixes);
    void deleteAllCopies(); // saved copies of recent files (IndexedDB)
    void deleteLatexProjects(); // LaTeX Editor projects (IndexedDB)
    void stopOffline();
    delete document.documentElement.dataset.sidebar;
    applyTheme("system");
  };
  const dismissFile = useCallback(() => setPending(null), []);

  const openToolFile = (slug: Slug, file: File, csvOptions?: CsvOptions) => {
    setPending({ slug, file, csvOptions });
    router.push(href(toolPath(slug)));
  };

  const openFiles = (slug: Slug, [file, ...additionalFiles]: File[]) => {
    if (!file) return;
    setPending({ slug, file, additionalFiles });
    router.push(href(toolPath(slug)));
  };

  const sidebar = <Sidebar pathname={pathname} theme={theme} setTheme={setTheme} openSearch={openSearch} />;
  const compactSidebar = <Sidebar compact pathname={pathname} theme={theme} setTheme={setTheme} openSearch={openSearch} onExpand={() => setSidebarCollapsed(false)} />;

  return (
    <WorkspaceContext.Provider value={{ favorites, recents, toggleFavorite, visitTool, clearHistory, removeRecent, restoreSaved, openFiles, openToolFile, pending, dismissFile, theme, setTheme, sidebarCollapsed, setSidebarCollapsed, eraseLocalData, searchAll }}>
      <a className="fixed top-2 left-2 z-50 -translate-y-[200%] rounded-lg bg-surface px-3 py-2 font-semibold shadow focus:translate-y-0" href="#main">{t("skipToContent")}</a>
      {/* Both sidebars are rendered; CSS shows one from <html data-sidebar>, which is set before first paint. */}
      <div className="app-grid min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh border-e border-line bg-surface lg:block">
          <div className="sidebar-compact h-full">{compactSidebar}</div>
          <div className="sidebar-full relative h-full">
            {sidebar}
            <button type="button" aria-label={t("collapseSidebar")} title={t("collapseSidebar")} className="absolute top-3 end-2 grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink" onClick={() => setSidebarCollapsed(true)}><PanelLeftClose className="size-[1.1rem] rtl:-scale-x-100" /></button>
          </div>
        </aside>
        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-surface/95 px-0 backdrop-blur sm:px-3 lg:hidden">
            <button type="button" aria-label={t("openMenu")} className="grid size-11 place-items-center rounded-lg hover:bg-surface-2" onClick={() => drawer.current?.showModal()}><Menu className="size-5" /></button>
            <Brand compact />
            <button type="button" aria-label={t("searchTools")} className="ms-auto grid size-11 place-items-center rounded-lg hover:bg-surface-2" onClick={openSearch}><Search className="size-5" /></button>
          </header>
          {/* Not focusable on purpose: the skip link moves the keyboard starting point here without it, and a focusable
              <main> makes Chrome leave a stray text cursor in the nearest input when empty space is clicked. */}
          {/* Pages keep a reading width; workspace tools (an editor beside its output) use the whole width. */}
          <main id="main" className={cx("mx-auto w-full flex-1 px-3 pt-4 pb-12 sm:px-6 lg:px-8 lg:pt-7", wideTools.some((slug) => pathname.endsWith(`/tools/${slug}/`) || pathname.endsWith(`/tools/${slug}`)) ? "max-w-none" : "max-w-[84rem]")}>{children}</main>
          <SiteFooter />
        </div>
      </div>
      <dialog ref={drawer} aria-label={t("menu")}
        className="m-0 h-dvh max-h-dvh w-[min(20rem,88vw)] border-e border-line bg-surface p-0 text-ink backdrop:bg-black/50 open:animate-none lg:hidden"
        onClick={(event) => { if (event.target === event.currentTarget) drawer.current?.close(); }}>
        <div className="relative h-full">
          <button type="button" aria-label={t("closeMenu")} className="absolute top-2 end-2 z-10 grid size-11 place-items-center rounded-lg hover:bg-surface-2" onClick={() => drawer.current?.close()}><X className="size-5" /></button>
          {sidebar}
        </div>
      </dialog>
      <dialog ref={searchDialog} aria-labelledby="search-title"
        className="mx-auto mt-[10vh] w-[min(100%-1.5rem,36rem)] rounded-2xl border border-line bg-surface p-4 text-ink shadow-2xl backdrop:bg-black/50"
        onClose={() => setSearchOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) searchDialog.current?.close(); }}>
        <div className="mb-3 flex items-center justify-between"><h2 id="search-title" className="text-lg font-bold">{t("findATool")}</h2>
          <button type="button" aria-label={t("closeSearch")} className="grid size-10 place-items-center rounded-lg hover:bg-surface-2" onClick={() => searchDialog.current?.close()}><X className="size-5" /></button>
        </div>
        {searchOpen && <ToolFinder initialQuery={searchQuery} onChoose={() => searchDialog.current?.close()} />}
      </dialog>
    </WorkspaceContext.Provider>
  );
}

/** Footer with the project's profiles and the privacy page (NN/g: people look for these at the bottom of a page). */
function SiteFooter() {
  const { t } = useI18n();
  const icon = "grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink";
  return <footer className="border-t border-line">
    <div className="mx-auto flex w-full max-w-[84rem] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 py-4 sm:px-6 lg:px-8">
      <p className="inline-flex min-w-0 items-center gap-2 text-sm text-muted" dir="auto">
        <LogoMark className="size-5 shrink-0" /><span className="font-bold text-ink" dir="ltr">svakit</span><span aria-hidden="true">·</span><span className="truncate">{t("homeTitle")}</span>
      </p>
      {/* Three equal icon buttons, each with a tooltip and a spoken label (the X logo is itself an "X", so text labels would read twice). */}
      <nav aria-label="Svakit" className="-mx-1 flex flex-wrap items-center gap-x-2">
        <a className={icon} href={projectLinks.github} target="_blank" rel="noopener noreferrer" aria-label="Svakit on GitHub" title="Svakit on GitHub"><GitHubIcon className="size-[1.15rem]" /></a>
        <a className={icon} href={projectLinks.x} target="_blank" rel="noopener noreferrer" aria-label="Svakit on X" title="Svakit on X"><XIcon className="size-[1.15rem]" /></a>
        <Link className={icon} href="/faq/" aria-label={t("faq")} title={t("faq")}><CircleHelp className="size-[1.15rem]" aria-hidden="true" /></Link>
        <Link className={icon} href="/privacy/" aria-label={t("privacy")} title={t("privacy")}><Shield className="size-[1.15rem]" aria-hidden="true" /></Link>
      </nav>
    </div>
  </footer>;
}

/** The logo. `compact` sizes it for the phone top bar, so it carries the same visual weight as the menu and search icons. */
function Brand({ compact }: { compact?: boolean }) {
  const { href } = useI18n();
  return <Link href={href("/")} dir="ltr" aria-label="Svakit home" className={cx("inline-flex items-center rounded-lg no-underline", compact ? "gap-2" : "gap-2.5")}>
    <LogoMark className={cx("shrink-0", compact ? "size-7" : "size-9")} />
    <span aria-hidden="true" className={cx("leading-none font-extrabold tracking-[-0.045em] text-ink", compact ? "text-[1.25rem]" : "text-[1.5rem]")}>svakit</span>
  </Link>;
}

/** Opens the same page in another language. Each language has its own root layout, so this is a full page load. */
function LanguagePicker({ pathname, compact }: { pathname: string; compact?: boolean }) {
  const { locale, t } = useI18n();
  // Only a listed language: the URL is built from the menu's value.
  const change = (value: string) => { const entry = allLocales.find((option) => option.code === value); if (entry) window.location.assign(localizePath(entry.code, splitLocale(pathname).path)); };
  const options = allLocales.map((entry) => <option key={entry.code} value={entry.code} lang={entry.hreflang}>{entry.name}</option>);
  if (compact) return <label title={t("language")} className="relative grid size-11 shrink-0 place-items-center rounded-lg text-ink/80 hover:bg-surface-2 hover:text-ink has-focus-visible:outline-3 has-focus-visible:outline-focus">
    <Globe className="size-[1.1rem]" aria-hidden="true" />
    <select aria-label={t("language")} value={locale} onChange={(event) => change(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0">{options}</select>
  </label>;
  return <label title={t("language")} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg bg-surface-2 ps-2.5 text-sm font-semibold text-ink hover:bg-surface-3 has-focus-visible:outline-3 has-focus-visible:outline-focus">
    <Globe className="size-4 shrink-0 text-muted" aria-hidden="true" />
    <span className="sr-only">{t("language")}</span>
    <select value={locale} onChange={(event) => change(event.target.value)}
      className="min-h-10 min-w-0 flex-1 cursor-pointer truncate rounded-lg border-0 bg-transparent py-0 ps-0 pe-7 text-sm font-semibold text-ink outline-none">{options}</select>
  </label>;
}

function Sidebar({ pathname, theme, setTheme, openSearch, compact, onExpand }: {
  pathname: string; theme: Theme; setTheme: (theme: Theme) => void; openSearch: () => void; compact?: boolean; onExpand?: () => void;
}) {
  const { t, category: categoryName, href: localize } = useI18n();
  const current = (href: string) => pathname.replace(/\/$/, "") === localize(href).replace(/\/$/, "");
  const themes = [["system", Monitor, t("themeSystem")], ["light", Sun, t("themeLight")], ["dark", Moon, t("themeDark")]] as const;
  const nav = useRef<HTMLElement>(null);
  const storageReady = useStorageReady();
  // On short screens: keep the current page's link in view after navigating.
  useEffect(() => { nav.current?.querySelector("[aria-current=page], [data-active]")?.scrollIntoView({ block: "nearest" }); }, [pathname]);
  if (compact) {
    const icon = (active: boolean) => cx("grid size-11 shrink-0 place-items-center rounded-lg no-underline", active ? "bg-surface-3 text-ink" : "text-ink/80 hover:bg-surface-2 hover:text-ink");
    const index = themes.findIndex(([value]) => value === theme);
    const [, ThemeIcon, themeLabel] = themes[index];
    const [nextTheme] = themes[(index + 1) % themes.length];
    return <div className="flex h-full flex-col items-center gap-1 py-3">
      <button type="button" aria-label={t("expandSidebar")} title={t("expandSidebar")} className={icon(false)} onClick={onExpand}><PanelLeftOpen className="size-[1.15rem] rtl:-scale-x-100" /></button>
      <button type="button" aria-label={t("searchTools") + " (Ctrl K)"} title={t("searchTools") + " (Ctrl K)"} className={icon(false)} onClick={openSearch}><Search className="size-[1.1rem]" /></button>
      <nav aria-label={t("mainNavigation")} className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-1 [scrollbar-width:none] [mask-image:linear-gradient(transparent,#000_12px,#000_calc(100%-12px),transparent)] [&::-webkit-scrollbar]:hidden">
        {([["/", House, t("home")], ["/recent/", Clock, t("recent")], ["/favorites/", Star, t("favorites")]] as const).map(([href, Icon, label]) =>
          <Link key={href} href={href} aria-label={label} title={label} aria-current={current(href) ? "page" : undefined} className={icon(current(href))}><Icon className="size-[1.1rem]" aria-hidden="true" /></Link>)}
        <span className="my-1.5 h-px w-8 shrink-0 bg-line" aria-hidden="true" />
        {toolCategories.map((category) => {
          const href = categoryPath(category);
          return <Link key={category} href={href} aria-label={categoryName(category)} title={categoryName(category)} aria-current={current(href) ? "page" : undefined} className={icon(current(href))}><CategoryIcon category={category} /></Link>;
        })}
      </nav>
      <span className="my-1 h-px w-8 shrink-0 bg-line" aria-hidden="true" />
      <LanguagePicker pathname={pathname} compact />
      <button type="button" aria-label={t("colorTheme") + ": " + themeLabel} title={t("themeTitle", { theme: themeLabel })} className={cx(icon(false), !storageReady && "invisible")} onClick={() => setTheme(nextTheme)}><ThemeIcon className="size-[1.1rem]" /></button>
      <Link href="/settings/" aria-label={t("settings")} title={t("settings")} className={icon(current("/settings/"))}><SettingsIcon className="size-[1.1rem]" aria-hidden="true" /></Link>
    </div>;
  }
  const activeTool = tools.find((tool) => current(toolPath(tool.slug)));
  const item = (active: boolean) => cx("flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-[0.93rem] font-semibold no-underline transition-colors",
    active ? "bg-surface-3 text-ink" : "text-ink/85 hover:bg-surface-2 hover:text-ink");
  return <div className="flex h-full flex-col">
    <div className="flex h-14 shrink-0 items-center px-4 lg:h-16"><Brand /></div>
    <div className="px-3 pb-2">
      <button type="button" onClick={openSearch} className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-line-strong bg-page px-3 text-start text-[0.93rem] text-muted hover:border-muted">
        <Search className="size-4" aria-hidden="true" /><span className="flex-1">{t("searchTools")}</span><kbd className="hidden lg:inline" dir="ltr">Ctrl K</kbd>
      </button>
    </div>
    <nav ref={nav} aria-label={t("mainNavigation")} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
      <ul className="grid gap-0.5">
        <li><Link className={item(current("/"))} aria-current={current("/") ? "page" : undefined} href="/"><House className="size-[1.1rem]" aria-hidden="true" />{t("home")}</Link></li>
        <li><Link className={item(current("/recent/"))} aria-current={current("/recent/") ? "page" : undefined} href="/recent/"><Clock className="size-[1.1rem]" aria-hidden="true" />{t("recent")}</Link></li>
        <li><Link className={item(current("/favorites/"))} aria-current={current("/favorites/") ? "page" : undefined} href="/favorites/"><Star className="size-[1.1rem]" aria-hidden="true" />{t("favorites")}</Link></li>
      </ul>
      <p id="sidebar-categories" className="mt-5 mb-1.5 px-2.5 text-xs font-semibold text-muted">{t("categories")}</p>
      <ul aria-labelledby="sidebar-categories" className="grid gap-0.5">
        {toolCategories.map((category) => {
          const href = categoryPath(category);
          // On a tool page, its category stays highlighted so the sidebar still says where you are.
          const active = current(href) || activeTool?.category === category;
          return <li key={category}>
            <Link className={item(active)} aria-current={current(href) ? "page" : undefined} data-active={active || undefined} href={href}>
              <CategoryIcon category={category} />
              <span className="flex-1">{categoryName(category)}</span>
              <span className="text-xs font-medium text-muted tabular-nums">{tools.filter((tool) => toolInCategory(tool, category)).length}</span>
            </Link>
          </li>;
        })}
      </ul>
    </nav>
    {/* Pages first, preferences last, on two columns so every edge lines up. A page name too long for half the
        width (Russian, Tamil, Portuguese…) gets the whole row instead of being cut off. */}
    <div className="grid grid-cols-2 gap-1.5 border-t border-line p-3">
      <div className="col-span-2 flex flex-wrap gap-1.5">
        <Link className={cx(item(current("/privacy/")), "min-h-10 min-w-max flex-[1_1_calc(50%-0.1875rem)] text-sm")} href="/privacy/"><Shield className="size-4 shrink-0" aria-hidden="true" />{t("privacy")}</Link>
        <Link className={cx(item(current("/settings/")), "min-h-10 min-w-max flex-[1_1_calc(50%-0.1875rem)] text-sm")} href="/settings/"><SettingsIcon className="size-4 shrink-0" aria-hidden="true" />{t("settings")}</Link>
      </div>
      <LanguagePicker pathname={pathname} />
      {/* Hidden (space kept) until the saved theme is known, so it never shows System and then switches. */}
      <div role="group" aria-label={t("colorTheme")} className={cx("flex min-w-0 gap-0.5 rounded-lg bg-surface-2 p-0.5", !storageReady && "invisible")}>
        {themes.map(([value, Icon, label]) =>
          <button key={value} type="button" aria-pressed={theme === value} aria-label={label} title={t("themeTitle", { theme: label })}
            className={cx("grid h-9 min-w-0 flex-1 place-items-center rounded-md", theme === value ? segmentSelected : "text-muted hover:text-ink")}
            onClick={() => setTheme(value)}><Icon className="size-4" aria-hidden="true" /></button>)}
      </div>
    </div>
  </div>;
}
