import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocument } from "pdf-lib";
import { assemblePdf, formatRanges, moveItem, openPdf, pageIndices, parsePageRanges, splitPages } from "@/lib/pdf-pages";
import { findBlankPages } from "@/lib/pdf-images";
import type { SplitMode } from "@/lib/pdf-pages";
import { Download, FilePlus, FileUp, LoaderCircle, ScanSearch } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PageGrid } from "./page-grid";
import { PdfPager, PdfPreview, usePdfRenderer } from "./pdf-preview";
import { OrderList } from "./order-list";
import { downloadBlob, WorkspacePanels } from "./workspace-panels";

type PdfSlug = Extract<Tool, { kind: "pdf" }>["slug"];
type Source = { id: number; name: string; bytes: ArrayBuffer; document: PDFDocument; count: number; range: string };

const splitModes: Record<SplitMode, string> = {
  extract: "Extract selected pages",
  remove: "Remove selected pages",
  ranges: "Split into ranges",
  each: "One PDF per page",
  interval: "Split every N pages",
};

function pagesLabel(count: number) {
  return count + (count === 1 ? " page" : " pages");
}

export function PdfTool({ tool }: { tool: Extract<Tool, { kind: "pdf" }> }) {
  const slug: PdfSlug = tool.slug;
  const merging = slug === "pdf-merge";
  // Focused presets of the splitter: each opens in one mode with its own wording.
  const splitPreset = slug === "pdf-extract" ? "extract" : slug === "pdf-extract-odd-even" ? "odd-even" : slug === "pdf-delete-blank" ? "remove" : null;
  const splitting = slug === "pdf-split" || splitPreset !== null;
  const reordering = slug === "pdf-reorder";
  const nextId = useRef(1);
  const job = useRef(0);
  const working = useRef(false);
  const [sources, setSources] = useState<Source[]>([]);
  const [order, setOrder] = useState<number[]>([]);
  const [selection, setSelection] = useState({ id: 0, page: 0 });
  const [splitMode, setSplitMode] = useState<SplitMode>(splitPreset === "remove" ? "remove" : "extract");
  const [parity, setParity] = useState<"odd" | "even">("odd");
  const [anchor, setAnchor] = useState<number | null>(null);
  const [blankScan, setBlankScan] = useState<{ state: "scanning"; done: number } | { state: "done"; found: number } | null>(null);
  const [range, setRange] = useState("");
  const [interval, setInterval] = useState("2");
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [exportError, setExportError] = useState("");
  const [busy, setBusy] = useState<"opening" | "exporting" | null>(null);

  const source = sources.find(({ id }) => id === selection.id) ?? sources[0];
  const selectedPage = source?.id === selection.id ? selection.page : 0;
  const sequence = useMemo(() => reordering ? order : pageIndices(source?.count ?? 0), [order, reordering, source?.count]);
  const previewIndex = Math.max(0, sequence.indexOf(selectedPage));
  const page = sequence[previewIndex] ?? 0;
  const mergeParts = useMemo(() => merging ? sources.map((item) => ({
    item,
    plan: item.range.trim() ? parsePageRanges(item.range, item.count) : { groups: [pageIndices(item.count)], error: null },
  })) : [], [merging, sources]);
  const validMerge = mergeParts.length >= 2 && mergeParts.every(({ plan }) => plan.groups !== null);
  const mergeSequence = useMemo(() => mergeParts.flatMap(({ item, plan }) => (plan.groups?.flat() ?? []).map((index) => ({ id: item.id, page: index }))), [mergeParts]);
  const mergeIndex = merging ? Math.max(0, mergeSequence.findIndex((entry) => entry.id === selection.id && entry.page === selection.page) >= 0
    ? mergeSequence.findIndex((entry) => entry.id === selection.id && entry.page === selection.page)
    : mergeSequence.findIndex((entry) => entry.id === selection.id)) : 0;
  const mergeEntry = merging ? mergeSequence[mergeIndex] : undefined;
  const previewSource = mergeEntry ? sources.find(({ id }) => id === mergeEntry.id) ?? source : source;
  const previewPage = mergeEntry ? mergeEntry.page : page;
  const splitPlan = useMemo(() => splitting && source ? splitPages(splitMode, range, interval, source.count) : null,
    [interval, range, source, splitMode, splitting]);
  const splitGroups = splitPlan?.groups ?? [];
  const tooManyOutputs = splitGroups.length > 65535;
  const pageCount = merging ? mergeParts.reduce((total, { plan }) => total + (plan.groups?.flat().length ?? 0), 0)
    : splitting ? splitGroups.reduce((total, group) => total + group.length, 0) : order.length;
  const canExport = merging ? validMerge : splitting ? splitGroups.length > 0 && !tooManyOutputs : order.length > 0;
  const picksPages = splitMode === "extract" || splitMode === "remove";
  const splitUsesRange = picksPages || splitMode === "ranges";
  const selectedRange = useMemo(() => splitting && picksPages && source && range.trim()
    ? parsePageRanges(range, source.count) : null, [picksPages, range, source, splitting]);
  const chosenPages = selectedRange?.groups?.flat() ?? [];
  const selectedHere = chosenPages.includes(page);

  useEffect(() => () => { job.current++; working.current = false; }, []);

  const loadFiles = useCallback(async (files: File[]) => {
    if (!files.length || working.current) return;
    const ticket = ++job.current;
    working.current = true;
    setBusy("opening");
    setErrors([]);
    setExportError("");
    setStatus(files.length > 1 && merging ? "Opening PDFs…" : "Opening PDF…");
    const opened: Source[] = [];
    const failed: string[] = [];
    try {
      for (const file of merging ? files : files.slice(0, 1)) {
        try {
          if (!isPdfFile(file)) throw new Error("Choose a file in PDF format.");
          const bytes = await file.arrayBuffer();
          const document = await openPdf(bytes);
          if (job.current !== ticket) return;
          opened.push({ id: nextId.current++, name: file.name, bytes, document, count: document.getPageCount(), range: "" });
        } catch (cause) {
          failed.push(file.name + " · " + (cause instanceof Error ? cause.message : "The file could not be opened."));
        }
      }
      if (job.current !== ticket) return;
      const first = opened[0];
      if (first) {
        if (merging) setSources((current) => [...current, ...opened]);
        else {
          setSources([first]);
          setOrder(pageIndices(first.count));
          setRange(splitPreset === "odd-even" ? formatRanges(pageIndices(first.count).filter((index) => index % 2 === 0)) : "");
          setParity("odd");
          setBlankScan(null);
          setInterval(first.count > 1 ? "2" : "1");
        }
        setSelection({ id: first.id, page: 0 });
      }
      setErrors(failed);
      setStatus(first ? opened.length + (opened.length === 1 ? " PDF added." : " PDFs added.") : "");
    } finally {
      if (job.current === ticket) {
        working.current = false;
        setBusy(null);
      }
    }
  }, [merging, splitPreset]);

  const intake = useFileIntake({ slug, accept: "application/pdf,.pdf", allows: isPdfFile, multiple: merging, disabled: Boolean(busy), onFiles: (files) => { void loadFiles(files); } });

  const selectPage = (index: number) => {
    if (merging) { if (mergeSequence[index]) setSelection(mergeSequence[index]); return; }
    if (source && sequence[index] !== undefined) setSelection({ id: source.id, page: sequence[index] });
  };
  const moveFile = (from: number, to: number) => {
    setSources(moveItem(sources, from, to));
    setStatus(sources[from].name + " moved to position " + (to + 1) + ".");
  };
  const movePage = (from: number, to: number) => {
    setOrder(moveItem(order, from, to));
    setStatus("Original page " + (order[from] + 1) + " moved to position " + (to + 1) + ".");
  };
  const removeFile = (index: number) => {
    setSources(sources.filter((_, position) => position !== index));
    setStatus(sources[index].name + " removed.");
  };
  const removePage = (index: number) => {
    if (order.length < 2) return;
    setOrder(order.filter((_, position) => position !== index));
    setStatus("Original page " + (order[index] + 1) + " removed.");
  };
  const pdfDocument = usePdfRenderer(splitting && picksPages ? source?.bytes : undefined);
  const pickPage = (index: number, extend: boolean) => {
    if (!source || selectedRange?.error) return;
    const next = new Set(chosenPages);
    if (extend && anchor !== null) for (let value = Math.min(anchor, index); value <= Math.max(anchor, index); value++) next.add(value);
    else if (next.has(index)) next.delete(index); else next.add(index);
    setRange(formatRanges([...next]));
    setAnchor(index);
  };
  const chooseParity = (value: "odd" | "even") => {
    if (!source) return;
    setParity(value);
    setRange(formatRanges(pageIndices(source.count).filter((index) => index % 2 === (value === "odd" ? 0 : 1))));
  };
  const scanBlank = async () => {
    if (!pdfDocument || blankScan?.state === "scanning") return;
    setBlankScan({ state: "scanning", done: 0 });
    const found = await findBlankPages(pdfDocument, (index) => setBlankScan({ state: "scanning", done: index + 1 }));
    if (!found) return;
    setBlankScan({ state: "done", found: found.length });
    if (found.length) setRange(formatRanges([...new Set([...chosenPages, ...found])]));
  };
  const togglePreviewPage = () => {
    if (!source || selectedRange?.error) return;
    const next = selectedHere ? chosenPages.filter((selected) => selected !== page) : [...new Set([...chosenPages, page])];
    setRange(next.map((index) => index + 1).join(", "));
  };

  const save = async () => {
    if (!canExport || !source || working.current) return;
    const ticket = ++job.current;
    working.current = true;
    setBusy("exporting");
    setExportError("");
    setStatus("Preparing download…");
    const base = source.name.replace(/\.pdf$/i, "").trim() || "document";
    try {
      let blob: Blob;
      let filename: string;
      if (splitting && splitGroups.length > 1) {
        const entries = Object.create(null) as Record<string, Uint8Array>;
        const { zipSync } = await import("fflate");
        for (const [index, pages] of splitGroups.entries()) {
          if (job.current !== ticket) return;
          setStatus("Preparing file " + (index + 1) + " of " + splitGroups.length + "…");
          const number = String(index + 1).padStart(String(splitGroups.length).length, "0");
          entries["part-" + number + ".pdf"] = await assemblePdf([{ document: source.document, pages }]);
        }
        filename = base + "-split.zip";
        blob = new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });
      } else {
        const parts = merging
          ? mergeParts.map(({ item, plan }) => ({ document: item.document, pages: plan.groups?.flat() ?? [] }))
          : [{ document: source.document, pages: splitting ? splitGroups[0] : order }];
        const result = await assemblePdf(parts);
        filename = merging ? "merged.pdf" : base + (splitPreset === "remove" ? "-pages-removed.pdf" : splitPreset ? "-extracted.pdf" : splitting ? "-split.pdf" : "-reordered.pdf");
        blob = new Blob([new Uint8Array(result)], { type: "application/pdf" });
      }
      if (job.current !== ticket) return;
      downloadBlob(blob, filename);
      setStatus("Download started.");
    } catch {
      if (job.current === ticket) {
        setStatus("");
        setExportError("The PDF could not be saved. Try fewer pages or use another copy of the file.");
      }
    } finally {
      if (job.current === ticket) {
        working.current = false;
        setBusy(null);
      }
    }
  };

  const downloadLabel = merging ? "Download merged PDF" : splitting && splitGroups.length > 1 ? "Download ZIP" : "Download PDF";
  const showRangeError = Boolean(splitPlan?.error && (range.trim() || !splitUsesRange));
  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action={merging ? "Choose PDFs" : "Choose PDF"}
      title={merging ? "Drop PDFs to merge" : splitPreset === "extract" ? "Drop a PDF to extract pages" : splitPreset === "odd-even" ? "Drop a PDF to keep odd or even pages" : splitPreset === "remove" ? "Drop a PDF to remove pages" : splitting ? "Drop a PDF to split" : "Drop a PDF to reorder its pages"}
      formats={merging ? "Add two or more PDFs, then set their order and page ranges." : splitPreset === "extract" ? "Click page thumbnails to pick them, then save them as a new PDF." : splitPreset === "odd-even" ? "Odd pages are selected as soon as the file opens. Switch to even with one click." : splitPreset === "remove" ? "Type page ranges or click thumbnails. Blank pages can be found automatically." : splitting ? "Extract or remove pages, or split into several files." : "Preview, move, and remove pages, then save a new PDF."}>
      {busy && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{status}</p>}
    </FileDrop>
    {errors.length > 0 && <Alert className="mt-3"><ul className="grid gap-1">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul></Alert>}
  </>;

  return <div {...intake.dropTarget}>
    {intake.input}
    <p role="status" className={busy ? "mb-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm" : "sr-only"}>{status}</p>
    <WorkspacePanels phone="stack" inputLabel={merging ? "Files" : splitting ? "Options" : "Pages"} resultLabel="Preview" ready={canExport} busy={Boolean(busy)}>
      <Panel>
        <PanelHeader title={merging ? "PDFs in output order" : splitPreset === "remove" ? "Pages to remove" : splitPreset ? "Pages to keep" : splitting ? "Split options" : "Page order"}>
          <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}>
            {merging ? <><FilePlus aria-hidden="true" />Add PDFs</> : <><FileUp aria-hidden="true" />Replace PDF</>}
          </button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          {errors.length > 0 && <Alert><ul className="grid gap-1">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul></Alert>}
          {!merging && <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{source.name}</strong><span className="text-muted">{pagesLabel(source.count)}</span></p>}
          {merging && sources.length < 2 && <p className={subtle}>Add at least one more PDF to merge.</p>}
          {merging && <OrderList
            entries={mergeParts.map(({ item, plan }) => ({
              id: item.id, name: item.name, detail: pagesLabel(item.count) + (item.range.trim() && !plan.error ? " · using " + (plan.groups?.flat().length ?? 0) : ""),
              options: <details className="px-2 pb-1 text-sm" open={Boolean(item.range)}>
                <summary className="inline-flex min-h-10 items-center font-semibold text-brand dark:text-accent">Page range</summary>
                <label className="grid gap-1"><span className="sr-only">Page range for {item.name}</span>
                  <input type="text" value={item.range} placeholder="All pages, or e.g. 1–3, 5" disabled={Boolean(busy)} aria-invalid={Boolean(plan.error)}
                    aria-describedby={plan.error ? "pdf-range-error-" + item.id : undefined}
                    onChange={(event) => setSources((current) => current.map((entry) => entry.id === item.id ? { ...entry, range: event.target.value } : entry))} />
                </label>
                {plan.error && <p className="mt-1 text-danger" id={"pdf-range-error-" + item.id}>{plan.error}</p>}
              </details>,
            }))}
            selected={source.id} disabled={Boolean(busy)} onSelect={(id) => setSelection({ id, page: 0 })}
            onMove={moveFile} onRemove={removeFile} label="PDF file order" />}
          {splitting && <>
            {!splitPreset && <Field label="Split method"><select value={splitMode} disabled={Boolean(busy)} onChange={(event) => setSplitMode(event.target.value as SplitMode)}>
              {Object.entries(splitModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></Field>}
            {splitPreset === "odd-even" && <Segmented label="Keep" value={parity} onChange={chooseParity} disabled={Boolean(busy)}
              options={[["odd", "Odd pages (1, 3, 5…)"], ["even", "Even pages (2, 4, 6…)"]]} />}
            {splitUsesRange && <>
              <Field label={splitMode === "remove" ? "Pages to remove" : "Page numbers or ranges"}
                hint={<span id="split-range-help">{splitMode === "ranges" ? "Each comma-separated entry becomes its own PDF." : "Type pages, or click the thumbnails below."}</span>}>
                <input type="text" value={range} placeholder="1–3, 5" disabled={Boolean(busy)} aria-invalid={showRangeError}
                  aria-describedby={showRangeError ? "split-range-error" : "split-range-help"} onChange={(event) => setRange(event.target.value)} />
              </Field>
              {picksPages && splitPreset !== "odd-even" && <div className="flex flex-wrap gap-1" role="group" aria-label="Quick page selection">
                {([["All", () => setRange(source.count === 1 ? "1" : "1-" + source.count), false],
                  ["None", () => setRange(""), !range],
                  ["Odd", () => setRange(pageIndices(source.count).filter((index) => index % 2 === 0).map((index) => index + 1).join(", ")), false],
                  ["Even", () => setRange(pageIndices(source.count).filter((index) => index % 2 === 1).map((index) => index + 1).join(", ")), source.count < 2],
                ] as const).map(([label, action, off]) => <button key={label} type="button" className={button("secondary")} disabled={Boolean(busy) || off} onClick={action}>{label}</button>)}
              </div>}
            </>}
            {splitMode === "interval" && <Field label="Pages per file"><input type="number" min={1} max={source.count} value={interval}
              disabled={Boolean(busy)} aria-invalid={showRangeError} aria-describedby={showRangeError ? "split-range-error" : undefined}
              onChange={(event) => setInterval(event.target.value)} /></Field>}
            {showRangeError && <p className="text-sm text-danger" id="split-range-error">{splitPlan?.error}</p>}
            {splitPreset === "remove" && <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={button("secondary")} disabled={Boolean(busy) || !pdfDocument || blankScan?.state === "scanning"} onClick={() => { void scanBlank(); }}>
                {blankScan?.state === "scanning" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Checking page {blankScan.done} of {source.count}…</> : <><ScanSearch aria-hidden="true" />Find blank pages</>}
              </button>
              {blankScan?.state === "done" && <span role="status" className="text-sm text-muted">{blankScan.found ? blankScan.found + (blankScan.found === 1 ? " blank page" : " blank pages") + " selected for removal." : "No blank pages found."}</span>}
            </div>}
            {picksPages && <PageGrid document={pdfDocument} label={splitMode === "remove" ? "Click pages to remove" : "Click pages to keep"} mark={splitMode === "remove" ? "remove" : "select"}
              selected={new Set(chosenPages)} onSelect={pickPage} pages={pageIndices(source.count).map((index) => ({ id: index, source: index, rotation: 0, label: "Page " + (index + 1) }))} />}
            {tooManyOutputs && <p className="text-sm text-danger">Choose larger groups to keep the ZIP under 65,536 files.</p>}
          </>}
          {reordering && <>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Page order tools">
              <button type="button" className={button("secondary")} disabled={Boolean(busy) || order.length < 2} onClick={() => { setOrder([...order].reverse()); setStatus("Page order reversed."); }}>Reverse order</button>
              <button type="button" className={button("secondary")} disabled={Boolean(busy)} onClick={() => { setOrder(pageIndices(source.count)); setStatus("Original pages and order restored."); }}>Reset</button>
            </div>
            <OrderList entries={order.map((index) => ({ id: index, name: "Page " + (index + 1) }))} selected={page} disabled={Boolean(busy)}
              label="PDF page order" onSelect={(id) => setSelection({ id: source.id, page: id })} onMove={movePage}
              onRemove={order.length > 1 ? removePage : undefined} />
          </>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} disabled={Boolean(busy) || !canExport} onClick={save}>
            {busy === "exporting" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />{downloadLabel}</>}
          </button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          <p className={cx("text-sm", canExport ? "font-semibold" : "text-muted")} aria-live="polite">{canExport
            ? (splitting && splitGroups.length > 1 ? splitGroups.length + " PDFs · " + pagesLabel(pageCount) : "Output: " + pagesLabel(pageCount))
            : merging ? "Add two PDFs and check any page ranges to enable download." : "Choose a valid split selection to enable download."}</p>
          {exportError && <Alert>{exportError}</Alert>}
          <PdfPager index={merging ? mergeIndex : previewIndex} count={merging ? mergeSequence.length : sequence.length} onChange={selectPage} />
          <p className="text-center text-[0.82rem] text-muted [overflow-wrap:anywhere]">{merging && previewSource.name + " · "}Original page {previewPage + 1}</p>
          {splitting && !splitPreset && picksPages && <button type="button" aria-pressed={selectedHere} className={button(selectedHere ? "primary" : "secondary", "justify-self-center")}
            disabled={Boolean(busy) || Boolean(selectedRange?.error)} onClick={togglePreviewPage}>{selectedHere ? (splitMode === "remove" ? "Marked for removal" : "Selected") : (splitMode === "remove" ? "Mark page for removal" : "Select this page")}</button>}
          <PdfPreview bytes={previewSource.bytes} name={previewSource.name} page={previewPage} />
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}
