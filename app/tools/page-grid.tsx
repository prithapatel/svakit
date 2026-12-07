"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Check, X } from "lucide-react";
import { normalizeRotation } from "@/lib/pdf-pages";
import { cx } from "../ui";

export type GridPage = { id: number; source: number | null; rotation: number; label: string };

/** Renders one page thumbnail when it scrolls near the viewport, so long documents stay fast. */
function Thumbnail({ document, source, rotation }: { document: PDFDocumentProxy | null | undefined; source: number | null; rotation: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState<string>();
  const key = source + ":" + rotation;
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } }, { rootMargin: "300px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const surface = canvas.current;
    if (!visible || !document || source === null || !surface) return;
    let active = true;
    let task: RenderTask | undefined;
    void document.getPage(source + 1).then(async (page) => {
      if (!active) return;
      const angle = normalizeRotation(page.rotate + rotation);
      const base = page.getViewport({ scale: 1, rotation: angle });
      const viewport = page.getViewport({ scale: Math.min(2, 240 / Math.max(base.width, base.height)), rotation: angle });
      surface.width = Math.max(1, Math.round(viewport.width));
      surface.height = Math.max(1, Math.round(viewport.height));
      task = page.render({ canvas: surface, viewport });
      await task.promise;
      if (active) setRendered(key);
    }).catch(() => {});
    return () => { active = false; task?.cancel(); };
  }, [document, key, rotation, source, visible]);
  if (source === null) return <span className="grid aspect-[3/4] w-full place-items-center bg-white text-xs text-neutral-500 shadow-sm">Blank page</span>;
  return <canvas ref={canvas} aria-hidden="true"
    className={cx("block max-h-full max-w-full bg-white shadow-sm transition-opacity", rendered === key ? "opacity-100" : "aspect-[3/4] w-full opacity-40")} />;
}

/**
 * A grid of page thumbnails. Click selects, Shift-click selects a range, drag reorders,
 * and Alt+Arrow keys move the focused page without dragging.
 */
export function PageGrid({ document, pages, selected, onSelect, onMove, onOpen, mark = "select", label }: {
  document: PDFDocumentProxy | null | undefined;
  pages: GridPage[];
  selected: ReadonlySet<number>;
  onSelect: (id: number, extend: boolean) => void;
  onMove?: (id: number, target: number) => void;
  /** Double-click (or Enter with Ctrl) opens a page, for example in an editor. */
  onOpen?: (id: number) => void;
  mark?: "select" | "remove";
  label: string;
}) {
  const dragging = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return <ul aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]">
    {pages.map((page, index) => {
      const chosen = selected.has(page.id);
      return <li key={page.id} className="min-w-0"
        onDragOver={(event) => { if (onMove && dragging.current !== null) { event.preventDefault(); setOver(page.id); } }}
        onDragLeave={() => setOver((current) => current === page.id ? null : current)}
        onDrop={(event) => { if (onMove && dragging.current !== null) { event.preventDefault(); onMove(dragging.current, index); dragging.current = null; setOver(null); } }}>
        <button type="button" aria-pressed={chosen} draggable={Boolean(onMove)}
          aria-label={page.label + (page.rotation ? ", rotated " + page.rotation + "°" : "") + (chosen ? (mark === "remove" ? ", marked for removal" : ", selected") : "")}
          onClick={(event) => onSelect(page.id, event.shiftKey)}
          onDoubleClick={onOpen ? () => onOpen(page.id) : undefined}
          onDragStart={(event) => { dragging.current = page.id; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", ""); }}
          onDragEnd={() => { dragging.current = null; setOver(null); }}
          onKeyDown={(event) => {
            if (onOpen && event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onOpen(page.id); return; }
            if (!onMove || !event.altKey || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            onMove(page.id, index + (event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1));
          }}
          className={cx("group relative grid w-full gap-1.5 rounded-xl border-2 p-1.5 text-center transition-colors",
            over === page.id ? "border-brand border-dashed" : chosen ? (mark === "remove" ? "border-danger bg-danger-soft" : "border-brand bg-surface-2") : "border-transparent hover:bg-surface-2")}>
          <span className={cx("grid h-36 place-items-center overflow-hidden rounded-md bg-stage p-1.5 sm:h-40", chosen && mark === "remove" && "opacity-45")}>
            <Thumbnail document={document} source={page.source} rotation={page.rotation} />
          </span>
          <span className="truncate text-xs font-semibold">{page.label}</span>
          {chosen && <span aria-hidden="true" className={cx("absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full text-white shadow", mark === "remove" ? "bg-danger dark:text-black" : "bg-brand text-brand-ink")}>
            {mark === "remove" ? <X className="size-4" /> : <Check className="size-4" />}
          </span>}
        </button>
      </li>;
    })}
  </ul>;
}
