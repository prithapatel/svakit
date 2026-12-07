"use client";

import { useId } from "react";
import type { KeyboardEvent } from "react";

/**
 * ARIA tabs (the WAI-ARIA Authoring Practices pattern): the tab row is one stop for Tab, arrow keys and Home/End move
 * between tabs and select them, and each tab names the panel it shows. Spread `list` on the row, `tab(id)` on each tab
 * button, and `panel` on the element it shows. Set `focusablePanel` when the panel has nothing focusable inside (such
 * as code output), so keyboard users can still reach and scroll it.
 * For choices that don't switch a panel, use a button group with aria-pressed instead (like `Segmented`).
 */
export function useTabs<T extends string | number>(ids: readonly T[], selected: T, select: (id: T) => void, { focusablePanel = false } = {}) {
  const base = useId();
  const tabId = (id: T) => `${base}tab-${id}`;
  const panelId = `${base}panel`;
  return {
    list: {
      role: "tablist",
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!(event.target instanceof HTMLElement) || event.target.getAttribute("role") !== "tab") return;
        const index = ids.indexOf(selected);
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        const next = step ? (index + step + ids.length) % ids.length : event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault();
        select(ids[next]);
        document.getElementById(tabId(ids[next]))?.focus();
      },
    },
    tab: (id: T) => ({
      id: tabId(id), type: "button" as const, role: "tab", "aria-selected": id === selected, "aria-controls": panelId,
      tabIndex: id === selected ? 0 : -1, onClick: () => select(id),
    }),
    panel: { id: panelId, role: "tabpanel", "aria-labelledby": tabId(selected), ...(focusablePanel ? { tabIndex: 0 } : {}) },
  };
}
