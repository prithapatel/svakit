import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { normalizeRotation } from "@/lib/pdf-pages";
import { Stage } from "../ui";

const assets = "/pdf-renderer/";

export function usePdfRenderer(bytes?: ArrayBuffer) {
  const [loaded, setLoaded] = useState<{ bytes: ArrayBuffer; document: PDFDocumentProxy | null }>();
  useEffect(() => {
    if (!bytes) return;
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    void import("pdfjs-dist/legacy/build/pdf.mjs").then(async ({ GlobalWorkerOptions, getDocument }) => {
      if (!active) return;
      GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
      task = getDocument({
        data: new Uint8Array(bytes.slice(0)),
        cMapUrl: assets + "cmaps/",
        iccUrl: assets + "iccs/",
        standardFontDataUrl: assets + "standard_fonts/",
        wasmUrl: assets + "wasm/",
      });
      const pdf = await task.promise;
      if (active) setLoaded({ bytes, document: pdf });
    }).catch(() => { if (active) setLoaded({ bytes, document: null }); });
    return () => {
      active = false;
      if (task) void task.destroy().catch(() => {});
    };
  }, [bytes]);
  return loaded && loaded.bytes === bytes ? loaded.document : undefined;
}

export function PdfPreview({ bytes, name, page }: { bytes: ArrayBuffer; name: string; page: number }) {
  const document = usePdfRenderer(bytes);
  return <PdfCanvasPreview document={document} name={name} page={page} />;
}

export function PdfCanvasPreview({ document, name, page, rotation = 0, exportScale, labelPage = page }: {
  document: PDFDocumentProxy | null | undefined;
  name: string;
  page: number;
  /** Page number to announce when the rendered document is a one-page preview of a larger file. */
  labelPage?: number;
  rotation?: number;
  exportScale?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState<{
    document: PDFDocumentProxy; page: number; rotation: number; exportScale?: number; ready: boolean; dimensions?: string;
  }>();
  const current = rendered && rendered.document === document && rendered.page === page
    && rendered.rotation === rotation && rendered.exportScale === exportScale ? rendered : undefined;
  const failure = document === null || current?.ready === false;
  useEffect(() => {
    const surface = canvas.current;
    if (!document || !surface) return;
    let active = true;
    let task: RenderTask | undefined;
    void document.getPage(page + 1).then(async (pdfPage) => {
      if (!active) return;
      const angle = normalizeRotation(pdfPage.rotate + rotation);
      const bounds = pdfPage.getViewport({ scale: 1, rotation: angle });
      const viewport = pdfPage.getViewport({ scale: Math.min(2, 1000 / Math.max(bounds.width, bounds.height)), rotation: angle });
      surface.width = Math.max(1, Math.round(viewport.width));
      surface.height = Math.max(1, Math.round(viewport.height));
      task = pdfPage.render({ canvas: surface, viewport });
      await task.promise;
      if (active) {
        let dimensions: string | undefined;
        if (exportScale) {
          const output = pdfPage.getViewport({ scale: exportScale, rotation: angle });
          dimensions = Math.ceil(output.width) + " × " + Math.ceil(output.height) + " px";
        }
        setRendered({ document, page, rotation, exportScale, ready: true, dimensions });
      }
    }).catch(() => { if (active) setRendered({ document, page, rotation, exportScale, ready: false }); });
    return () => { active = false; task?.cancel(); };
  }, [document, exportScale, page, rotation]);

  return <Stage minHeight="min-h-72">
    <canvas ref={canvas} role="img" aria-label={"Preview of " + name + ", page " + (labelPage + 1)} hidden={!current?.ready}
      className="block h-auto max-h-[min(31rem,60svh)] w-auto max-w-full bg-white shadow-md max-lg:max-h-80" />
    {!current?.ready && <p role="status" className="inline-flex items-center gap-2">{failure ? "This page could not be previewed." : <><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Loading page preview…</>}</p>}
    {current?.dimensions && <p className="pdf-dimensions text-xs text-muted">Export size {current.dimensions}</p>}
  </Stage>;
}

export function PdfPager({ index, count, onChange }: { index: number; count: number; onChange: (index: number) => void }) {
  const arrow = "grid size-11 place-items-center rounded-lg border border-line-strong bg-surface hover:enabled:bg-surface-2 disabled:opacity-40";
  return <div className="pdf-pager flex items-center justify-center gap-1.5 text-sm">
    <button type="button" className={arrow} aria-label="Previous page" disabled={index === 0} onClick={() => onChange(index - 1)}><ChevronLeft className="size-5" /></button>
    <label><span className="sr-only">Preview position</span>
      <input key={index + "-" + count} type="number" min={1} max={count} defaultValue={index + 1} className="w-16 text-center"
        onBlur={(event) => {
          const next = event.target.valueAsNumber - 1;
          if (Number.isInteger(next) && next >= 0 && next < count) onChange(next);
          else event.target.value = String(index + 1);
        }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    </label><span className="text-muted">of {count}</span>
    <button type="button" className={arrow} aria-label="Next page" disabled={index + 1 >= count} onClick={() => onChange(index + 1)}><ChevronRight className="size-5" /></button>
  </div>;
}
