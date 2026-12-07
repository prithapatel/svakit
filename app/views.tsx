"use client";

import Link from "@/app/locale-link";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ClipboardPaste, File, FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, FolderOpen, Search, ShieldCheck, Star, X } from "lucide-react";
import { categoryPath, toolPath, tools, toolsForFiles } from "@/lib/tools";
import type { Tool, ToolCategory } from "@/lib/tools";
import { useI18n, useToolNames } from "./i18n";
import { storagePrefixes, useWorkspace } from "./shell";
import { useStorageReady, useStored } from "./local-store";
import { setOffline, startOffline } from "./offline";
import { clearRecentFiles, copiesKey, copiesSize, pruneCopies, recordingKey, removeRecentFile, reopenFiles, restoreRecentFiles, setKeepCopies, setRecording, useRecentFiles } from "./recent-files";
import { copyLimits, type RecentFile } from "@/lib/recent-files";
import { button, CategoryIcon, cx, Segmented, Switch, ToolIcon } from "./ui";

// For useSyncExternalStore values that never change after load (like browser support).
const neverChanges = () => () => {};

/** Homepage drop zone. One matching tool opens directly; several are offered as a short choice. */
export function OpenFile() {
  const { openFiles } = useWorkspace();
  const { t } = useI18n();
  const { localize } = useToolNames();
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const [choice, setChoice] = useState<{ files: File[]; tools: Tool[] } | null>(null);
  const take = (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const matches = toolsForFiles(files);
    setError(matches.length ? "" : files.length > 1 ? t("cantOpenTogether") : t("noToolForType"));
    if (matches.length === 1) openFiles(matches[0].slug, files);
    else setChoice(matches.length ? { files, tools: matches } : null);
  };

  if (choice) {
    const label = choice.files.length > 1 ? t("fileCount", { count: choice.files.length }) : choice.files[0].name;
    return <section aria-labelledby="open-with" className="flex min-w-0 flex-col rounded-3xl border border-line bg-surface p-4 sm:p-5">
      <div className="mb-3 flex items-start gap-2">
        <h2 id="open-with" className="flex-1 text-lg font-bold [overflow-wrap:anywhere]">{t("openWith", { name: "\u0000" }).split("\u0000").flatMap((part, index) => index ? [<span key="name" className="text-brand dark:text-accent">{label}</span>, part] : [part])}</h2>
        <button type="button" aria-label={t("chooseDifferentFiles")} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-surface-2" onClick={() => setChoice(null)}><X className="size-5" /></button>
      </div>
      <OpenWith tools={choice.tools.map(localize)} onOpen={(slug) => openFiles(slug, choice.files)} />
    </section>;
  }

  return <section aria-labelledby="open-file-title"
    className={cx("relative flex min-w-0 flex-col justify-center gap-4 overflow-hidden rounded-3xl p-5 text-white sm:p-6",
      "bg-[radial-gradient(ellipse_at_top_right,#2f6250,#16362b_70%)] dark:bg-[radial-gradient(ellipse_at_top_right,#24493c,#12261f_70%)]",
      over && "ring-4 ring-accent ring-offset-2 ring-offset-page")}
    onDragOver={(event) => { event.preventDefault(); setOver(true); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={(event) => { event.preventDefault(); setOver(false); take(event.dataTransfer.files); }}
    onPaste={(event) => { if (event.clipboardData.files.length) { event.preventDefault(); take(event.clipboardData.files); } }}>
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/25 bg-white/10 text-accent"><FolderOpen className="size-6" /></span>
      <div>
        <h2 id="open-file-title" className="text-xl font-bold tracking-tight">{over ? t("dropToOpen") : t("openAnyFile")}</h2>
        <p className="text-[0.92rem] text-white/80">{t("openFileHint")}</p>
      </div>
    </div>
    <input ref={picker} hidden type="file" multiple accept="application/pdf,.pdf,image/*,.heic,.heif,.json,.txt,.md,.csv,.tsv"
      onChange={(event) => { take(event.target.files); event.target.value = ""; }} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button className={button("accent", undefined, "wide")} type="button" onClick={() => picker.current?.click()}>{t("chooseFiles")}</button>
      <span className="hidden items-center gap-1.5 text-sm text-white/75 sm:inline-flex"><ClipboardPaste className="size-4" aria-hidden="true" />{t("orDropHere")}</span>
    </div>
    {error && <p role="alert" className="rounded-lg bg-black/25 px-3 py-2 text-sm text-[#ffd9d2]">{error}</p>}
    <p className="inline-flex items-center gap-1.5 text-[0.82rem] text-white/70"><ShieldCheck className="size-4 text-accent" aria-hidden="true" />{t("nothingUploaded")}</p>
  </section>;
}

/**
 * Tools that can open the dropped files. Images match almost a hundred tools, so the first few
 * (the catalog lists the most used first) come with descriptions; the rest are behind "Show all", grouped and filterable.
 */
function OpenWith({ tools: matches, onOpen }: { tools: Tool[]; onOpen: (slug: Tool["slug"]) => void }) {
  const { t, category } = useI18n();
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState("");
  const top = matches.slice(0, 8);
  const row = (tool: Tool, index: number, detailed: boolean) => <li key={tool.slug}>
    <button type="button" autoFocus={index === 0 && !all} onClick={() => onOpen(tool.slug)}
      className="flex min-h-12 w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start hover:bg-surface-2">
      <ToolIcon tool={tool} size="sm" />
      <span className="grid min-w-0 gap-0.5 pt-0.5"><span className="font-semibold leading-snug">{tool.name}</span>
        {detailed && <span className="line-clamp-2 text-[0.82rem] leading-snug text-muted">{tool.description}</span>}</span>
    </button>
  </li>;
  if (!all || matches.length <= top.length) return <>
    <ul className="grid gap-1 sm:grid-cols-2">{top.map((tool, index) => row(tool, index, true))}</ul>
    {matches.length > top.length && <button type="button" className={button("secondary", "mt-3 self-start")} onClick={() => setAll(true)}>{t("showAllTools", { count: matches.length })}</button>}
  </>;
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = matches.filter((tool) => words.every((word) => (tool.name + " " + tool.description).toLowerCase().includes(word)));
  const groups = [...new Set(shown.map((tool) => tool.category))];
  return <>
    <input type="search" autoFocus aria-label={t("filterTools")} placeholder={t("filterTools")} value={filter} onChange={(event) => setFilter(event.target.value)} className="mb-3 w-full" />
    <div className="grid max-h-[min(60svh,28rem)] gap-4 overflow-y-auto">
      {groups.map((group) => <section key={group} aria-label={category(group)}>
        <h3 className="mb-1 px-2.5 text-xs font-semibold text-muted">{category(group)}</h3>
        <ul className="grid gap-1 sm:grid-cols-2">{shown.filter((tool) => tool.category === group).map((tool, index) => row(tool, index, false))}</ul>
      </section>)}
      {!shown.length && <p className="px-2.5 text-sm text-muted">{t("noMatchingTools")}</p>}
    </div>
  </>;
}

export function ToolCards({ items, heading: Heading = "h3", action }: {
  items: readonly Tool[]; heading?: "h2" | "h3";
  /** One button per card (remove, unfavorite), shown in the card's corner next to its link. */
  action?: (tool: Tool, index: number) => React.ReactNode;
}) {
  return <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{items.map((tool, index) => <li key={tool.slug} className="relative min-w-0">
    <Link href={toolPath(tool.slug)}
      className={cx("group flex h-full items-start gap-3 rounded-2xl border border-line bg-surface p-3.5 no-underline transition hover:-translate-y-px hover:border-line-strong hover:shadow-md focus-visible:-translate-y-px", action && "pe-13")}>
      <ToolIcon tool={tool} />
      <span className="grid min-w-0 gap-0.5">
        <Heading className="text-[1rem] font-bold tracking-tight group-hover:underline group-hover:underline-offset-4">{tool.name}</Heading>
        <span className="text-[0.88rem] leading-snug text-muted">{tool.description}</span>
      </span>
    </Link>
    {action && <div className="absolute end-2 top-2">{action(tool, index)}</div>}
  </li>)}</ul>;
}

/**
 * A category's tools with a filter scoped to that category. Every card is in the server HTML;
 * typing only hides the ones that don't match. Matches the translated name and description,
 * and the English slug, so English words work in every language.
 */
export function CategoryTools({ category, items }: { category: ToolCategory; items: readonly Tool[] }) {
  const { t, category: name } = useI18n();
  const { searchAll } = useWorkspace();
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? items.filter((tool) => {
    const text = (tool.name + " " + tool.description + " " + tool.slug.replace(/-/g, " ")).toLowerCase();
    return words.every((word) => text.includes(word));
  }) : items;
  return <>
    <label className="mb-4 flex min-h-11 max-w-md items-center gap-2.5 rounded-xl border border-line-strong bg-page px-3 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus">
      <Search className="size-[1.1rem] shrink-0 text-muted" aria-hidden="true" />
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        aria-label={t("searchInCategory", { category: name(category) })} placeholder={t("searchInCategory", { category: name(category) })}
        autoComplete="off" spellCheck={false} enterKeyHint="search"
        className="min-h-10 min-w-0 flex-1 border-0 bg-transparent p-0 outline-none" />
    </label>
    <p className="sr-only" role="status">{words.length ? t(shown.length === 1 ? "toolCountOne" : "toolCountMany", { count: shown.length }) : ""}</p>
    {shown.length ? <ToolCards items={shown} heading="h2" /> : <EmptyNote>
      <p dir="auto">{t("noCategoryMatches", { category: name(category), query: query.trim() })}</p>
      <button type="button" className={button("secondary", "mt-3")} onClick={() => searchAll(query.trim())}><Search className="size-4" aria-hidden="true" />{t("searchAllTools")}</button>
    </EmptyNote>}
  </>;
}

/** Home page catalog: the first tools of each category, already translated by the server. */
export function Catalog({ sections }: { sections: { category: ToolCategory; count: number; items: Tool[] }[] }) {
  const { t } = useI18n();
  return <div className="mt-10 grid gap-10" id="tools">
    {sections.map(({ category, count, items }) => <section key={category} aria-labelledby={"category-" + category} className="scroll-mt-20">
      <CategoryHeading category={category} count={count} id={"category-" + category}
        action={count > items.length && <Link className="inline-flex items-center gap-1 text-sm font-semibold text-brand dark:text-accent" href={categoryPath(category)}>{t("allCount", { count })}<ArrowRight className="size-4 rtl:-scale-x-100" aria-hidden="true" /></Link>} />
      <ToolCards items={items} />
    </section>)}
  </div>;
}

export function CategoryHeading({ category, count, id, action, level: Heading = "h2" }: {
  category: ToolCategory; count: number; id?: string; action?: React.ReactNode; level?: "h1" | "h2";
}) {
  const { t, category: name } = useI18n();
  return <div className="mb-3.5 flex items-center gap-2.5">
    <CategoryIcon category={category} large={Heading === "h1"} />
    <Heading id={id} className={Heading === "h1" ? "text-3xl font-extrabold tracking-tight" : "text-xl font-bold tracking-tight"}>{name(category)}</Heading>
    <span className="text-sm text-muted tabular-nums">{t(count === 1 ? "toolCountOne" : "toolCountMany", { count })}</span>
    {action && <span className="ms-auto">{action}</span>}
  </div>;
}

export function QuickAccess() {
  const { favorites, recents } = useWorkspace();
  const { t } = useI18n();
  const { ready, localize } = useToolNames();
  const pinned = favorites.flatMap((slug) => tools.filter((tool) => tool.slug === slug));
  const recent = recents.filter((slug) => !favorites.includes(slug)).flatMap((slug) => tools.filter((tool) => tool.slug === slug));
  const items = [...pinned, ...recent].slice(0, 6);
  if (!items.length || !ready) return null;
  return <section aria-labelledby="quick-access-title" className="mt-6">
    <h2 id="quick-access-title" className="mb-2 text-sm font-semibold text-muted">{t("jumpBackIn")}</h2>
    <ul className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">{items.map((tool) => <li key={tool.slug} className="shrink-0">
      {/* Corner radius = icon radius (6px) + padding (8px), so the icon sits evenly inside the chip. */}
      <Link href={toolPath(tool.slug)} className="inline-flex min-h-11 items-center gap-2.5 rounded-[14px] border border-line bg-surface p-[7px] pe-3.5 text-sm font-semibold no-underline hover:border-line-strong hover:bg-surface-2">
        <ToolIcon tool={tool} size="sm" />{localize(tool).name}
        {favorites.includes(tool.slug) && <Star className="size-3.5 fill-current text-amber-500" aria-label={t("favorite")} />}
      </Link>
    </li>)}</ul>
  </section>;
}

export function SavedTools({ mode }: { mode: "favorites" | "recent" }) {
  const { favorites, recents, toggleFavorite, removeRecent, clearHistory, restoreSaved } = useWorkspace();
  const recentFiles = useRecentFiles();
  const { t } = useI18n();
  const { ready, localize } = useToolNames();
  const [undo, setUndo] = useState<{ message: string; slugs: Tool["slug"][] } | null>(null);
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const undoButton = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback(() => setUndo(null), []);
  const list = mode === "favorites" ? favorites : recents;
  const items = list.flatMap((name) => tools.filter((tool) => tool.slug === name)).map(localize);
  if (!ready) return null;

  // Keyboard focus stays in the list after a card disappears: the next card's button, else the previous one, else Undo.
  const keepFocus = (index: number) => {
    const neighbor = items[index + 1] ?? items[index - 1];
    requestAnimationFrame(() => (neighbor ? actions.current.get(neighbor.slug) : undoButton.current)?.focus());
  };
  const remove = (tool: Tool, index: number) => {
    setUndo({ message: t(mode === "favorites" ? "removedFromFavorites" : "removedFromHistory", { name: tool.name }), slugs: list });
    if (mode === "favorites") toggleFavorite(tool.slug); else removeRecent(tool.slug);
    keepFocus(index);
  };
  const clear = () => {
    setUndo({ message: t("historyCleared"), slugs: list });
    clearHistory();
    requestAnimationFrame(() => undoButton.current?.focus());
  };
  const action = (tool: Tool, index: number) => {
    const label = t(mode === "favorites" ? "removeToolFromFavorites" : "removeToolFromHistory", { name: tool.name });
    return <button type="button" ref={(element) => { if (element) actions.current.set(tool.slug, element); else actions.current.delete(tool.slug); }}
      aria-label={label} title={label} onClick={() => remove(tool, index)}
      className={cx("grid size-10 place-items-center rounded-lg hover:bg-surface-2", mode === "favorites" ? "text-amber-500" : "text-muted hover:text-ink")}>
      {mode === "favorites" ? <Star className="size-[1.1rem] fill-current" aria-hidden="true" /> : <X className="size-[1.1rem]" aria-hidden="true" />}
    </button>;
  };

  return <>
    {mode === "recent" && <RecentFileList />}
    {mode === "recent" && recentFiles.length > 0 && <h2 className="mb-1 text-xl font-bold tracking-tight">{t("recentTools")}</h2>}
    {items.length ? <>
      <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t(items.length === 1 ? "toolCountOne" : "toolCountMany", { count: items.length })}</p>
        {mode === "recent" && <button type="button" className={button("secondary")} onClick={clear}>{t("clearHistory")}</button>}
      </div>
      {/* Under the "Recent tools" heading when files are listed above, the cards are one level down. */}
      <ToolCards items={items} heading={mode === "recent" && recentFiles.length > 0 ? "h3" : "h2"} action={action} />
    </> : <EmptyNote>
      <p>{mode === "favorites" ? t("favoritesEmpty") : t("recentEmpty")}</p>
      <Link href="/" className={button("secondary", "mt-3")}>{t("browseTools")}</Link>
    </EmptyNote>}
    <UndoBar message={undo?.message ?? null} buttonRef={undoButton} onDismiss={dismiss}
      onUndo={() => { if (undo) restoreSaved(mode, undo.slugs); setUndo(null); }} />
  </>;
}

/**
 * A short-lived message with Undo, at the bottom of the screen. Undo is kinder than a confirmation for actions that are
 * easy to reverse. It stays while hovered or focused (so it never vanishes mid-read) and is announced to screen readers.
 */
function UndoBar({ message, onUndo, onDismiss, buttonRef }: { message: string | null; onUndo: () => void; onDismiss: () => void; buttonRef: React.RefObject<HTMLButtonElement | null> }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!message || held) return;
    const timer = setTimeout(onDismiss, 8000);
    return () => clearTimeout(timer);
  }, [message, held, onDismiss]);
  return <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
    {message && <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-xl bg-ink py-1.5 ps-4 pe-1.5 text-sm text-page shadow-lg"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span className="min-w-0 truncate pe-2">{message}</span>
      <button ref={buttonRef} type="button" className="min-h-10 shrink-0 rounded-lg px-3 font-bold underline underline-offset-4 hover:bg-page/15" onClick={onUndo}>{t("undo")}</button>
      <button type="button" aria-label={t("dismiss")} title={t("dismiss")} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-page/15" onClick={onDismiss}><X className="size-4" aria-hidden="true" /></button>
    </div>}
  </div>;
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <div className="max-w-xl rounded-2xl border border-line bg-surface p-5 leading-relaxed text-muted">{children}</div>;
}

const formatSize = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(1) + " MB";

/** Bytes this app keeps in localStorage (keys and values are UTF-16). */
function localStorageBytes() {
  try {
    return Object.keys(localStorage).filter((key) => storagePrefixes.some((prefix) => key.startsWith(prefix)))
      .reduce((sum, key) => sum + (key.length + (localStorage.getItem(key) ?? "").length) * 2, 0);
  } catch { return 0; }
}

type OfflineStatus = { saved: number; total: number; stored: number; sent: number };

/** A titled group of settings, shown as one card of rows. */
function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="grid gap-2">
    <h2 id={id} className="px-1 text-sm font-semibold text-muted">{title}</h2>
    <div className="divide-y divide-line rounded-2xl border border-line bg-surface">{children}</div>
  </section>;
}

/** One setting: what it is on the left, its control on the right (below it on narrow screens). */
function SettingRow({ title, description, htmlFor, wideControl = false, children }: {
  title: string; description?: React.ReactNode; htmlFor?: string; children?: React.ReactNode;
  /** The control takes the full row on phones (for wide controls like a segmented choice). */
  wideControl?: boolean;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
    <div className="min-w-0 flex-1 basis-60">
      {htmlFor ? <label htmlFor={htmlFor} className="font-semibold">{title}</label> : <p className="font-semibold">{title}</p>}
      {description && <div className="mt-0.5 text-sm text-muted">{description}</div>}
    </div>
    {children && <div className={cx("flex shrink-0 items-center gap-3", wideControl && "max-sm:w-full")}>{children}</div>}
  </div>;
}

/**
 * Light offline, off until turned on (app/offline.ts): pages the visitor opens are then kept as they load (no extra
 * downloads); "Save all" fetches every page of this language on request; turning it off removes the worker and its copy.
 */
function OfflineSettings() {
  const { locale } = useI18n();
  const ready = useStorageReady();
  const enabled = useStored("svakit-offline") === "on";
  const supported = useSyncExternalStore(neverChanges, () => "serviceWorker" in navigator, () => true);
  // The offline worker while offline use is on: undefined while it starts, null where it can't run (this preview, or no support).
  const [worker, setWorker] = useState<ServiceWorker | null | undefined>(undefined);
  const [status, setStatus] = useState<OfflineStatus | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!enabled || !supported) return;
    const listen = ({ data }: MessageEvent) => {
      if (!data?.offline || data.locale !== locale) return;
      if (data.type === "status") setStatus(data.error ? null : data);
      if (data.type === "progress") setProgress({ done: data.done, total: data.total });
      // Saving finished: show it right away (a fresh count takes a few seconds on 3,700 files).
      if (data.type === "done") { setProgress(null); setStatus((current) => current && { ...current, saved: current.total }); }
      if (data.type === "failed") { setProgress(null); setMessage("Saving stopped, probably because the connection dropped. Try again; what’s saved stays saved."); }
    };
    navigator.serviceWorker.addEventListener("message", listen);
    let live = true;
    // The same registration the app shell starts, so this never looks before the worker exists.
    void startOffline().then((active) => {
      if (!live) return;
      setWorker(active);
      active?.postMessage({ type: "offline-status", locale });
    });
    return () => { live = false; navigator.serviceWorker.removeEventListener("message", listen); };
  }, [enabled, locale, supported]);

  const toggle = (on: boolean) => {
    setWorker(undefined); setStatus(null); setProgress(null);
    setMessage(on ? "" : "Offline use is off. Nothing from this site is stored for offline use.");
    void setOffline(on).catch(() => setMessage("This browser can’t store pages for offline use."));
  };
  const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1048576)) + " MB";
  const complete = status && status.saved >= status.total;

  const switchId = useId();
  return <SettingsGroup title="Offline use">
    <SettingRow title="Keep pages for offline use" htmlFor={switchId} description={<>
      When on, pages and tools you open are kept on this device, so they work without a connection next time. This uses no extra data.
      {enabled && (!supported || worker === null) && <span className="mt-1 block">Offline use starts working in the published site; it isn’t available in this preview or browser.</span>}
    </>}>
      <Switch id={switchId} checked={ready ? enabled : undefined} onChange={toggle} />
    </SettingRow>
    {enabled && supported && worker !== null && <SettingRow title="Save every tool now" description={<>
      {status
        ? complete ? "Every tool is saved on this device." : `${status.saved.toLocaleString()} of ${status.total.toLocaleString()} files saved. Saving the rest downloads about ${megabytes(status.sent * (1 - status.saved / Math.max(1, status.total)))} and uses about ${megabytes(status.stored)} of storage.`
        : "Checking what’s saved…"}
      {progress && <span className="mt-3 grid gap-1.5" role="status">
        <span className="block h-2 overflow-clip rounded-full bg-surface-3"><span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: progress.done / Math.max(1, progress.total) * 100 + "%" }} /></span>
        <span className="tabular-nums">Saving… {Math.round(progress.done / Math.max(1, progress.total) * 100)}%</span>
      </span>}
    </>}>
      {!progress && !complete && <button type="button" className={button("secondary")} disabled={!status} onClick={() => { setMessage(""); worker?.postMessage({ type: "cache-all", locale }); setProgress({ done: status?.saved ?? 0, total: status?.total ?? 1 }); }}>Save all</button>}
    </SettingRow>}
    {message && <p role="status" className="px-5 py-3 text-sm text-muted">{message}</p>}
  </SettingsGroup>;
}

export function Settings() {
  const { clearHistory, recents, favorites, theme, setTheme, sidebarCollapsed, setSidebarCollapsed, eraseLocalData } = useWorkspace();
  const [usage, setUsage] = useState<{ local: number; offline: number | null } | null>(null);
  const [erased, setErased] = useState(false);
  const measure = useCallback(() => {
    void (async () => {
      let offline: number | null = null;
      try {
        // The offline copy of the app lives in Cache Storage.
        const estimate = await navigator.storage?.estimate?.();
        offline = estimate?.usage ?? null;
      } catch { /* Not available. */ }
      setUsage({ local: localStorageBytes(), offline });
    })();
  }, []);
  // Storage use is outside React: measure it again whenever something saved changes.
  const recentFiles = useRecentFiles();
  const recording = useStored(recordingKey) !== "off", keepCopies = useStored(copiesKey) === "on";
  useEffect(() => { measure(); }, [measure, recents, favorites, theme, sidebarCollapsed, recentFiles]);
  const sidebarId = useId(), recordingId = useId(), copiesId = useId();
  const storageReady = useStorageReady();
  return <div className="grid max-w-3xl gap-8">
    <p className="text-sm text-muted">Everything here is saved in this browser only. Nothing is synced or sent anywhere.</p>
    <SettingsGroup title="Appearance">
      <SettingRow title="Theme" description="System follows your device setting." wideControl>
        <div className={cx("w-full sm:w-72", !storageReady && "invisible")}><Segmented label="Theme" hideLabel value={theme} onChange={setTheme} options={[["system", "System"], ["light", "Light"], ["dark", "Dark"]]} /></div>
      </SettingRow>
      <SettingRow title="Compact sidebar" htmlFor={sidebarId} description="Show only icons on large screens, for more room.">
        <Switch id={sidebarId} checked={storageReady ? sidebarCollapsed : undefined} onChange={setSidebarCollapsed} />
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup title="History">
      <SettingRow title="Recently used tools" description={`Used for “Jump back in” on the home page. ${recents.length} ${recents.length === 1 ? "tool" : "tools"} in your history.`}>
        <button type="button" className={button("secondary")} disabled={recents.length === 0} onClick={clearHistory}>Clear history</button>
      </SettingRow>
      <SettingRow title="Recent files" htmlFor={recordingId} description={`Remembers the names, sizes, and small previews of files you open, for the home and Recent pages. ${recentFiles.length} ${recentFiles.length === 1 ? "file" : "files"} remembered.`}>
        <button type="button" className={button("secondary")} disabled={recentFiles.length === 0} onClick={() => void clearRecentFiles()}>Clear</button>
        <Switch id={recordingId} checked={storageReady ? recording : undefined} onChange={(on) => void setRecording(on)} />
      </SettingRow>
      <SettingRow title="Keep copies of recent files" htmlFor={copiesId} description={<>
        Also keeps the files themselves in this browser, so a recent file opens again with one click. Up to {copyLimits.maxTotalBytes / 1048576} MB in total; files over {copyLimits.maxEntryBytes / 1048576} MB aren’t kept.
        {!recording && <span className="mt-1 block">Turn on Recent files to use this.</span>}
      </>}>
        <Switch id={copiesId} disabled={!recording} checked={storageReady ? keepCopies && recording : undefined} onChange={(on) => void setKeepCopies(on)} />
      </SettingRow>
    </SettingsGroup>
    <OfflineSettings />
    <SettingsGroup title="Stored data">
      <SettingRow title="Favorites, history, drafts, and preferences"><span className="text-sm font-semibold tabular-nums">{usage ? formatSize(usage.local) : "…"}</span></SettingRow>
      <SettingRow title="Saved copies of recent files"><span className="text-sm font-semibold tabular-nums">{formatSize(copiesSize(recentFiles))}</span></SettingRow>
      <SettingRow title="Offline copy of the app"><span className="text-sm font-semibold tabular-nums">{usage?.offline != null ? formatSize(Math.max(0, usage.offline - usage.local - copiesSize(recentFiles))) : usage ? "Not available" : "…"}</span></SettingRow>
      <SettingRow title="Erase all local data" description={<>
        Removes your favorites, history, recent files and their copies, drafts, and preferences from this browser, and turns off offline use (deleting the offline copy).
        {erased && <span role="status" className="mt-1 block text-success">Local data erased.</span>}
      </>}>
        <button type="button" className={button("danger")} disabled={erased && !favorites.length && !recents.length && !recentFiles.length}
          onClick={() => { if (confirm("Erase all data this site saved in this browser? Favorites, history, recent files, drafts, preferences, and the offline copy will be removed.")) { eraseLocalData(); setErased(true); measure(); } }}>Erase</button>
      </SettingRow>
    </SettingsGroup>
  </div>;
}

/** An icon for a file type, as an element (so no component is chosen during render). */
function fileIcon(type: string, name: string, className: string) {
  const props = { className, "aria-hidden": true } as const;
  if (type.startsWith("image/")) return <FileImage {...props} />;
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return <FileText {...props} />;
  if (type.startsWith("audio/")) return <FileAudio {...props} />;
  if (type.startsWith("video/")) return <FileVideo {...props} />;
  if (/zip|tar|gzip|compressed/.test(type) || /\.(zip|tar|gz|tgz|7z|rar)$/i.test(name)) return <FileArchive {...props} />;
  if (/csv|spreadsheet|excel/.test(type) || /\.(csv|tsv|xlsx?)$/i.test(name)) return <FileSpreadsheet {...props} />;
  if (/json|xml|javascript|html|css/.test(type)) return <FileCode {...props} />;
  return <File {...props} />;
}

/** "5 minutes ago" in the page's language. */
function timeAgo(time: number, locale: string) {
  const seconds = Math.round((time - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  return format.format(0, "minute");
}

/** A recent file's preview: the stored thumbnail for images, otherwise an icon for its type. */
function FileThumb({ file, size }: { file: RecentFile; size: "sm" | "lg" }) {
  const box = size === "lg" ? "size-12 rounded-[10px]" : "size-7 rounded-md";
  // eslint-disable-next-line @next/next/no-img-element -- a tiny data URL from this browser's storage; next/image can't optimize it.
  return file.thumb ? <img src={file.thumb} alt="" className={cx(box, "shrink-0 border border-line bg-surface-2 object-cover")} />
    : <span className={cx(box, "grid shrink-0 place-items-center border border-line bg-surface-2 text-muted")}>{fileIcon(file.type, file.name, size === "lg" ? "size-5" : "size-4")}</span>;
}

/** Opens a recent file: its saved copy when there is one, otherwise just the tool it was opened in. */
function useOpenRecent() {
  const { openFiles } = useWorkspace();
  const router = useRouter();
  const { href } = useI18n();
  return async (file: RecentFile) => {
    const files = await reopenFiles(file);
    if (files) openFiles(file.slug as Tool["slug"], files); else router.push(href(toolPath(file.slug as Tool["slug"])));
  };
}

/** Recent files on the home page, under "Jump back in". Hidden until there is something to show. */
export function RecentFileChips() {
  const files = useRecentFiles();
  const { t } = useI18n();
  const open = useOpenRecent();
  if (!files.length) return null;
  return <section aria-labelledby="recent-files-title" className="mt-4">
    <h2 id="recent-files-title" className="mb-2 text-sm font-semibold text-muted">{t("recentFiles")}</h2>
    <ul className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">{files.slice(0, 6).map((file) => <li key={file.id} className="shrink-0">
      {/* Corner radius = preview radius (6px) + padding (8px), like the tool chips above. */}
      <button type="button" onClick={() => void open(file)} className="inline-flex min-h-11 max-w-64 items-center gap-2.5 rounded-[14px] border border-line bg-surface p-[7px] pe-3.5 text-sm font-semibold hover:border-line-strong hover:bg-surface-2">
        <FileThumb file={file} size="sm" /><span className="min-w-0 truncate">{file.name}</span>
      </button>
    </li>)}</ul>
  </section>;
}

/** Recent files on the Recent page: open, remove (with Undo), or clear. */
function RecentFileList() {
  const files = useRecentFiles();
  const { t, locale } = useI18n();
  const { ready, localize } = useToolNames();
  const open = useOpenRecent();
  const [undo, setUndo] = useState<{ message: string; files: RecentFile[] } | null>(null);
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const undoButton = useRef<HTMLButtonElement>(null);
  // Copies of removed files are deleted once Undo is gone (or on the next visit).
  const dismiss = useCallback(() => { setUndo(null); void pruneCopies(); }, []);
  useEffect(() => { void pruneCopies(); }, []);
  if (!ready || (!files.length && !undo)) return null;
  const toolName = (slug: string) => { const tool = tools.find((item) => item.slug === slug); return tool ? localize(tool).name : slug; };
  const remove = (file: RecentFile, index: number) => {
    setUndo({ message: t("removedFromRecentFiles", { name: file.name }), files });
    removeRecentFile(file.id);
    const neighbor = files[index + 1] ?? files[index - 1];
    requestAnimationFrame(() => (neighbor ? actions.current.get(neighbor.id) : undoButton.current)?.focus());
  };
  const clear = () => {
    // Clearing deletes the copies too, so it has no Undo; the list itself can come back without them.
    setUndo({ message: t("recentFilesCleared"), files: files.map((file) => ({ ...file, saved: false })) });
    void clearRecentFiles();
    requestAnimationFrame(() => undoButton.current?.focus());
  };
  return <section aria-labelledby="recent-files-heading" className="mb-10">
    <div className="mb-3 flex min-h-11 flex-wrap items-center justify-between gap-3">
      <h2 id="recent-files-heading" className="text-xl font-bold tracking-tight">{t("recentFiles")}</h2>
      {files.length > 0 && <button type="button" className={button("secondary")} onClick={clear}>{t("clearFiles")}</button>}
    </div>
    {files.length > 0 && <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">{files.map((file, index) => {
      const label = t("removeFileFromRecent", { name: file.name });
      return <li key={file.id} className="flex items-center gap-1 rounded-2xl border border-line bg-surface p-2 pe-1.5 hover:border-line-strong">
        <button type="button" onClick={() => void open(file)} className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] text-start">
          <FileThumb file={file} size="lg" />
          <span className="grid min-w-0 gap-0.5">
            <span className="truncate font-semibold">{file.name}{file.count > 1 && <span className="font-normal text-muted"> {t("moreFiles", { count: file.count - 1 })}</span>}</span>
            <span className="truncate text-sm text-muted">{toolName(file.slug)} · {formatSize(file.totalSize)} · {timeAgo(file.time, locale)}{file.saved && <> · <span className="font-semibold text-success">{t("fileSaved")}</span></>}</span>
          </span>
        </button>
        <button type="button" ref={(element) => { if (element) actions.current.set(file.id, element); else actions.current.delete(file.id); }}
          aria-label={label} title={label} onClick={() => remove(file, index)} className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
          <X className="size-[1.1rem]" aria-hidden="true" />
        </button>
      </li>;
    })}</ul>}
    <UndoBar message={undo?.message ?? null} buttonRef={undoButton} onDismiss={dismiss}
      onUndo={() => { if (undo) restoreRecentFiles(undo.files); setUndo(null); }} />
  </section>;
}
