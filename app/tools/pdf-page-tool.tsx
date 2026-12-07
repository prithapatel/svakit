import { useCallback, useEffect, useRef, useState } from "react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { imageTypes } from "@/lib/image-edits";
import type { ImageType } from "@/lib/image-edits";
import { rasterizePdfPage } from "@/lib/pdf-images";
import { normalizeRotation, openPdf, pageIndices, parsePageRanges, rotatePdf } from "@/lib/pdf-pages";
import { Download, FileUp, LoaderCircle, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import { Alert, button, cx, Field, ImageFormatOptions, linkButton, Panel, PanelHeader, RangeField } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PdfCanvasPreview, PdfPager, usePdfRenderer } from "./pdf-preview";
import { downloadBlob, WorkspacePanels } from "./workspace-panels";

type PdfPageSlug = Extract<Tool, { kind: "pdf-page" }>["slug"];
type Source = { name: string; bytes: ArrayBuffer; count: number };

export function PdfPageTool({ tool }: { tool: Extract<Tool, { kind: "pdf-page" }> }) {
  const slug: PdfPageSlug = tool.slug;
  const rotating = slug === "pdf-rotate";
  const job = useRef(0);
  const active = useRef(false);
  const [source, setSource] = useState<Source | null>(null);
  const [page, setPage] = useState(0);
  const [range, setRange] = useState("");
  const [applyTo, setApplyTo] = useState<"page" | "range" | "all">("page");
  const [rotations, setRotations] = useState<Map<number, number>>(new Map());
  const [undo, setUndo] = useState<Map<number, number> | null>(null);
  const [type, setType] = useState<ImageType>(slug === "pdf-to-jpg" ? "image/jpeg" : slug === "pdf-to-webp" ? "image/webp" : "image/png");
  const [dpi, setDpi] = useState(150);
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState<"opening" | "exporting" | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const document = usePdfRenderer(source?.bytes);
  const needsRange = rotating ? applyTo === "range" : Boolean(range.trim());
  const plan = source && needsRange ? parsePageRanges(range, source.count) : null;
  const pages = !source ? [] : needsRange ? [...new Set(plan?.groups?.flat() ?? [])]
    : rotating && applyTo === "page" ? [page] : pageIndices(source.count);
  const rangeError = plan?.error;
  const zip = !rotating && pages.length > 1;
  const tooMany = !rotating && pages.length > 65535;
  const canSave = !busy && Boolean(source) && (rotating ? rotations.size > 0 : Boolean(document) && pages.length > 0 && !tooMany);
  const extension = imageTypes[type];
  const formatLabel = extension === "jpg" ? "JPG" : extension === "png" ? "PNG" : "WebP";
  const downloadLabel = rotating ? "Download rotated PDF" : zip ? "Download ZIP" : "Download " + formatLabel;

  useEffect(() => () => { job.current++; active.current = false; }, []);
  const choose = useCallback(async (file?: File) => {
    if (!file || active.current) return;
    active.current = true;
    const ticket = ++job.current;
    setBusy("opening");
    setStatus("Opening PDF…");
    setError("");
    try {
      if (!isPdfFile(file)) throw new Error("Choose a file in PDF format.");
      const bytes = await file.arrayBuffer();
      const pdf = await openPdf(bytes);
      if (job.current !== ticket) return;
      setSource({ name: file.name, bytes, count: pdf.getPageCount() });
      setPage(0);
      setRange("");
      setRotations(new Map());
      setUndo(null);
      setStatus("Opened " + file.name + ".");
    } catch (cause) {
      if (job.current === ticket) {
        setError(cause instanceof Error ? cause.message : "The file could not be opened.");
        setStatus("");
      }
    } finally {
      if (job.current === ticket) { active.current = false; setBusy(null); }
    }
  }, []);

  const intake = useFileIntake({ slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: Boolean(busy), onFiles: ([file]) => { void choose(file); } });

  const applyRotation = (angle: number) => {
    if (busy || !pages.length) return;
    const updated = new Map(rotations);
    for (const index of pages) {
      const next = normalizeRotation((updated.get(index) ?? 0) + angle);
      if (next) updated.set(index, next);
      else updated.delete(index);
    }
    setUndo(rotations);
    setRotations(updated);
    setError("");
    setStatus(pages.length === 1 ? "Rotated page " + (pages[0] + 1) + "." : "Rotated " + pages.length + " pages.");
    if (!pages.includes(page)) setPage(pages[0]);
  };

  const save = async () => {
    if (!source || !canSave || active.current) return;
    active.current = true;
    const ticket = ++job.current;
    setBusy("exporting");
    setStatus("Preparing download…");
    setError("");
    const base = source.name.replace(/\.pdf$/i, "").trim() || "document";
    const filename = (index: number) => base.replace(/[\\/:*?"<>|]/g, "_") + "-page-"
      + String(index + 1).padStart(String(source.count).length, "0") + "." + extension;
    try {
      let blob: Blob;
      let name: string;
      if (rotating) {
        blob = new Blob([new Uint8Array(await rotatePdf(source.bytes, rotations))], { type: "application/pdf" });
        name = base + "-rotated.pdf";
      } else {
        if (!document) return;
        if (zip) {
          const { zipSync } = await import("fflate");
          const entries = Object.create(null) as Record<string, Uint8Array>;
          for (const [index, selected] of pages.entries()) {
            if (job.current !== ticket) return;
            setStatus("Rendering image " + (index + 1) + " of " + pages.length + "…");
            const image = await rasterizePdfPage(document, selected, dpi, type, quality);
            entries[filename(selected)] = new Uint8Array(await image.arrayBuffer());
          }
          blob = new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });
          name = base + "-images.zip";
        } else {
          name = filename(pages[0]);
          blob = await rasterizePdfPage(document, pages[0], dpi, type, quality);
        }
      }
      if (job.current !== ticket) return;
      downloadBlob(blob, name);
      setStatus("Download started.");
    } catch (cause) {
      if (job.current === ticket) {
        setError(cause instanceof Error ? cause.message : "The download could not be prepared.");
        setStatus("");
      }
    } finally {
      if (job.current === ticket) { active.current = false; setBusy(null); }
    }
  };

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF"
      title={rotating ? "Drop a PDF to rotate its pages" : slug === "pdf-to-webp" ? "Drop a PDF to convert to WebP" : "Drop a PDF to convert to images"}
      formats={rotating ? "Turn one page, a range, or every page, and check the result before saving." : slug === "pdf-to-webp" ? "WebP keeps pages sharp at a fraction of PNG’s size. 72–300 DPI; several pages download as a ZIP." : "PNG, JPG, or WebP at 72–300 DPI. Several pages download as a ZIP."}>
      {busy && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{status}</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  return <div {...intake.dropTarget}>
    {intake.input}
    <p role="status" className={busy ? "mb-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm" : "sr-only"}>{status}</p>
    {error && <Alert className="mb-3">{error}</Alert>}
    <WorkspacePanels phone="stack" inputLabel="Settings" resultLabel="Preview" ready={canSave} busy={Boolean(busy)}>
      <Panel>
        <PanelHeader title={rotating ? "Rotation" : "Image settings"}>
          <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}><FileUp aria-hidden="true" />Replace PDF</button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{source.name}</strong><span className="text-muted">{source.count} {source.count === 1 ? "page" : "pages"}</span></p>
          {rotating ? <Field label="Apply rotation to"><select value={applyTo} disabled={Boolean(busy)} onChange={(event) => setApplyTo(event.target.value as typeof applyTo)}>
            <option value="page">The previewed page</option><option value="range">A page range</option><option value="all">All pages</option>
          </select></Field> : <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Format"><select value={type} disabled={Boolean(busy)} onChange={(event) => { setType(event.target.value as ImageType); setError(""); }}><ImageFormatOptions /></select></Field>
              <Field label="Resolution"><select value={dpi} disabled={Boolean(busy)} onChange={(event) => { setDpi(Number(event.target.value)); setError(""); }}>
                {[72, 150, 200, 300].map((value) => <option key={value} value={value}>{value} DPI{value === 72 ? " (screen)" : value === 300 ? " (print)" : ""}</option>)}
              </select></Field>
            </div>
            {type !== "image/png" && <RangeField label="Quality" value={quality} min={30} max={100} unit="%" disabled={Boolean(busy)} onChange={setQuality} />}
          </>}
          {(!rotating || applyTo === "range") && <Field label="Page numbers or ranges"
            hint={range.trim() && rangeError ? undefined : <span id="pdf-conversion-range-help">{rotating ? "Separate pages and ranges with commas." : "Leave blank for all pages, or enter a range like 1–3, 5."}</span>}>
            <input type="text" value={range} placeholder={rotating ? "1–3, 5" : "All pages"} disabled={Boolean(busy)}
              aria-invalid={Boolean(range.trim() && rangeError)} aria-describedby={range.trim() && rangeError ? "pdf-conversion-range-error" : "pdf-conversion-range-help"}
              onChange={(event) => { setRange(event.target.value); setError(""); }} />
          </Field>}
          {(!rotating || applyTo === "range") && range.trim() && rangeError && <p className="text-sm text-danger" id="pdf-conversion-range-error">{rangeError}</p>}
          {tooMany && <p className="text-sm text-danger">Select up to 65,535 pages for one ZIP file.</p>}
          {rotating && <>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Rotate pages">
              <button type="button" className={button("secondary")} disabled={Boolean(busy) || !pages.length} onClick={() => applyRotation(-90)}><RotateCcw aria-hidden="true" />Rotate left</button>
              <button type="button" className={button("secondary")} disabled={Boolean(busy) || !pages.length} onClick={() => applyRotation(90)}><RotateCw aria-hidden="true" />Rotate right</button>
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" className={linkButton} disabled={Boolean(busy) || !undo}
                onClick={() => { if (undo) setRotations(undo); setUndo(null); setStatus("Last rotation change undone."); }}><Undo2 aria-hidden="true" />Undo</button>
              <button type="button" className={linkButton} disabled={Boolean(busy) || !rotations.size}
                onClick={() => { setUndo(rotations); setRotations(new Map()); setStatus("Original rotations restored."); }}>Reset all</button>
            </div>
          </>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} disabled={!canSave} onClick={save}>
            {busy === "exporting" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />{downloadLabel}</>}
          </button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          <p className={cx("text-sm", (rotating ? rotations.size : pages.length) ? "font-semibold" : "text-muted")}>{rotating ? rotations.size ? rotations.size + " of " + source.count + " pages rotated" : "Rotate a page to enable download." :
            pages.length ? pages.length + " of " + source.count + " pages selected" + (pages.includes(page) ? "" : " · this page is not selected") : "Choose a valid page range to enable download."}</p>
          <PdfPager index={page} count={source.count} onChange={setPage} />
          <PdfCanvasPreview document={document} name={source.name} page={page} rotation={rotations.get(page)} exportScale={rotating ? undefined : dpi / 72} />
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}
