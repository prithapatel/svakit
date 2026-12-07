"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileUp, LoaderCircle, ScanSearch } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { openPdf } from "@/lib/pdf-pages";
import { detectContentInsets } from "@/lib/pdf-images";
import { stampPdf, selectedPages } from "@/lib/pdf-stamp";
import { addMargins, bookletOrder, buildBooklet, buildInterleaved, buildNUp, cropPages, mm, nUpGrids, paperChoices, resizePages, toMm } from "@/lib/pdf-layout";
import type { Insets, NUpSettings } from "@/lib/pdf-layout";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PdfCanvasPreview, PdfPager, usePdfRenderer } from "./pdf-preview";
import { downloadBlob, WorkspacePanels } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "pdf-layout" }>["slug"];
type Source = { name: string; bytes: ArrayBuffer; count: number };
type Orientation = "auto" | "portrait" | "landscape";

const copy: Record<Slug, { title: string; formats: string; heading: string; suffix: string }> = {
  "pdf-crop": { title: "Drop a PDF to crop", formats: "Trim each edge in millimeters, or detect white margins automatically.", heading: "Crop", suffix: "-cropped" },
  "pdf-margins": { title: "Drop a PDF to add margins", formats: "Grow the pages, or keep their size and shrink the content to fit.", heading: "Margins", suffix: "-margins" },
  "pdf-resize": { title: "Drop a PDF to resize its pages", formats: "Every page gets the same paper size, with its content scaled to fit and centered.", heading: "Page size", suffix: "-resized" },
  "pdf-n-up": { title: "Drop a PDF to put several pages on each sheet", formats: "2, 4, 6, 8, 9, or 16 pages per sheet, on the paper size you choose.", heading: "Pages per sheet", suffix: "-n-up" },
  "pdf-booklet": { title: "Drop a PDF to make a booklet", formats: "Pages are arranged so a double-sided printout folds into a booklet.", heading: "Booklet", suffix: "-booklet" },
  "pdf-interleave": { title: "Drop your front and back scans", formats: "Two PDFs (fronts, then backs), or one PDF with all fronts followed by all backs.", heading: "Front and back scans", suffix: "-merged" },
};

const insetFields: [keyof Insets, string][] = [["top", "Top"], ["right", "Right"], ["bottom", "Bottom"], ["left", "Left"]];
const orientationOptions = [["auto", "Auto"], ["portrait", "Portrait"], ["landscape", "Landscape"]] as const;

export function PdfLayoutTool({ tool }: { tool: Extract<Tool, { kind: "pdf-layout" }> }) {
  const slug: Slug = tool.slug;
  const interleaving = slug === "pdf-interleave";
  const job = useRef(0);
  const backPicker = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [back, setBack] = useState<Source | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [insets, setInsets] = useState<Insets>({ top: 10, right: 10, bottom: 10, left: 10 });
  const [marginMode, setMarginMode] = useState<"enlarge" | "shrink">("enlarge");
  const [pages, setPages] = useState("all");
  const [paper, setPaper] = useState("A4");
  const [orientation, setOrientation] = useState<Orientation>("auto");
  const [marginMm, setMarginMm] = useState(slug === "pdf-n-up" ? 6 : 0);
  const [gapMm, setGapMm] = useState(4);
  const [perSheet, setPerSheet] = useState(4);
  const [order, setOrder] = useState<NUpSettings["order"]>("across");
  const [border, setBorder] = useState(true);
  const [gutterMm, setGutterMm] = useState(0);
  const [bookletPaper, setBookletPaper] = useState("same");
  const [scanMode, setScanMode] = useState<"two" | "one">("two");
  const [reverseBacks, setReverseBacks] = useState(true);
  const [output, setOutput] = useState<{ bytes: ArrayBuffer; key: string } | null>(null);
  const [buildError, setBuildError] = useState("");
  const [page, setPage] = useState(0);
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState("");
  const sourceDocument = usePdfRenderer(slug === "pdf-crop" ? source?.bytes : undefined);
  const outputDocument = usePdfRenderer(output?.bytes);

  const open = useCallback(async (file: File) => {
    if (!isPdfFile(file)) throw new Error(file.name + " isn’t a PDF.");
    const bytes = await file.arrayBuffer();
    const pdf = await openPdf(bytes);
    return { name: file.name, bytes, count: pdf.getPageCount() };
  }, []);
  const choose = useCallback(async (files: File[]) => {
    const ticket = ++job.current;
    setOpening(true);
    setError("");
    try {
      const opened = [];
      for (const file of files.slice(0, interleaving ? 2 : 1)) opened.push(await open(file));
      if (job.current !== ticket) return;
      if (interleaving && opened.length === 2) { setSource(opened[0]); setBack(opened[1]); setScanMode("two"); }
      else if (interleaving && source && !back && scanMode === "two") setBack(opened[0]);
      else { setSource(opened[0]); if (interleaving) setBack(null); }
      setPage(0);
      setDetected("");
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be opened.");
    } finally {
      if (job.current === ticket) setOpening(false);
    }
  }, [back, interleaving, open, scanMode, source]);
  const intake = useFileIntake({ slug, accept: "application/pdf,.pdf", allows: isPdfFile, multiple: interleaving, disabled: opening, onFiles: (files) => { void choose(files); } });
  useEffect(() => () => { job.current++; }, []);

  const settingsKey = JSON.stringify([slug, source?.name, source?.count, back?.name, insets, marginMode, pages, paper, orientation, marginMm, gapMm, perSheet, order, border, gutterMm, bookletPaper, scanMode, reverseBacks]);
  const waitingForBacks = interleaving && scanMode === "two" && !back;

  // Rebuild the real output whenever a setting changes; the preview shows exactly what downloads.
  useEffect(() => {
    if (!source || waitingForBacks) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const insetPoints = { top: mm(insets.top), right: mm(insets.right), bottom: mm(insets.bottom), left: mm(insets.left) };
        let bytes: Uint8Array;
        if (slug === "pdf-crop") bytes = await stampPdf(source.bytes, (doc) => cropPages(doc, insetPoints, pages));
        else if (slug === "pdf-margins") bytes = await stampPdf(source.bytes, (doc) => addMargins(doc, insetPoints, marginMode, pages));
        else if (slug === "pdf-resize") bytes = await stampPdf(source.bytes, (doc) => resizePages(doc, paper, orientation, mm(marginMm), pages));
        else if (slug === "pdf-n-up") bytes = await buildNUp(source.bytes, { perSheet, paper, orientation, margin: mm(marginMm), gap: mm(gapMm), order, border, pages });
        else if (slug === "pdf-booklet") bytes = await buildBooklet(source.bytes, { paper: bookletPaper, margin: mm(marginMm), gutter: mm(gutterMm) });
        else bytes = await buildInterleaved(source.bytes, scanMode === "two" ? back?.bytes ?? null : null, reverseBacks);
        if (!active) return;
        setOutput({ bytes: bytes.slice().buffer, key: settingsKey });
        setBuildError("");
      } catch (cause) {
        if (active) setBuildError(cause instanceof Error ? cause.message : "The PDF could not be prepared.");
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [back, bookletPaper, border, gapMm, gutterMm, insets, marginMm, marginMode, order, orientation, pages, paper, perSheet, reverseBacks, scanMode, settingsKey, slug, source, waitingForBacks]);

  const current = output?.key === settingsKey ? output : null;
  const outputCount = outputDocument?.numPages ?? 0;

  const detect = async () => {
    if (!sourceDocument || !source) return;
    const selection = selectedPages(pages, source.count);
    if (!selection.pages) return;
    setDetecting(true);
    const found = await detectContentInsets(sourceDocument, selection.pages);
    setDetecting(false);
    if (!found) { setDetected("No content found to measure."); return; }
    const rounded = { top: Math.floor(toMm(found.top)), right: Math.floor(toMm(found.right)), bottom: Math.floor(toMm(found.bottom)), left: Math.floor(toMm(found.left)) };
    setInsets(rounded);
    setDetected("White margins found: " + insetFields.map(([key, label]) => label.toLowerCase() + " " + rounded[key] + " mm").join(", ") + ".");
  };

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action={interleaving ? "Choose PDFs" : "Choose PDF"} title={copy[slug].title} formats={copy[slug].formats}>
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const numberField = (label: string, value: number, onChange: (value: number) => void, max = 500) => <Field label={label}>
    <input type="number" min={0} max={max} step={1} value={value} onChange={(event) => onChange(Math.max(0, Math.min(max, event.target.valueAsNumber || 0)))} />
  </Field>;
  const selection = selectedPages(pages, source.count);
  const pagesField = <div className="grid gap-1.5">
    <Field label="Pages" hint={selection.pages ? selection.pages.length + " of " + source.count + " pages" : undefined}>
      <input type="text" value={pages} placeholder="all" aria-invalid={Boolean(selection.error)} onChange={(event) => setPages(event.target.value)} />
    </Field>
    {selection.error && <p className="text-sm text-danger">{selection.error}</p>}
  </div>;
  const insetGrid = <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
    {insetFields.map(([key, label]) => numberField(label + " (mm)", insets[key], (value) => setInsets({ ...insets, [key]: value })))}
  </div>;
  const paperSelect = (value: string, onChange: (value: string) => void, sameLabel?: string) => <Field label="Paper" className="col-span-2 sm:col-span-1">
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      {sameLabel && <option value="same">{sameLabel}</option>}
      {paperChoices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
    </select>
  </Field>;
  const base = source.name.replace(/\.pdf$/i, "").trim() || "document";
  const download = () => { if (current) downloadBlob(new Blob([current.bytes], { type: "application/pdf" }), base + copy[slug].suffix + ".pdf"); };
  const sides = slug === "pdf-booklet" ? bookletOrder(source.count).length : 0;

  return <div {...intake.dropTarget}>
    {intake.input}
    {error && <Alert className="mb-3">{error}</Alert>}
    <WorkspacePanels phone="stack" inputLabel="Settings" resultLabel="Preview" ready={Boolean(current)} busy={!current && !buildError}>
      <Panel>
        <PanelHeader title={copy[slug].heading}>
          <button type="button" className={linkButton} disabled={opening} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{source.name}</strong><span className="text-muted">{source.count} {source.count === 1 ? "page" : "pages"}</span></p>

          {slug === "pdf-crop" && <>
            {insetGrid}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={button("secondary")} disabled={!sourceDocument || detecting} onClick={() => { void detect(); }}>
                {detecting ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ScanSearch aria-hidden="true" />}Detect white margins
              </button>
              {[5, 10, 20].map((value) => <button key={value} type="button" className={button("ghost")} onClick={() => setInsets({ top: value, right: value, bottom: value, left: value })}>{value} mm all</button>)}
            </div>
            {detected && <p role="status" className={subtle}>{detected}</p>}
            {pagesField}
            <p className={subtle}>Cropping hides the edges; the hidden content stays in the file. To remove sensitive content for good, use a redaction tool.</p>
          </>}

          {slug === "pdf-margins" && <>
            <Segmented label="How" value={marginMode} onChange={setMarginMode} options={[["enlarge", "Make pages bigger"], ["shrink", "Keep size, shrink content"]]} />
            {insetGrid}
            {pagesField}
          </>}

          {slug === "pdf-resize" && <>
            <div className="grid gap-3 sm:grid-cols-2">{paperSelect(paper, setPaper)}{numberField("Margin (mm)", marginMm, setMarginMm, 50)}</div>
            <Segmented label="Orientation" value={orientation} onChange={setOrientation} options={orientationOptions} />
            {pagesField}
            <p className={subtle}>Content is scaled to fit and centered. Text stays selectable and links move with the content.</p>
          </>}

          {slug === "pdf-n-up" && <>
            <div className="grid gap-1.5 text-sm font-semibold">
              <span id="per-sheet">Pages per sheet</span>
              <div role="group" aria-labelledby="per-sheet" className="grid grid-cols-6 gap-1.5 sm:max-w-md">
                {Object.keys(nUpGrids).map(Number).map((value) => <button key={value} type="button" aria-pressed={perSheet === value} onClick={() => setPerSheet(value)}
                  className={button(perSheet === value ? "primary" : "secondary")}>{value}</button>)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {paperSelect(paper, setPaper, "Same as pages")}
              {numberField("Margin (mm)", marginMm, setMarginMm, 50)}
              {numberField("Gap (mm)", gapMm, setGapMm, 50)}
            </div>
            <Segmented label="Orientation" value={orientation} onChange={setOrientation} options={orientationOptions} />
            <Segmented label="Order" value={order} onChange={setOrder} options={[["across", "Across, then down"], ["down", "Down, then across"]]} />
            <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={border} onChange={(event) => setBorder(event.target.checked)} />Thin border around each page</label>
            {pagesField}
          </>}

          {slug === "pdf-booklet" && <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {paperSelect(bookletPaper, setBookletPaper, "Two pages per sheet, same size")}
              {numberField("Margin (mm)", marginMm, setMarginMm, 50)}
              {numberField("Gutter (mm)", gutterMm, setGutterMm, 50)}
            </div>
            <div className="rounded-xl bg-surface-2 p-3.5 text-sm leading-relaxed">
              <p className="font-semibold">How to print</p>
              <ol className="mt-1 list-decimal pl-5">
                <li>Print double-sided, flipping on the short edge.</li>
                <li>Keep the sheets in order and fold the stack in half.</li>
                <li>Staple along the fold if you like.</li>
              </ol>
              <p className="mt-2 text-muted">{source.count} pages become {sides / 2} {sides / 2 === 1 ? "sheet" : "sheets"} ({sides} sides){source.count % 4 ? ", with " + (4 - source.count % 4) + " blank " + (4 - source.count % 4 === 1 ? "page" : "pages") + " added at the end" : ""}.</p>
            </div>
          </>}

          {interleaving && <>
            <Segmented label="Your scans are in" value={scanMode} onChange={(mode) => setScanMode(mode)} options={[["two", "Two files"], ["one", "One file, fronts then backs"]]} />
            {scanMode === "two" ? <div className="grid gap-2 text-sm">
              <p className="flex flex-wrap items-center gap-2"><span className="w-14 font-semibold">Fronts</span><span className="[overflow-wrap:anywhere]">{source.name} · {source.count} pages</span></p>
              <div className="flex flex-wrap items-center gap-2"><span className="w-14 font-semibold">Backs</span>
                {back ? <span className="[overflow-wrap:anywhere]">{back.name} · {back.count} pages</span> : <span className="text-muted">Not added yet</span>}
                <input ref={backPicker} type="file" hidden accept="application/pdf,.pdf" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void open(file).then(setBack, (cause) => setError(String(cause.message ?? cause))); }} />
                <button type="button" className={button(back ? "ghost" : "primary")} onClick={() => backPicker.current?.click()}>{back ? "Replace backs" : "Choose backs PDF"}</button>
              </div>
              {back && back.count !== source.count && <p className="text-muted">The files have different page counts. Extra pages are added at the end.</p>}
            </div> : <p className={subtle}>The first {Math.ceil(source.count / 2)} pages are treated as fronts and the last {Math.floor(source.count / 2)} as backs.</p>}
            <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={reverseBacks} onChange={(event) => setReverseBacks(event.target.checked)} />Backs were scanned last page first (reverse them)</label>
          </>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} disabled={!current} onClick={download}><Download aria-hidden="true" />Download PDF</button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          {waitingForBacks ? <p className={subtle}>Add the backs PDF to see the merged result.</p>
            : buildError ? <Alert>{buildError}</Alert>
            : !current ? <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Preparing preview…</p>
            : <>
              <p className={cx("text-sm font-semibold")}>Output: {outputCount} {outputCount === 1 ? (slug === "pdf-n-up" || slug === "pdf-booklet" ? "sheet side" : "page") : (slug === "pdf-n-up" || slug === "pdf-booklet" ? "sheet sides" : "pages")}</p>
              {outputCount > 0 && <PdfPager index={Math.min(page, outputCount - 1)} count={outputCount} onChange={setPage} />}
              <PdfCanvasPreview document={outputDocument} name={base + copy[slug].suffix} page={Math.min(page, Math.max(0, outputCount - 1))} />
            </>}
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}
