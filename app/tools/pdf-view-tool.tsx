"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Copy, Crop, Download, FileUp, LoaderCircle, Maximize, Minus, Plus, Presentation, Search, X } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { dragRect, findOffsets, stepZoom, zoomScale } from "@/lib/pdf-view";
import type { Rect, Zoom } from "@/lib/pdf-view";
import { Alert, button, cx, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { usePdfRenderer } from "./pdf-preview";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "pdf-view" }>["slug"];
type Size = { width: number; height: number };
type Match = { page: number; item: number; offset: number };
type Capture = { page: number; rect: Rect; url: string; blob: Blob; width: number; height: number };

const presets: Record<Slug, { title: string; formats: string }> = {
  "pdf-viewer": { title: "Drop a PDF to read it", formats: "Zoom, search, and select text. The file opens on this device and is never uploaded." },
  "pdf-presentation": { title: "Drop a PDF to present it", formats: "Full-screen slides with keyboard, click, and swipe navigation." },
  "pdf-screenshot": { title: "Drop a PDF to capture part of a page", formats: "Drag a rectangle on any page and save it as a sharp PNG, or copy it." },
};
const maxCanvasPixels = 16_000_000;

/** Renders one page into a canvas at the given CSS scale, sharp on high-density screens. */
function paint(page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number): RenderTask {
  const ratio = window.devicePixelRatio || 1;
  const base = page.getViewport({ scale });
  const density = Math.min(ratio, Math.sqrt(maxCanvasPixels / Math.max(1, base.width * base.height)));
  const viewport = page.getViewport({ scale: scale * density });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  return page.render({ canvas, viewport });
}

export function PdfViewTool({ tool }: { tool: Extract<Tool, { kind: "pdf-view" }> }) {
  const slug = tool.slug as Slug;
  const capturing = slug === "pdf-screenshot";
  const [source, setSource] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [error, setError] = useState("");
  const pdf = usePdfRenderer(source?.bytes);
  const [sizes, setSizes] = useState<{ pdf: PDFDocumentProxy; list: Size[] } | null>(null);
  const [zoom, setZoom] = useState<Zoom>("width");
  const [frame, setFrame] = useState<Size>({ width: 800, height: 600 });
  const [current, setCurrent] = useState(0);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<{ query: string; list: Match[] } | null>(null);
  const [active, setActive] = useState(0);
  const [presenting, setPresenting] = useState<number | null>(null);
  const [selecting, setSelecting] = useState(capturing);
  const [resolution, setResolution] = useState<"1" | "2" | "3" | "4">("2");
  const [capture, setCapture] = useState<Capture | null>(null);
  const [captureError, setCaptureError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const texts = useRef(new Map<number, string[]>());
  const jumping = useRef(false);

  const intake = useFileIntake({
    slug, accept: "application/pdf,.pdf", allows: isPdfFile, onFiles: ([file]) => {
      if (!isPdfFile(file)) { setError("Choose a file in PDF format."); return; }
      setError("");
      void file.arrayBuffer().then((bytes) => {
        texts.current = new Map();
        setCapture(null); setQuery(""); setMatches(null); setCurrent(0); setZoom("width");
        setSource({ name: file.name, bytes });
      });
    },
  });

  useEffect(() => {
    if (!pdf) return;
    let active = true;
    void (async () => {
      const list: Size[] = [];
      for (let index = 0; index < pdf.numPages; index++) {
        const page = await pdf.getPage(index + 1);
        const viewport = page.getViewport({ scale: 1 });
        list.push({ width: viewport.width, height: viewport.height });
      }
      if (active) setSizes({ pdf, list });
    })().catch(() => { if (active) setError("This PDF could not be read."); });
    return () => { active = false; };
  }, [pdf]);

  // Track the viewer’s size so “Fit width” and “Fit page” follow window changes.
  const ready = Boolean(pdf && sizes?.pdf === pdf);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setFrame({ width: element.clientWidth - (element.clientWidth < 640 ? 16 : 32), height: element.clientHeight - 32 }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready]);

  const list = ready && sizes ? sizes.list : [];
  const widest = list.reduce<Size>((best, size) => size.width > best.width ? size : best, list[0] ?? { width: 612, height: 792 });
  const scale = zoomScale(zoom, frame, zoom === "page" ? (list[current] ?? widest) : widest);

  // Keep the reading position when the scale changes.
  const lastScale = useRef(scale);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || lastScale.current === scale) return;
    const ratio = element.scrollTop / Math.max(1, element.scrollHeight);
    lastScale.current = scale;
    requestAnimationFrame(() => { element.scrollTop = ratio * element.scrollHeight; });
  }, [scale]);

  const goTo = useCallback((index: number) => {
    const element = scroller.current, target = pageRefs.current[index];
    if (element && target && Math.abs(element.scrollTop - (target.offsetTop - 16)) > 1) {
      jumping.current = true;
      element.scrollTo({ top: target.offsetTop - 16 });
    }
    setCurrent(index);
  }, []);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    // A jump already set the page; the scroll it causes shouldn't override it.
    if (jumping.current) { jumping.current = false; return; }
    const line = element.scrollTop + element.clientHeight * 0.35;
    let index = 0;
    for (let page = 0; page < pageRefs.current.length; page++) { const node = pageRefs.current[page]; if (node && node.offsetTop <= line) index = page; else break; }
    // At the very end the last page may never reach the reading line, so count it as current.
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 2) index = pageRefs.current.length - 1;
    if (index !== current) setCurrent(index);
  };

  // Search every page's text once the query settles.
  useEffect(() => {
    if (!pdf || !ready) return;
    const needle = query.trim();
    if (!needle) return;
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        const found: Match[] = [];
        for (let index = 0; index < pdf.numPages; index++) {
          let items = texts.current.get(index);
          if (!items) {
            const page = await pdf.getPage(index + 1);
            const content = await page.getTextContent();
            items = content.items.flatMap((item) => "str" in item ? [item.str] : []);
            texts.current.set(index, items);
          }
          if (!active) return;
          items.forEach((text, item) => { for (const offset of findOffsets(text, needle)) found.push({ page: index, item, offset }); });
        }
        if (!active) return;
        setMatches({ query: needle, list: found });
        setActive(0);
        if (found[0]) goTo(found[0].page);
      })();
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [query, pdf, ready, goTo]);

  const results = matches && matches.query === query.trim() ? matches.list : null;
  const selected = results?.[active] ?? null;
  const step = (direction: 1 | -1) => {
    if (!results?.length) return;
    const next = (active + direction + results.length) % results.length;
    setActive(next);
    goTo(results[next].page);
  };

  const shoot = useCallback(async (index: number, rect: Rect, factor = Number(resolution)) => {
    if (!pdf) return;
    setCaptureError("");
    try {
      const page = await pdf.getPage(index + 1);
      const canvas = document.createElement("canvas");
      const width = Math.max(1, Math.round(rect.width * factor)), height = Math.max(1, Math.round(rect.height * factor));
      if (width * height > maxCanvasPixels * 2) throw new Error("That area is too large at this resolution. Choose a lower resolution.");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Capturing isn’t available in this browser.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      const viewport = page.getViewport({ scale: factor, offsetX: -rect.x * factor, offsetY: -rect.y * factor });
      await page.render({ canvas, viewport, background: "#ffffff" }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("The capture could not be saved.");
      setCapture((previous) => { if (previous) URL.revokeObjectURL(previous.url); return { page: index, rect, url: URL.createObjectURL(blob), blob, width, height }; });
    } catch (cause) {
      setCaptureError(cause instanceof Error ? cause.message : "The capture failed.");
    }
  }, [pdf, resolution]);
  useEffect(() => () => { if (capture) URL.revokeObjectURL(capture.url); }, [capture]);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title={presets[slug].title} formats={presets[slug].formats} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const failure = error || (pdf === null ? "This PDF could not be opened. It may be damaged or protected with a password." : "");
  const count = list.length;
  const percent = Math.round(scale * 100);
  const baseName = source.name.replace(/\.pdf$/i, "").trim() || "document";
  const copyImage = async () => {
    if (!capture) return;
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": capture.blob })]); setCaptureError(""); }
    catch { setCaptureError("Copying images isn’t allowed here. Use Download PNG instead."); }
  };
  const arrow = "grid size-9 sm:size-10 shrink-0 place-items-center rounded-lg text-ink hover:enabled:bg-surface-2 disabled:opacity-40 [&_svg]:size-5";

  const viewer = <Panel>
    <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{source.name}</span>{count > 0 && <span className="text-sm font-normal text-muted">{count} {count === 1 ? "page" : "pages"}</span>}</span>}>
      <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      {!capturing && <button type="button" className={button(slug === "pdf-presentation" ? "primary" : "secondary")} disabled={!count} onClick={() => setPresenting(slug === "pdf-presentation" ? current : current)}>
        <Presentation aria-hidden="true" />{slug === "pdf-presentation" ? "Start presentation" : "Present"}
      </button>}
    </PanelHeader>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-line px-1.5 py-1.5 sm:gap-x-3 sm:px-2">
      <div className="flex items-center gap-0.5 text-sm">
        <button type="button" className={arrow} aria-label="Previous page" disabled={current === 0} onClick={() => goTo(current - 1)}><ChevronLeft /></button>
        <label className="flex items-center gap-1.5"><span className="sr-only">Page</span>
          <input key={current} type="number" min={1} max={Math.max(1, count)} defaultValue={current + 1} className="w-12 text-center sm:w-14"
            onBlur={(event) => { const next = event.target.valueAsNumber - 1; if (Number.isInteger(next) && next >= 0 && next < count) goTo(next); else event.target.value = String(current + 1); }}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          <span className="text-muted">/ {count}</span>
        </label>
        <button type="button" className={arrow} aria-label="Next page" disabled={current + 1 >= count} onClick={() => goTo(current + 1)}><ChevronRight /></button>
      </div>
      <div className="flex items-center gap-0.5">
        <button type="button" className={arrow} aria-label="Zoom out" onClick={() => setZoom(stepZoom(scale, -1))}><Minus /></button>
        <label><span className="sr-only">Zoom</span>
          <select value={typeof zoom === "number" ? String(zoom) : zoom} onChange={(event) => setZoom(event.target.value === "width" || event.target.value === "page" ? event.target.value : Number(event.target.value))} className="w-[7.5rem] sm:w-36">
            <option value="width">Fit width</option>
            <option value="page">Fit page</option>
            {typeof zoom === "number" && ![0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].includes(zoom) && <option value={String(zoom)}>{percent}%</option>}
            {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((value) => <option key={value} value={String(value)}>{value * 100}%</option>)}
          </select>
        </label>
        <button type="button" className={arrow} aria-label="Zoom in" onClick={() => setZoom(stepZoom(scale, 1))}><Plus /></button>
        {typeof zoom !== "number" && <span className="text-sm text-muted tabular-nums max-sm:hidden">{percent}%</span>}
      </div>
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-1">
        <label className="relative min-w-0 flex-1"><span className="sr-only">Find in document</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input type="search" value={query} placeholder="Find" className="w-full pl-8" onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); step(event.shiftKey ? -1 : 1); } }} />
        </label>
        {query.trim() && <span role="status" className="shrink-0 text-sm text-muted tabular-nums">{results ? results.length ? active + 1 + " of " + results.length : "No matches" : "Searching…"}</span>}
        {Boolean(results?.length) && <>
          <button type="button" className={arrow} aria-label="Previous match" onClick={() => step(-1)}><ChevronLeft /></button>
          <button type="button" className={arrow} aria-label="Next match" onClick={() => step(1)}><ChevronRight /></button>
        </>}
      </div>
      {capturing && <button type="button" aria-pressed={selecting} className={button(selecting ? "primary" : "secondary")} onClick={() => setSelecting(!selecting)}><Crop aria-hidden="true" />Select area</button>}
    </div>
    <div ref={scroller} onScroll={onScroll} className="relative h-[min(78svh,60rem)] overflow-auto bg-stage p-2 sm:p-4" tabIndex={0} role="region" aria-label={"Pages of " + source.name}>
      {!ready ? <p role="status" className="grid h-full place-items-center text-sm text-muted">{failure || <span className="inline-flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening…</span>}</p>
        : <div className="mx-auto grid w-max justify-items-center gap-4">
          {list.map((size, index) => <PageBox key={index} pdf={pdf!} index={index} size={size} scale={scale} root={scroller}
            ref={(node) => { pageRefs.current[index] = node; }} query={results ? query.trim() : ""} selected={selected?.page === index ? selected : null}
            onSelect={capturing && selecting ? (rect) => { void shoot(index, rect); } : undefined} captured={capture?.page === index ? capture.rect : null} />)}
        </div>}
    </div>
  </Panel>;

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && ready && <Alert>{error}</Alert>}
    {capturing ? <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      {viewer}
      <Panel className="lg:sticky lg:top-4">
        <PanelHeader title="Capture">{capture && <button type="button" className={linkButton} onClick={() => setCapture(null)}><X aria-hidden="true" />Clear</button>}</PanelHeader>
        <div className="grid gap-3 p-4">
          <Segmented label="Resolution" value={resolution} options={[["1", "1×"], ["2", "2×"], ["3", "3×"], ["4", "4×"]]}
            onChange={(value) => { setResolution(value); if (capture) void shoot(capture.page, capture.rect, Number(value)); }} />
          {capture ? <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
            <img src={capture.url} alt={"Capture from page " + (capture.page + 1)} className="max-h-72 w-full rounded-lg border border-line bg-white object-contain" />
            <p className="text-sm text-muted">Page {capture.page + 1} · {capture.width} × {capture.height} px · {Math.round(capture.blob.size / 1024)} KB</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button("primary")} onClick={() => downloadBlob(capture.blob, baseName + "-page-" + (capture.page + 1) + ".png")}><Download aria-hidden="true" />Download PNG</button>
              <button type="button" className={button("secondary")} onClick={() => { void copyImage(); }}><Copy aria-hidden="true" />Copy</button>
            </div>
          </> : <p className="text-sm text-muted">{selecting ? "Drag a rectangle on any page." : "Turn on Select area, then drag a rectangle on a page."}</p>}
          <button type="button" className={linkButton} disabled={!list[current]} onClick={() => { const size = list[current]; if (size) void shoot(current, { x: 0, y: 0, width: size.width, height: size.height }); }}>
            <Maximize aria-hidden="true" />Capture all of page {current + 1}
          </button>
          {captureError && <Alert>{captureError}</Alert>}
          <p className={subtle}>2× is sharp on most screens. Higher resolutions suit printing or zooming in.</p>
        </div>
      </Panel>
    </div> : viewer}
    {presenting !== null && pdf && <Presenter pdf={pdf} start={presenting} onExit={(index) => { setPresenting(null); goTo(index); }} />}
  </div>;
}

function PageBox({ pdf, index, size, scale, root, ref, query, selected, onSelect, captured }: {
  pdf: PDFDocumentProxy; index: number; size: Size; scale: number; root: React.RefObject<HTMLDivElement | null>;
  ref: (node: HTMLDivElement | null) => void; query: string; selected: Match | null; onSelect?: (rect: Rect) => void; captured: Rect | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [layerText, setLayerText] = useState<{ divs: HTMLElement[]; strings: string[] } | null>(null);
  const [drag, setDrag] = useState<{ start: { x: number; y: number }; rect: Rect } | null>(null);
  const width = Math.floor(size.width * scale), height = Math.floor(size.height * scale);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: root.current, rootMargin: "150% 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    const surface = canvas.current, container = layer.current;
    if (!near || !surface || !container) return;
    let active = true;
    let task: RenderTask | undefined;
    let text: { cancel: () => void } | undefined;
    const timer = setTimeout(() => {
      void pdf.getPage(index + 1).then(async (page) => {
        if (!active) return;
        task = paint(page, surface, scale);
        await task.promise;
        if (!active) return;
        const { TextLayer } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const viewport = page.getViewport({ scale });
        container.replaceChildren();
        const textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
        text = textLayer;
        await textLayer.render();
        if (active) setLayerText({ divs: textLayer.textDivs, strings: textLayer.textContentItemsStr });
      }).catch(() => {});
    }, 60);
    return () => { active = false; clearTimeout(timer); task?.cancel(); text?.cancel(); };
  }, [near, pdf, index, scale]);

  // Free memory for pages far from view.
  useEffect(() => {
    if (near) return;
    const surface = canvas.current;
    if (surface) { surface.width = 0; surface.height = 0; }
    layer.current?.replaceChildren();
  }, [near]);

  // Highlight search matches in this page's text layer.
  useEffect(() => {
    if (!layerText) return;
    const { divs, strings } = layerText;
    divs.forEach((div, item) => {
      const text = strings[item] ?? "";
      const offsets = query ? findOffsets(text, query) : [];
      if (!offsets.length) { if (div.childElementCount) div.textContent = text; return; }
      const parts: (string | HTMLElement)[] = [];
      let last = 0;
      for (const offset of offsets) {
        parts.push(text.slice(last, offset));
        const mark = document.createElement("mark");
        mark.textContent = text.slice(offset, offset + query.length);
        if (selected && selected.item === item && selected.offset === offset) mark.className = "selected";
        parts.push(mark);
        last = offset + query.length;
      }
      parts.push(text.slice(last));
      div.replaceChildren(...parts);
    });
    // Scroll only the viewer, not the whole page, to center the selected match.
    const mark = layer.current?.querySelector("mark.selected"), frame = root.current;
    if (mark && frame) {
      const target = mark.getBoundingClientRect(), bounds = frame.getBoundingClientRect();
      frame.scrollBy({ top: target.top - bounds.top - bounds.height / 2, left: target.left < bounds.left || target.right > bounds.right ? target.left - bounds.left - bounds.width / 2 : 0 });
    }
  }, [layerText, query, selected, root]);

  const point = (event: React.PointerEvent) => { const bounds = event.currentTarget.getBoundingClientRect(); return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }; };
  const shown = drag?.rect ?? (captured ? { x: captured.x * scale, y: captured.y * scale, width: captured.width * scale, height: captured.height * scale } : null);

  return <div ref={(node) => { box.current = node; ref(node); }} className="relative bg-white shadow-md"
    style={{ width, height, "--scale-factor": scale, "--user-unit": 1, "--total-scale-factor": scale, "--scale-round-x": "1px", "--scale-round-y": "1px" } as React.CSSProperties}>
    <canvas ref={canvas} role="img" aria-label={"Page " + (index + 1)} className="absolute inset-0 size-full" />
    <div ref={layer} className="textLayer" />
    <span className="pointer-events-none absolute right-2 bottom-2 rounded bg-black/55 px-1.5 py-0.5 text-[0.7rem] font-semibold text-white">{index + 1}</span>
    {onSelect && <div className="absolute inset-0 z-10 cursor-crosshair touch-none" aria-hidden="true"
      onPointerDown={(event) => { try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is optional */ } const start = point(event); setDrag({ start, rect: { ...start, width: 0, height: 0 } }); }}
      onPointerMove={(event) => { if (drag) setDrag({ ...drag, rect: dragRect(drag.start, point(event), { width, height }) }); }}
      onPointerUp={() => {
        if (drag && drag.rect.width > 6 && drag.rect.height > 6) onSelect({ x: drag.rect.x / scale, y: drag.rect.y / scale, width: drag.rect.width / scale, height: drag.rect.height / scale });
        setDrag(null);
      }} onPointerCancel={() => setDrag(null)} />}
    {shown && shown.width > 0 && <div className={cx("pointer-events-none absolute z-10 border-2 border-dashed border-brand dark:border-accent", drag && "shadow-[0_0_0_9999px_rgb(0_0_0/0.3)]")}
      style={{ left: shown.x, top: shown.y, width: shown.width, height: shown.height }} />}
  </div>;
}

function Presenter({ pdf, start, onExit }: { pdf: PDFDocumentProxy; start: number; onExit: (index: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(start);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [controls, setControls] = useState(true);
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const swipe = useRef<number | null>(null);
  const count = pdf.numPages;
  const go = useCallback((next: number) => setIndex(Math.min(Math.max(next, 0), count - 1)), [count]);
  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onExit(index);
  }, [index, onExit]);

  useEffect(() => {
    const element = root.current;
    if (element?.requestFullscreen) void element.requestFullscreen().catch(() => {});
    element?.focus();
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    resize();
    window.addEventListener("resize", resize);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { window.removeEventListener("resize", resize); clearInterval(tick); };
  }, []);

  // Leaving full screen with Esc ends the presentation.
  useEffect(() => {
    const change = () => { if (!document.fullscreenElement) onExit(index); };
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, [index, onExit]);

  useEffect(() => {
    if (!controls) return;
    const timer = setTimeout(() => setControls(false), 2500);
    return () => clearTimeout(timer);
  }, [controls, index]);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !viewport.width) return;
    let active = true;
    let task: RenderTask | undefined;
    void pdf.getPage(index + 1).then(async (page) => {
      if (!active) return;
      const natural = page.getViewport({ scale: 1 });
      const scale = Math.min(viewport.width / natural.width, viewport.height / natural.height);
      surface.style.width = Math.floor(natural.width * scale) + "px";
      surface.style.height = Math.floor(natural.height * scale) + "px";
      task = paint(page, surface, scale);
      await task.promise;
    }).catch(() => {});
    return () => { active = false; task?.cancel(); };
  }, [pdf, index, viewport]);

  const elapsed = Math.floor((now - started) / 1000);
  const clock = Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
  const control = "grid size-11 place-items-center rounded-full text-white hover:bg-white/15 disabled:opacity-40 [&_svg]:size-6";

  return <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={"Presentation, slide " + (index + 1) + " of " + count}
    className={cx("fixed inset-0 z-50 grid place-items-center bg-black outline-none select-none", !controls && "cursor-none")}
    onMouseMove={() => setControls(true)}
    onKeyDown={(event) => {
      const key = event.key;
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"].includes(key)) go(index + 1);
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(key)) go(index - 1);
      else if (key === "Home") go(0);
      else if (key === "End") go(count - 1);
      else if (key === "Escape") exit();
      else return;
      event.preventDefault();
    }}
    onPointerDown={(event) => { swipe.current = event.clientX; }}
    onPointerUp={(event) => {
      if ((event.target instanceof Element && event.target.closest("button"))) return;
      const startX = swipe.current;
      swipe.current = null;
      if (startX === null) return;
      const distance = event.clientX - startX;
      if (Math.abs(distance) > 50) go(index + (distance < 0 ? 1 : -1));
      else go(index + (event.clientX > window.innerWidth / 3 ? 1 : -1));
      setControls(true);
    }}>
    <canvas ref={canvas} className="block bg-white" aria-hidden="true" />
    <div className={cx("absolute inset-x-0 bottom-4 mx-auto flex w-max items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-sm text-white transition-opacity", controls ? "opacity-100" : "pointer-events-none opacity-0")}>
      <button type="button" className={control} aria-label="Previous slide" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft /></button>
      <span className="min-w-20 text-center font-semibold tabular-nums" aria-live="polite">{index + 1} / {count}</span>
      <button type="button" className={control} aria-label="Next slide" disabled={index + 1 >= count} onClick={() => go(index + 1)}><ChevronRight /></button>
      <span className="px-2 text-white/70 tabular-nums"><span className="sr-only">Elapsed time </span>{clock}</span>
      <button type="button" className={control} aria-label="Exit presentation" onClick={exit}><X /></button>
    </div>
  </div>;
}
