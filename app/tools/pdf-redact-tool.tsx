"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport, RenderTask } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, CircleCheck, EyeOff, FileUp, LoaderCircle, Search, SquareDashedMousePointer, Trash2, Undo2, X } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { assembleRedacted, matchBoxes, normalizeRect } from "@/lib/pdf-redact";
import type { PdfRect, RasterPage } from "@/lib/pdf-redact";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { usePdfRenderer } from "./pdf-preview";
import { downloadBlob } from "./workspace-panels";

type Boxes = Record<number, PdfRect[]>;
type Done = { name: string; pages: number; verified: boolean };

/** Maps a PDF-space rectangle to viewport pixels (pdf.js 6 dropped convertToViewportRectangle). */
function toViewport(viewport: PageViewport, box: PdfRect) {
  const [x1, y1] = viewport.convertToViewportPoint(box.x1, box.y1), [x2, y2] = viewport.convertToViewportPoint(box.x2, box.y2);
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

const countBoxes = (boxes: Boxes) => Object.values(boxes).reduce((sum, list) => sum + list.length, 0);
const fills = { black: "#000000", white: "#ffffff" } as const;

export function PdfRedactTool({ tool }: { tool: Extract<Tool, { kind: "pdf-redact" }> }) {
  const [source, setSource] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [error, setError] = useState("");
  const pdf = usePdfRenderer(source?.bytes);
  const [page, setPage] = useState(0);
  const [boxes, setBoxes] = useState<Boxes>({});
  const [history, setHistory] = useState<Boxes[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [wholeWord, setWholeWord] = useState(true);
  const [found, setFound] = useState<string>("");
  const [dpi, setDpi] = useState<"150" | "200" | "300">("200");
  const [fill, setFill] = useState<keyof typeof fills>("black");
  const [everything, setEverything] = useState(false);
  const [busy, setBusy] = useState("");
  // On touch screens, dragging scrolls the page until drawing is switched on.
  const [drawing, setDrawing] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches);
  const [done, setDone] = useState<Done | null>(null);

  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: Boolean(busy), onFiles: ([file]) => {
    if (!isPdfFile(file)) { setError("Choose a file in PDF format."); return; }
    setError("");
    void file.arrayBuffer().then((bytes) => { replace({}); setHistory([]); setPage(0); setDone(null); setFound(""); setSource({ name: file.name, bytes }); });
  } });

  // The latest boxes, so async edits (like Find) build on the current state and undo records it once.
  const latest = useRef<Boxes>({});
  const replace = useCallback((next: Boxes) => { latest.current = next; setBoxes(next); }, []);
  const change = useCallback((next: (current: Boxes) => Boxes) => {
    const current = latest.current;
    setHistory((past) => [...past.slice(-49), current]);
    replace(next(current));
    setDone(null);
  }, [replace]);
  const remove = useCallback((index: number) => { change((current) => ({ ...current, [page]: (current[page] ?? []).filter((_, position) => position !== index) })); setSelected(null); }, [change, page]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (selected === null || (event.target instanceof Element && event.target.closest("input, textarea, select"))) return;
      if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(selected); }
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [remove, selected]);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title="Drop a PDF to redact it" formats="Black out text and areas for good. Redacted pages are rebuilt as images, so nothing hidden survives." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const count = pdf?.numPages ?? 0;
  const total = countBoxes(boxes);
  const pagesWithBoxes = Object.entries(boxes).filter(([, list]) => list.length).map(([index]) => Number(index));
  const base = source.name.replace(/\.pdf$/i, "").trim() || "document";

  const findAll = async () => {
    if (!pdf || !query.trim()) return;
    setBusy("Searching…");
    try {
      const additions: Boxes = {};
      let matches = 0;
      for (let index = 0; index < pdf.numPages; index++) {
        const content = await (await pdf.getPage(index + 1)).getTextContent();
        const items = content.items.flatMap((item) => "str" in item ? [{ str: item.str, transform: item.transform as number[], width: item.width, height: item.height }] : []);
        const list = matchBoxes(items, query, { wholeWord });
        if (list.length) { additions[index] = list; matches += list.length; }
      }
      if (matches) {
        change((current) => {
          const next = { ...current };
          for (const [index, list] of Object.entries(additions)) {
            const existing = next[Number(index)] ?? [];
            const fresh = list.filter((box) => !existing.some((other) => Math.abs(other.x1 - box.x1) < 0.5 && Math.abs(other.y1 - box.y1) < 0.5 && Math.abs(other.x2 - box.x2) < 0.5));
            next[Number(index)] = [...existing, ...fresh];
          }
          return next;
        });
        const first = Number(Object.keys(additions)[0]);
        setPage(first);
      }
      setFound(matches ? "Marked " + matches + " " + (matches === 1 ? "match" : "matches") + " on " + Object.keys(additions).length + " " + (Object.keys(additions).length === 1 ? "page" : "pages") + "." : "No matches for “" + query.trim() + "”. Scanned pages have no text to search; draw boxes instead.");
    } finally { setBusy(""); }
  };

  const exportPdf = async () => {
    if (!pdf) return;
    setDone(null); setError("");
    try {
      const targets = everything ? Array.from({ length: pdf.numPages }, (_, index) => index) : pagesWithBoxes;
      const scale = Number(dpi) / 72;
      const rasterized = new Map<number, RasterPage>();
      for (const [position, index] of targets.entries()) {
        setBusy("Redacting page " + (position + 1) + " of " + targets.length + "…");
        const pdfPage = await pdf.getPage(index + 1);
        const viewport = pdfPage.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
        await pdfPage.render({ canvas, viewport, annotationMode: 1 }).promise;
        context.fillStyle = fills[fill];
        for (const box of boxes[index] ?? []) {
          const area = toViewport(viewport, box);
          context.fillRect(Math.floor(area.left), Math.floor(area.top), Math.ceil(area.width) + 1, Math.ceil(area.height) + 1);
        }
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("A page could not be rendered.");
        rasterized.set(index, { png: new Uint8Array(await blob.arrayBuffer()), width: viewport.width / scale, height: viewport.height / scale });
        canvas.width = 0; canvas.height = 0;
      }
      setBusy("Building the PDF…");
      const output = await assembleRedacted(new Uint8Array(source.bytes), rasterized);
      setBusy("Checking the result…");
      // Confirm the redacted pages have no text left, using an independent reader.
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const loading = getDocument({ data: output.slice() });
      const check = await loading.promise;
      let verified = check.numPages === pdf.numPages;
      for (const index of targets) {
        const content = await (await check.getPage(index + 1)).getTextContent();
        if (content.items.some((item) => "str" in item && item.str.trim())) verified = false;
      }
      void loading.destroy();
      const name = base + "-redacted.pdf";
      downloadBlob(new Blob([new Uint8Array(output)], { type: "application/pdf" }), name);
      setDone({ name, pages: targets.length, verified });
    } catch (cause) {
      setError(cause instanceof Error && /encrypt/i.test(cause.message) ? "This PDF is protected. Unlock it first, then redact it." : cause instanceof Error ? cause.message : "The PDF could not be redacted.");
    } finally { setBusy(""); }
  };

  const pageBoxes = boxes[page] ?? [];
  const arrow = "grid size-10 place-items-center rounded-lg hover:enabled:bg-surface-2 disabled:opacity-40 [&_svg]:size-5";
  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{source.name}</span>}>
        <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-2 py-1.5">
        <div className="flex items-center gap-1 text-sm">
          <button type="button" className={arrow} aria-label="Previous page" disabled={page === 0} onClick={() => { setPage(page - 1); setSelected(null); }}><ChevronLeft /></button>
          <span className="min-w-24 text-center tabular-nums">Page {page + 1} of {count || "…"}</span>
          <button type="button" className={arrow} aria-label="Next page" disabled={page + 1 >= count} onClick={() => { setPage(page + 1); setSelected(null); }}><ChevronRight /></button>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" className={button("ghost")} disabled={!history.length} onClick={() => { replace(history[history.length - 1]); setHistory(history.slice(0, -1)); setSelected(null); }}><Undo2 aria-hidden="true" />Undo</button>
          {selected !== null && <button type="button" className={button("ghostDanger")} onClick={() => remove(selected)}><Trash2 aria-hidden="true" />Remove box</button>}
          <button type="button" aria-pressed={drawing} className={button(drawing ? "primary" : "secondary")} onClick={() => setDrawing(!drawing)}><SquareDashedMousePointer aria-hidden="true" />Draw boxes</button>
        </div>
      </div>
      {pdf === null ? <div className="p-4"><Alert>This PDF could not be opened. It may be damaged or protected with a password.</Alert></div>
        : !pdf ? <p role="status" className="inline-flex items-center gap-2 p-4 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening…</p>
        : <RedactPage pdf={pdf} index={page} drawing={drawing} boxes={pageBoxes} fill={fills[fill]} selected={selected} onSelect={setSelected}
          onAdd={(box) => change((current) => ({ ...current, [page]: [...(current[page] ?? []), box] }))} />}
      <p className={cx(subtle, "border-t border-line px-4 py-3")}>{drawing ? "Drag on the page to cover anything." : "Turn on Draw boxes, then drag on the page to cover anything."} Select a box to remove it (or press Delete).</p>
    </Panel>

    <div className="grid gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title="Find and redact" />
        <form className="grid gap-3 p-4" onSubmit={(event) => { event.preventDefault(); void findAll(); }}>
          <div className="flex gap-2">
            <label className="min-w-0 flex-1"><span className="sr-only">Text to redact</span>
              <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setFound(""); }} placeholder="Name, number, email…" className="w-full" />
            </label>
            <button type="submit" className={button("secondary")} disabled={!query.trim() || !pdf || Boolean(busy)}><Search aria-hidden="true" />Mark</button>
          </div>
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={wholeWord} onChange={(event) => setWholeWord(event.target.checked)} />Whole words only</label>
          {found && <p role="status" className="text-sm">{found}</p>}
        </form>
      </Panel>
      <Panel>
        <PanelHeader title={total ? total + (total === 1 ? " redaction" : " redactions") : "Redactions"}>
          {total > 0 && <button type="button" className={linkButton} onClick={() => { change(() => ({})); setSelected(null); }}><X aria-hidden="true" />Clear all</button>}
        </PanelHeader>
        <div className="grid gap-3 p-4">
          {pagesWithBoxes.length ? <div role="group" className="flex flex-wrap gap-1.5" aria-label="Pages with redactions">
            {pagesWithBoxes.map((index) => <button key={index} type="button" aria-current={index === page ? "page" : undefined} onClick={() => { setPage(index); setSelected(null); }}
              className={cx("min-h-9 rounded-full px-3 text-sm font-semibold", index === page ? "bg-brand text-brand-ink" : "bg-surface-2 hover:bg-line")}>
              Page {index + 1} · {boxes[index].length}
            </button>)}
          </div> : <p className="text-sm text-muted">Nothing marked yet.</p>}
          <Segmented label="Box color" value={fill} options={[["black", "Black"], ["white", "White"]]} onChange={setFill} />
          <Field label="Resolution of redacted pages" hint="Higher keeps small text sharper but makes the file larger.">
            <select value={dpi} onChange={(event) => setDpi(event.target.value as typeof dpi)}><option value="150">150 DPI</option><option value="200">200 DPI</option><option value="300">300 DPI (print)</option></select>
          </Field>
          <label className="inline-flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={everything} onChange={(event) => setEverything(event.target.checked)} />
            <span>Rebuild every page as an image<span className="block text-muted">Removes all text, links, and hidden layers, even on pages without boxes.</span></span></label>
          <button type="button" className={button("primary")} disabled={!pdf || Boolean(busy) || (!total && !everything)} onClick={() => { void exportPdf(); }}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <EyeOff aria-hidden="true" />}{busy || "Redact and download"}
          </button>
          {error && <Alert>{error}</Alert>}
          {done && <Alert tone={done.verified ? "success" : "danger"}><span className="inline-flex items-start gap-1.5">{done.verified && <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />}<span>
            {done.verified ? "Saved " + done.name + " and checked it: the " + done.pages + " redacted " + (done.pages === 1 ? "page has" : "pages have") + " no text left, and metadata and attachments are gone."
              : "Saved " + done.name + ", but the check found text on a redacted page. Don’t share it; try again."}
          </span></span></Alert>}
          <p className={subtle}>Redacted pages become images, so their text can’t be selected or searched. Pages without boxes are kept as they are.</p>
        </div>
      </Panel>
    </div>
  </div>;
}

function RedactPage({ pdf, index, drawing, boxes, fill, selected, onSelect, onAdd }: {
  pdf: PDFDocumentProxy; index: number; drawing: boolean; boxes: PdfRect[]; fill: string; selected: number | null; onSelect: (index: number | null) => void; onAdd: (box: PdfRect) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<{ index: number; viewport: PageViewport } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !width) return;
    let active = true;
    let task: RenderTask | undefined;
    void pdf.getPage(index + 1).then(async (page) => {
      if (!active) return;
      const natural = page.getViewport({ scale: 1 });
      const scale = Math.min(2, (width - 24) / natural.width);
      const viewport = page.getViewport({ scale });
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      surface.width = Math.floor(viewport.width * ratio); surface.height = Math.floor(viewport.height * ratio);
      surface.style.width = Math.floor(viewport.width) + "px"; surface.style.height = Math.floor(viewport.height) + "px";
      task = page.render({ canvas: surface, viewport: page.getViewport({ scale: scale * ratio }) });
      await task.promise;
      if (active) setView({ index, viewport });
    }).catch(() => {});
    return () => { active = false; task?.cancel(); };
  }, [pdf, index, width]);

  const viewport = view?.index === index ? view.viewport : null;
  const local = (event: React.PointerEvent) => { const bounds = event.currentTarget.getBoundingClientRect(); return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }; };
  const shown = viewport ? boxes.map((box) => toViewport(viewport, box)) : [];

  return <div ref={frame} className="grid place-items-center bg-stage p-3">
    <div className="relative bg-white shadow-md">
      <canvas ref={canvas} role="img" aria-label={"Page " + (index + 1)} className="block" />
      {!viewport && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-muted"><LoaderCircle className="size-5 animate-spin" aria-label="Loading page" /></p>}
      {viewport && <div className={cx("absolute inset-0", drawing && "cursor-crosshair touch-none")}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).dataset.box) return;
          if (!drawing) { onSelect(null); return; }
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* optional */ }
          const point = local(event); setDrag({ x: point.x, y: point.y, x2: point.x, y2: point.y }); onSelect(null);
        }}
        onPointerMove={(event) => { if (drag) { const point = local(event); setDrag({ ...drag, x2: point.x, y2: point.y }); } }}
        onPointerUp={() => {
          if (drag && Math.abs(drag.x2 - drag.x) > 4 && Math.abs(drag.y2 - drag.y) > 4) {
            const [ax, ay] = viewport.convertToPdfPoint(drag.x, drag.y), [bx, by] = viewport.convertToPdfPoint(drag.x2, drag.y2);
            onAdd(normalizeRect({ x1: ax, y1: ay, x2: bx, y2: by }));
          }
          setDrag(null);
        }} onPointerCancel={() => setDrag(null)}>
        {shown.map((box, position) => <button key={position} type="button" data-box="true" aria-label={"Redaction " + (position + 1)} aria-pressed={selected === position}
          onClick={(event) => { event.stopPropagation(); onSelect(position); }}
          className={cx("absolute opacity-85 outline-offset-2", selected === position && "outline-3 outline-brand dark:outline-accent", fill === "#ffffff" && "ring-1 ring-slate-400")}
          style={{ left: box.left, top: box.top, width: box.width, height: box.height, background: fill }} />)}
        {drag && <div className="pointer-events-none absolute border-2 border-dashed border-danger bg-black/40"
          style={{ left: Math.min(drag.x, drag.x2), top: Math.min(drag.y, drag.y2), width: Math.abs(drag.x2 - drag.x), height: Math.abs(drag.y2 - drag.y) }} />}
      </div>}
    </div>
  </div>;
}
