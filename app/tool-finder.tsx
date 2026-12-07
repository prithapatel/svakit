"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { searchTools, toolPath, tools } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { Search } from "lucide-react";
import { useI18n, useToolNames } from "./i18n";
import { useWorkspace } from "./shell";
import { cx, ToolIcon } from "./ui";

export const homeSearchId = "home-tool-search";

export function ToolFinder({ inline = false, initialQuery = "", onChoose }: { inline?: boolean; initialQuery?: string; onChoose?: () => void }) {
  const router = useRouter();
  const { t, category, href } = useI18n();
  const { localize } = useToolNames();
  const listId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState(!inline);
  const [active, setActive] = useState(0);
  const { favorites, recents } = useWorkspace();
  // Before anything is typed: the inline finder shows nothing; the dialog suggests favorites, recent tools,
  // and the most used tools (the catalog lists them first), instead of all of them.
  const suggestions = useMemo(() => {
    const picked = [...new Set([...favorites, ...recents, ...tools.slice(0, 12).map((tool) => tool.slug)])].slice(0, 8);
    return picked.flatMap((slug) => tools.filter((tool) => tool.slug === slug)).map(localize);
  }, [favorites, recents, localize]);
  const results = !query.trim() ? (inline ? [] : suggestions) : searchTools(query, localize);
  const expanded = open && results.length > 0;

  function choose(tool: Tool) {
    setOpen(false);
    onChoose?.();
    router.push(href(toolPath(tool.slug)));
  }

  return <div className={cx("relative min-w-0", inline && "z-20")}>
    <label className="flex min-h-13 items-center gap-2.5 rounded-xl border border-line-strong bg-page px-3.5 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus">
      <Search className="size-5 shrink-0 text-muted" aria-hidden="true" />
      <span className="sr-only">{t("searchTools")}</span>
      <input
        id={inline ? homeSearchId : undefined}
        autoFocus={!inline}
        type="text"
        inputMode="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded ? listId + "-" + active : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={inline ? t("searchPlaceholderHome") : t("searchPlaceholder")}
        className="min-h-12 min-w-0 flex-1 border-0 bg-transparent p-0 text-[1rem] outline-none"
        value={query}
        onFocus={() => { if (!inline || query.trim()) setOpen(true); }}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(!inline || Boolean(event.target.value.trim()));
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (!results.length) return;
            event.preventDefault();
            const direction = event.key === "ArrowDown" ? 1 : -1;
            const next = open ? Math.max(0, Math.min(results.length - 1, active + direction)) : direction === 1 ? 0 : results.length - 1;
            setOpen(true);
            setActive(next);
            requestAnimationFrame(() => document.getElementById(listId + "-" + next)?.scrollIntoView({ block: "nearest" }));
          } else if (event.key === "Enter" && expanded && results[active]) {
            event.preventDefault();
            choose(results[active]);
          } else if (event.key === "Escape" && inline) {
            setOpen(false);
          }
        }}
      />
      {inline && <kbd className="hidden sm:inline" dir="ltr">Ctrl K</kbd>}
    </label>
    <div hidden={!open} className={cx("mt-2 rounded-xl border border-line bg-surface p-1.5", inline && "absolute inset-x-0 top-full shadow-xl")}>
      <ul id={listId} role="listbox" aria-label={t("matchingTools")} hidden={!expanded} className="max-h-[min(50dvh,22rem)] overflow-y-auto">
        {results.map((tool, index) => <li
          id={listId + "-" + index}
          key={tool.slug}
          role="option"
          aria-selected={index === active}
          onPointerDown={(event) => { if (event.pointerType === "mouse") event.preventDefault(); }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(tool)}
          className="flex min-h-12 items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-surface-2 aria-selected:bg-surface-3"
        ><ToolIcon tool={tool} size="sm" /><span className="grid min-w-0 flex-1"><span className="font-semibold leading-snug">{tool.name}</span><span className="truncate text-[0.8rem] text-muted">{tool.description}</span></span><span className="shrink-0 text-xs text-muted">{category(tool.category)}</span></li>)}
      </ul>
      <p role="status" className={results.length ? "sr-only" : "px-2.5 py-2 text-sm text-muted"}>
        {results.length ? t(results.length === 1 ? "matchingToolOne" : "matchingToolMany", { count: results.length }) : t("noMatchingTools")}
      </p>
    </div>
  </div>;
}
