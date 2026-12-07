"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ArrowLeftRight, FileUp, LoaderCircle, X } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { diffWords, pixelDiff } from "@/lib/pdf-compare";
import type { DiffPart } from "@/lib/pdf-compare";
import { Alert, button, cx, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { usePdfRenderer } from "./pdf-preview";

type Slot = { name: string; bytes: ArrayBuffer } | null;
type PageResult = { index: number; status: "same" | "changed" | "added" | "removed"; ratio: number; words: number; sizeChanged: boolean };
type Mode = "side" | "overlay" | "text";
const width = 900;

async function pageText(pdf: PDFDocumentProxy, index: number) {
  const content = await (await pdf.getPage(index + 1)).getTextContent();
  return content.items.flatMap((item) => "str" in item ? [item.str] : []).join(" ");
}

/** Renders a page into a canvas of exactly `size` pixels, so pages of different documents line up. */
async function renderAt(pdf: PDFDocumentProxy, index: number, size: { width: number; height: number }) {
  const page = await pdf.getPage(index + 1);
  const natural = page.getViewport({ scale: 1 });
  const canvas = document.createElement("canvas");
  canvas.width = size.width; canvas.height = size.height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff"; context.fillRect(0, 0, size.width, size.height);
  const scale = size.width / natural.width;
  await page.render({ canvas, viewport: page.getViewport({ scale }), background: "#ffffff" }).promise;
  return { canvas, natural };
}

async function comparePage(a: PDFDocumentProxy, b: PDFDocumentProxy, index: number) {
  const first = await a.getPage(index + 1);
  const natural = first.getViewport({ scale: 1 });
  const size = { width, height: Math.round((width / natural.width) * natural.height) };
  const [left, right] = await Promise.all([renderAt(a, index, size), renderAt(b, index, size)]);
  const read = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, size.width, size.height).data;
  const diff = pixelDiff(read(left.canvas), read(right.canvas), size.width, size.height);
  const sizeChanged = Math.abs(left.natural.width - right.natural.width) > 1 || Math.abs(left.natural.height - right.natural.height) > 1;
  return { left: left.canvas, right: right.canvas, diff, size, sizeChanged };
}

export function PdfCompareTool({ tool }: { tool: Extract<Tool, { kind: "pdf-compare" }> }) {
  const [original, setOriginal] = useState<Slot>(null);
  const [changed, setChanged] = useState<Slot>(null);
  const [error, setError] = useState("");
  const a = usePdfRenderer(original?.bytes);
  const b = usePdfRenderer(changed?.bytes);
  const [results, setResults] = useState<{ a: PDFDocumentProxy; b: PDFDocumentProxy; pages: PageResult[] } | null>(null);
  const [progress, setProgress] = useState("");
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<Mode>("side");
  const job = useRef(0);
  const read = async (file: File) => ({ name: file.name, bytes: await file.arrayBuffer() });
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, multiple: true, onFiles: (files) => {
    const pdfs = files.filter(isPdfFile);
    if (!pdfs.length) { setError("Choose files in PDF format."); return; }
    setError("");
    void Promise.all(pdfs.slice(0, 2).map(read)).then(([first, second]) => {
      if (second) { setOriginal(first); setChanged(second); }
      else if (!original) setOriginal(first);
      else setChanged(first);
      setPage(0);
    });
  } });

  useEffect(() => {
    if (!a || !b) return;
    const ticket = ++job.current;
    const cancelled = () => job.current !== ticket;
    void (async () => {
      const pages: PageResult[] = [];
      const total = Math.max(a.numPages, b.numPages);
      for (let index = 0; index < total; index++) {
        if (cancelled()) return;
        setProgress("Comparing page " + (index + 1) + " of " + total + "…");
        if (index >= a.numPages) { pages.push({ index, status: "added", ratio: 1, words: 0, sizeChanged: false }); continue; }
        if (index >= b.numPages) { pages.push({ index, status: "removed", ratio: 1, words: 0, sizeChanged: false }); continue; }
        const [visual, before, after] = await Promise.all([comparePage(a, b, index), pageText(a, index), pageText(b, index)]);
        visual.left.width = visual.right.width = 0;
        const words = diffWords(before, after).filter((part) => part.type !== "same").reduce((sum, part) => sum + part.text.split(" ").length, 0);
        const different = visual.diff.ratio > 0.0002 || words > 0 || visual.sizeChanged;
        pages.push({ index, status: different ? "changed" : "same", ratio: visual.diff.ratio, words, sizeChanged: visual.sizeChanged });
      }
      if (!cancelled()) {
        setResults({ a, b, pages });
        setProgress("");
        const first = pages.find((item) => item.status !== "same");
        setPage(first ? first.index : 0);
      }
    })().catch(() => { if (!cancelled()) setError("These PDFs could not be compared. One may be damaged or protected."); });
  }, [a, b]);
  useEffect(() => () => { job.current++; }, []);

  const slotView = (label: string, slot: Slot, clear: () => void) => slot
    ? <div className="flex min-w-0 items-center gap-2 rounded-xl border border-line px-3 py-2.5">
      <span className="min-w-0 flex-1"><span className="block text-xs font-semibold tracking-wide text-muted uppercase">{label}</span><strong className="block truncate">{slot.name}</strong></span>
      <button type="button" className={button("ghost")} aria-label={"Remove " + label.toLowerCase()} onClick={clear}><X aria-hidden="true" /></button>
    </div>
    : <button type="button" onClick={intake.pick} className="flex min-h-16 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong px-3 text-sm font-semibold text-muted hover:border-brand hover:text-ink">
      <FileUp className="size-4" aria-hidden="true" />Choose the {label.toLowerCase()} PDF
    </button>;

  if (!original && !changed) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDFs" title="Drop two PDFs to compare them" formats="Choose the original and the changed version, or drop both at once. Pages are compared visually and word by word." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const ready = results && results.a === a && results.b === b ? results.pages : null;
  const changes = ready?.filter((item) => item.status !== "same") ?? [];
  const current = ready?.[page];

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <Panel>
      <PanelHeader title="Documents">
        {original && changed && <button type="button" className={linkButton} onClick={() => { setOriginal(changed); setChanged(original); }}><ArrowLeftRight aria-hidden="true" />Swap</button>}
      </PanelHeader>
      <div className="grid gap-2 p-4 sm:grid-cols-2">
        {slotView("Original", original, () => { setOriginal(null); setResults(null); })}
        {slotView("Changed", changed, () => { setChanged(null); setResults(null); })}
      </div>
    </Panel>
    {error && <Alert>{error}</Alert>}
    {(a === null || b === null) && <Alert>One of the PDFs could not be opened. It may be damaged or protected with a password.</Alert>}
    {original && changed && a && b && (!ready ? <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{progress || "Opening…"}</p>
      : <Panel>
        <PanelHeader title={changes.length ? changes.length + " of " + ready.length + " pages differ" : "No differences found"} />
        <div className="grid gap-4 p-4">
          {!changes.length && <Alert tone="success">The two PDFs look the same and have the same text on every page.</Alert>}
          <div role="group" className="flex flex-wrap gap-1.5" aria-label="Pages">
            {ready.map((item) => <button key={item.index} type="button" aria-current={item.index === page ? "page" : undefined} onClick={() => setPage(item.index)}
              className={cx("min-h-9 min-w-11 rounded-full px-3 text-sm font-semibold", item.index === page ? "bg-brand text-brand-ink"
                : item.status === "same" ? "bg-surface-2 text-muted hover:text-ink" : "bg-danger-soft text-danger hover:brightness-95")}
              title={item.status === "same" ? "No changes" : item.status === "changed" ? Math.max(0.1, Math.round(item.ratio * 1000) / 10) + "% of the page changed, " + item.words + " words" : "Page " + item.status}>
              {item.index + 1}{item.status !== "same" && <span aria-hidden="true">{item.status === "added" ? " +" : item.status === "removed" ? " −" : " •"}</span>}
              <span className="sr-only">{item.status === "same" ? ", no changes" : ", " + item.status}</span>
            </button>)}
          </div>
          {current && <>
            <p className="text-sm" role="status">
              <strong>Page {current.index + 1}:</strong> {current.status === "same" ? "no changes." : current.status === "added" ? "only in the changed PDF." : current.status === "removed" ? "only in the original PDF."
                : [current.ratio > 0.0002 ? Math.max(0.1, Math.round(current.ratio * 1000) / 10) + "% of the page looks different" : "", current.words ? current.words + (current.words === 1 ? " word" : " words") + " added or removed" : "", current.sizeChanged ? "the page size changed" : ""].filter(Boolean).join(", ") + "."}
            </p>
            {current.status !== "added" && current.status !== "removed" && <Segmented label="View" value={mode} options={[["side", "Side by side"], ["overlay", "Highlight changes"], ["text", "Text changes"]]} onChange={setMode} />}
            <PageView a={a} b={b} index={current.index} status={current.status} mode={current.status === "added" || current.status === "removed" ? "side" : mode} />
          </>}
          <p className={subtle}>Red marks areas that look different. Text changes compare the words on each page, so they also catch edits that are hard to see.</p>
        </div>
      </Panel>)}
  </div>;
}

function PageView({ a, b, index, status, mode }: { a: PDFDocumentProxy; b: PDFDocumentProxy; index: number; status: PageResult["status"]; mode: Mode }) {
  const [view, setView] = useState<{ key: string; left?: string; right?: string; overlay?: string; text?: DiffPart[] } | null>(null);
  const key = index + "-" + mode + "-" + status;
  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    const url = async (canvas: HTMLCanvasElement) => { const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")); const made = blob ? URL.createObjectURL(blob) : ""; if (made) urls.push(made); return made; };
    void (async () => {
      if (mode === "text") {
        const [before, after] = await Promise.all([pageText(a, index), pageText(b, index)]);
        if (active) setView({ key, text: diffWords(before, after) });
        return;
      }
      if (status === "added" || status === "removed") {
        const pdf = status === "added" ? b : a;
        const natural = (await pdf.getPage(index + 1)).getViewport({ scale: 1 });
        const { canvas } = await renderAt(pdf, index, { width, height: Math.round((width / natural.width) * natural.height) });
        const made = await url(canvas);
        if (active) setView({ key, [status === "added" ? "right" : "left"]: made });
        return;
      }
      const result = await comparePage(a, b, index);
      // Tint the changed areas on top of each page.
      const tint = (canvas: HTMLCanvasElement) => {
        const overlay = document.createElement("canvas");
        overlay.width = result.size.width; overlay.height = result.size.height;
        overlay.getContext("2d")!.putImageData(new ImageData(result.diff.overlay, result.size.width, result.size.height), 0, 0);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "rgb(239 68 68 / 0.16)";
        context.strokeStyle = "rgb(220 38 38 / 0.85)";
        context.lineWidth = 1.5;
        for (const box of result.diff.boxes) { context.fillRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4); context.strokeRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4); }
        context.drawImage(overlay, 0, 0);
        return canvas;
      };
      if (mode === "overlay") { const made = await url(tint(result.right)); if (active) setView({ key, overlay: made }); return; }
      const [left, right] = await Promise.all([url(tint(result.left)), url(tint(result.right))]);
      if (active) setView({ key, left, right });
    })().catch(() => {});
    return () => { active = false; urls.forEach((made) => URL.revokeObjectURL(made)); };
  }, [a, b, index, mode, status, key]);

  if (!view || view.key !== key) return <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Preparing page {index + 1}…</p>;
  if (view.text) return <div className="max-h-[60svh] overflow-auto rounded-xl border border-line p-4 text-[0.95rem] leading-relaxed" tabIndex={0} role="region" aria-label="Text changes">
    {view.text.length === 0 || (view.text.length === 1 && view.text[0].type === "same" && !view.text[0].text) ? <p className="text-muted">This page has no text.</p>
      : view.text.map((part, position) => part.type === "same" ? <span key={position}>{part.text}</span>
        : part.type === "added" ? <ins key={position} className="rounded bg-success-soft px-0.5 text-ink no-underline decoration-success"><span className="sr-only">Added: </span>{part.text}</ins>
        : <del key={position} className="rounded bg-danger-soft px-0.5 text-danger"><span className="sr-only">Removed: </span>{part.text}</del>).reduce<React.ReactNode[]>((all, node, position) => position ? [...all, " ", node] : [node], [])}
  </div>;
  const image = (src: string | undefined, label: string) => <figure className="grid min-w-0 gap-1.5">
    <figcaption className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</figcaption>
    {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
    {src ? <img src={src} alt={label + ", page " + (index + 1)} className="mx-auto max-h-[75svh] w-auto max-w-full rounded-lg border border-line bg-white" /> : <div className="grid aspect-[3/4] place-items-center rounded-lg border-2 border-dashed border-line text-sm text-muted">No page {index + 1}</div>}
  </figure>;
  if (view.overlay) return <div className="mx-auto w-full max-w-3xl">{image(view.overlay, "Changed, with differences in red")}</div>;
  return <div className="grid grid-cols-2 gap-3">{image(view.left, "Original")}{image(view.right, "Changed")}</div>;
}
