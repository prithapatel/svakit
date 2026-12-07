"use client";

import { useSyncExternalStore } from "react";
import { cx } from "./ui";

type Item = { id: string; title: string };

const subscribe = (changed: () => void) => {
  addEventListener("scroll", changed, { passive: true });
  addEventListener("resize", changed);
  return () => { removeEventListener("scroll", changed); removeEventListener("resize", changed); };
};

/** The section being read: the last one whose heading has scrolled past the top, or the last section at the very end of the page. */
function current(items: readonly Item[]) {
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return items[items.length - 1].id;
  let id = items[0].id;
  for (const item of items) if ((document.getElementById(item.id)?.getBoundingClientRect().top ?? Infinity) <= 100) id = item.id;
  return id;
}

/** A page's table of contents that marks the section in view (for long pages, in the space beside the text). */
export function OnThisPage({ label, items, className }: { label: string; items: readonly Item[]; className?: string }) {
  const active = useSyncExternalStore(subscribe, () => current(items), () => items[0].id);
  return <nav aria-labelledby="on-this-page" className={className}>
    <h2 id="on-this-page" className="mb-2 text-xs font-semibold text-muted">{label}</h2>
    <ul className="grid border-s border-line">{items.map(({ id, title }) => <li key={id}>
      <a href={"#" + id} aria-current={active === id ? "location" : undefined}
        className={cx("-ms-px flex min-h-9 items-center border-s-2 py-1 ps-3 text-sm leading-snug no-underline",
          active === id ? "border-brand font-semibold text-ink dark:border-accent" : "border-transparent text-muted hover:border-line-strong hover:text-ink")}>{title}</a>
    </li>)}</ul>
  </nav>;
}
