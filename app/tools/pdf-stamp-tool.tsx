"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileUp, ImagePlus, LayoutGrid, LoaderCircle, Square, Type } from "lucide-react";
import { isImageFile, isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { openPdf } from "@/lib/pdf-pages";
import { headerFooterTokens, selectedPages, stampHeaderFooter, stampPageNumbers, stampPdf, stampWatermark } from "@/lib/pdf-stamp";
import type { FontChoice, HeaderFooterSettings, NumberStyle, PageNumberSettings, Position, WatermarkSettings } from "@/lib/pdf-stamp";
import { Alert, button, ColorField, cx, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PdfCanvasPreview, PdfPager, usePdfRenderer } from "./pdf-preview";
import { downloadBlob, WorkspacePanels } from "./workspace-panels";

type Source = { name: string; bytes: ArrayBuffer; count: number };

const numberFormats = ["{n}", "Page {n}", "Page {n} of {total}", "{n} / {total}", "— {n} —"];
const numberStyles: [NumberStyle, string][] = [["arabic", "1, 2, 3"], ["roman", "i, ii, iii"], ["ROMAN", "I, II, III"], ["alpha", "A, B, C"]];
const positions: Position[] = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];
const watermarkPresets = ["CONFIDENTIAL", "DRAFT", "COPY", "SAMPLE", "DO NOT COPY", "APPROVED"];

const initialNumbers: PageNumberSettings = { format: "Page {n} of {total}", start: 1, pages: "all", position: "bottom-center", mirror: false, style: "arabic", size: 10, margin: 28, color: "#333333" };
const initialWatermark: WatermarkSettings = { kind: "text", text: "CONFIDENTIAL", image: null, color: "#d03030", size: 64, opacity: 20, angle: 35, layout: "center", pages: "all" };

const emptySlots: Record<Position, string> = { "top-left": "", "top-center": "", "top-right": "", "bottom-left": "", "bottom-center": "", "bottom-right": "" };
const today = () => { const now = new Date(); return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0"); };
const headerPresets: Partial<Record<Tool["slug"], { slots: Partial<Record<Position, string>>; title: string; formats: string; suffix: string; heading: string }>> = {
  "pdf-header-footer": { slots: { "top-center": "{file}", "bottom-center": "Page {page} of {pages}" }, title: "Drop a PDF to add a header and footer", formats: "Six positions with page numbers, dates, and the file name. The preview shows your real pages.", suffix: "-header-footer", heading: "Header & footer" },
  "pdf-bates": { slots: { "bottom-right": "{bates}" }, title: "Drop a PDF to add Bates numbers", formats: "Sequential numbers with your own prefix and digit count, such as DOC-000001.", suffix: "-bates", heading: "Bates numbering" },
  "pdf-add-date": { slots: { "top-right": "{date}" }, title: "Drop a PDF to stamp a date", formats: "Pick the date, the position, and whether to include the time.", suffix: "-dated", heading: "Date stamp" },
};

export function PdfStampTool({ tool }: { tool: Extract<Tool, { kind: "pdf-stamp" }> }) {
  const numbering = tool.slug === "pdf-page-numbers";
  const headerPreset = headerPresets[tool.slug];
  const lastSlot = useRef<Position>((Object.keys(headerPreset?.slots ?? {})[0] as Position | undefined) ?? "bottom-center");
  const [header, setHeader] = useState<HeaderFooterSettings>(() => ({ slots: { ...emptySlots, ...headerPreset?.slots }, pages: "all", start: 1, date: today(),
    font: "sans", batesPrefix: "DOC-", batesDigits: 6, size: 9, margin: 28, color: "#333333", fileName: "" }));
  const job = useRef(0);
  const imagePicker = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [page, setPage] = useState(0);
  const [numbers, setNumbers] = useState(initialNumbers);
  const [mark, setMark] = useState(initialWatermark);
  const [imageName, setImageName] = useState("");
  const [preview, setPreview] = useState<ArrayBuffer>();
  const [previewError, setPreviewError] = useState("");
  const [busy, setBusy] = useState<"opening" | "exporting" | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const previewDocument = usePdfRenderer(preview);

  const choose = useCallback(async (file: File) => {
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
      setStatus("Opened " + file.name + ".");
    } catch (cause) {
      if (job.current === ticket) { setError(cause instanceof Error ? cause.message : "The file could not be opened."); setStatus(""); }
    } finally {
      if (job.current === ticket) setBusy(null);
    }
  }, [setPage]);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: Boolean(busy), onFiles: ([file]) => { void choose(file); } });
  useEffect(() => () => { job.current++; }, []);

  const fileName = source?.name ?? "";
  const stamp = useCallback((doc: Parameters<typeof stampWatermark>[0], only?: number) =>
    numbering ? stampPageNumbers(doc, numbers, only) : headerPreset ? stampHeaderFooter(doc, { ...header, fileName }, only) : stampWatermark(doc, mark, only),
  [fileName, header, headerPreset, mark, numbering, numbers]);

  // The preview is the real page with the real stamp, rendered by the same engine as the download.
  useEffect(() => {
    if (!source) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const bytes = await stampPdf(source.bytes, stamp, page);
        if (active) { setPreview(bytes.slice().buffer); setPreviewError(""); }
      } catch (cause) {
        if (active) setPreviewError(cause instanceof Error ? cause.message : "The preview could not be updated.");
      }
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [page, source, stamp]);

  const save = async () => {
    if (!source || busy) return;
    const ticket = ++job.current;
    setBusy("exporting");
    setStatus("Preparing download…");
    setError("");
    try {
      const bytes = await stampPdf(source.bytes, stamp);
      if (job.current !== ticket) return;
      const base = source.name.replace(/\.pdf$/i, "").trim() || "document";
      downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), base + (numbering ? "-numbered" : headerPreset ? headerPreset.suffix : "-watermarked") + ".pdf");
      setStatus("Download started.");
    } catch (cause) {
      if (job.current === ticket) { setError(cause instanceof Error ? cause.message : "The PDF could not be saved."); setStatus(""); }
    } finally {
      if (job.current === ticket) setBusy(null);
    }
  };

  const chooseImage = async (file?: File) => {
    if (!file) return;
    if (!isImageFile(file) || !/png|jpe?g/i.test(file.type + file.name)) { setPreviewError("Choose a PNG or JPEG image."); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    setImageName(file.name);
    setMark((current) => ({ ...current, kind: "image", image: { bytes, type: /png/i.test(file.type + file.name) ? "png" : "jpg" }, size: current.kind === "image" ? current.size : 40 }));
  };

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF"
      title={headerPreset ? headerPreset.title : numbering ? "Drop a PDF to number its pages" : "Drop a PDF to add a watermark"}
      formats={headerPreset ? headerPreset.formats : numbering ? "Pick a format, position, and starting number. The preview shows your real pages." : "Use text or your logo, centered or tiled. The preview shows your real pages."}>
      {busy && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{status}</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const selection = selectedPages(numbering ? numbers.pages : headerPreset ? header.pages : mark.pages, source.count);
  const pagesField = (value: string, onChange: (value: string) => void) => <div className="grid gap-1.5">
    <Field label="Pages" hint={selection.pages ? selection.pages.length + " of " + source.count + " pages selected" : undefined}>
      <input type="text" value={value} placeholder="all" aria-invalid={Boolean(selection.error)} onChange={(event) => onChange(event.target.value)} />
    </Field>
    {selection.error && <p className="text-sm text-danger">{selection.error}</p>}
    <div className="flex flex-wrap gap-1">
      <button type="button" className={button("secondary")} onClick={() => onChange("all")}>All pages</button>
      {source.count > 1 && <button type="button" className={button("secondary")} onClick={() => onChange("2-")}>Skip first page</button>}
    </div>
  </div>;
  const updateNumbers = (patch: Partial<PageNumberSettings>) => setNumbers((current) => ({ ...current, ...patch }));
  const updateMark = (patch: Partial<WatermarkSettings>) => setMark((current) => ({ ...current, ...patch }));
  const previewNote = selection.pages && !selection.pages.includes(page) ? (numbering ? "This page isn’t numbered." : headerPreset ? "This page isn’t stamped." : "This page has no watermark.") : "";
  const updateHeader = (patch: Partial<HeaderFooterSettings>) => setHeader((current) => ({ ...current, ...patch }));
  const setSlot = (position: Position, value: string) => setHeader((current) => ({ ...current, slots: { ...current.slots, [position]: value } }));
  const allText = Object.values(header.slots).join(" ");
  const usesBates = allText.includes("{bates}");
  const usesDate = /\{(date|isodate)\}/.test(allText);
  const headerFields = headerPreset && <>
    <div className="grid gap-2">
      <span className="text-sm font-semibold">Text on the page</span>
      <div className="grid gap-2 rounded-xl border border-line bg-surface-2 p-2.5">
        {(["top", "bottom"] as const).map((row) => <div key={row} className="grid gap-2 sm:grid-cols-3">
          {(["left", "center", "right"] as const).map((column) => {
            const position = (row + "-" + column) as Position;
            return <label key={position} className="grid min-w-0 gap-1 text-xs font-semibold text-muted capitalize">{row} {column}
              <input type="text" value={header.slots[position]} placeholder="Empty" onFocus={() => { lastSlot.current = position; }}
                onChange={(event) => setSlot(position, event.target.value)} className="w-full min-w-0 font-mono text-sm normal-case text-ink" />
            </label>;
          })}
        </div>)}
      </div>
      <div role="group" aria-label="Insert a placeholder" className="flex flex-wrap gap-1">
        {headerFooterTokens.map((token) => <button key={token} type="button" className={button("secondary", "font-mono")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setSlot(lastSlot.current, (header.slots[lastSlot.current] + " " + token).trim())}>{token}</button>)}
      </div>
      <p className={subtle}>Placeholders are added to the last box you typed in. {"{page}"} counts from the start number below; {"{pages}"} is the last number.</p>
    </div>
    {usesBates && <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Bates prefix"><input type="text" value={header.batesPrefix} maxLength={40} onChange={(event) => updateHeader({ batesPrefix: event.target.value })} /></Field>
      <Field label="Digits" hint={"Example: " + header.batesPrefix + String(header.start).padStart(Math.max(1, Math.min(12, header.batesDigits)), "0")}>
        <input type="number" min={1} max={12} value={header.batesDigits} onChange={(event) => updateHeader({ batesDigits: Math.max(1, Math.min(12, event.target.valueAsNumber || 1)) })} />
      </Field>
    </div>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Start numbering at"><input type="number" min={0} max={9999999} value={header.start} onChange={(event) => updateHeader({ start: Math.max(0, Math.min(9999999, event.target.valueAsNumber || 0)) })} /></Field>
      {usesDate && <Field label="Date"><input type="date" value={header.date} onChange={(event) => updateHeader({ date: event.target.value })} /></Field>}
    </div>
    {pagesField(header.pages, (pages) => updateHeader({ pages }))}
    <Segmented<FontChoice> label="Font" value={header.font} onChange={(font) => updateHeader({ font })}
      options={[["sans", <span key="s" className="font-sans">Sans</span>], ["serif", <span key="r" className="font-serif">Serif</span>], ["mono", <span key="m" className="font-mono">Mono</span>]]} />
    <div className="grid gap-3 sm:grid-cols-2">
      <RangeField label="Text size" value={header.size} min={6} max={24} unit=" pt" onChange={(size) => updateHeader({ size })} />
      <RangeField label="Margin" value={header.margin} min={8} max={72} unit=" pt" onChange={(margin) => updateHeader({ margin })} />
    </div>
    <ColorField label="Color" value={header.color} onChange={(color) => updateHeader({ color })} />
  </>;

  return <div {...intake.dropTarget}>
    {intake.input}
    <p role="status" className={busy ? "mb-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm" : "sr-only"}>{status}</p>
    {error && <Alert className="mb-3">{error}</Alert>}
    <WorkspacePanels phone="stack" inputLabel="Settings" resultLabel="Preview" ready={!previewError} busy={Boolean(busy)}>
      <Panel>
        <PanelHeader title={headerPreset ? headerPreset.heading : numbering ? "Page numbers" : "Watermark"}>
          <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}><FileUp aria-hidden="true" />Replace PDF</button>
        </PanelHeader>
        <fieldset className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4" disabled={Boolean(busy)}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{source.name}</strong><span className="text-muted">{source.count} {source.count === 1 ? "page" : "pages"}</span></p>
          {numbering ? <>
            <div className="grid gap-2">
              <Field label="Format" hint="{n} is the page number and {total} is the last number.">
                <input type="text" value={numbers.format} onChange={(event) => updateNumbers({ format: event.target.value })} className="font-mono" />
              </Field>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Format presets">
                {numberFormats.map((format) => <button key={format} type="button" aria-pressed={numbers.format === format}
                  className={button(numbers.format === format ? "primary" : "secondary", "font-mono")} onClick={() => updateNumbers({ format })}>{format}</button>)}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Numbers"><select value={numbers.style} onChange={(event) => updateNumbers({ style: event.target.value as NumberStyle })}>
                {numberStyles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></Field>
              <Field label="Start at"><input type="number" min={0} max={99999} value={numbers.start}
                onChange={(event) => updateNumbers({ start: Math.max(0, Math.min(99999, event.target.valueAsNumber || 0)) })} /></Field>
            </div>
            {pagesField(numbers.pages, (pages) => updateNumbers({ pages }))}
            <div className="grid gap-1.5 text-sm font-semibold">
              <span id="number-position">Position</span>
              <div role="group" aria-labelledby="number-position" className="grid w-full max-w-72 grid-cols-3 gap-1.5 rounded-xl border border-line bg-surface-2 p-2">
                {positions.map((position, index) => <button key={position} type="button" aria-pressed={numbers.position === position} aria-label={position.replace("-", " ")}
                  className={cx("min-h-11 rounded-lg border text-xs font-semibold capitalize", index === 3 && "mt-6", index > 3 && "mt-6",
                    numbers.position === position ? "border-brand bg-brand text-brand-ink" : "border-dashed border-line-strong bg-surface text-muted hover:text-ink")}
                  onClick={() => updateNumbers({ position })}>{position.split("-")[1]}</button>)}
              </div>
            </div>
            <label className={cx("inline-flex min-h-11 items-center gap-2 text-sm font-semibold", numbers.position.endsWith("center") && "opacity-50")}>
              <input type="checkbox" checked={numbers.mirror} disabled={numbers.position.endsWith("center")} onChange={(event) => updateNumbers({ mirror: event.target.checked })} />
              Swap sides on even pages (double-sided printing)
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <RangeField label="Font size" value={numbers.size} min={6} max={36} unit=" pt" onChange={(size) => updateNumbers({ size })} />
              <RangeField label="Margin" value={numbers.margin} min={8} max={96} unit=" pt" onChange={(margin) => updateNumbers({ margin })} />
            </div>
            <ColorField label="Color" value={numbers.color} onChange={(color) => updateNumbers({ color })} />
          </> : headerPreset ? headerFields : <>
            <Segmented label="Watermark type" value={mark.kind} onChange={(kind) => updateMark({ kind, size: kind === "image" ? 40 : 64 })}
              options={[["text", <><Type aria-hidden="true" />Text</>], ["image", <><ImagePlus aria-hidden="true" />Image or logo</>]]} />
            {mark.kind === "text" ? <div className="grid gap-2">
              <Field label="Text"><input type="text" value={mark.text} maxLength={120} onChange={(event) => updateMark({ text: event.target.value })} /></Field>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Text presets">
                {watermarkPresets.map((text) => <button key={text} type="button" aria-pressed={mark.text === text}
                  className={button(mark.text === text ? "primary" : "secondary")} onClick={() => updateMark({ text })}>{text}</button>)}
              </div>
            </div> : <div className="flex flex-wrap items-center gap-3">
              <input ref={imagePicker} type="file" hidden accept="image/png,image/jpeg" onChange={(event) => { void chooseImage(event.target.files?.[0]); event.target.value = ""; }} />
              <button type="button" className={button("secondary")} onClick={() => imagePicker.current?.click()}><ImagePlus aria-hidden="true" />{mark.image ? "Replace image" : "Choose image"}</button>
              <span className={subtle}>{imageName || "PNG with transparency works best."}</span>
            </div>}
            <Segmented label="Layout" value={mark.layout} onChange={(layout) => updateMark({ layout })}
              options={[["center", <><Square aria-hidden="true" />Centered</>], ["tile", <><LayoutGrid aria-hidden="true" />Tiled</>]]} />
            <div className="grid gap-3 sm:grid-cols-2">
              {mark.kind === "text"
                ? <RangeField label="Size" value={mark.size} min={12} max={160} unit=" pt" onChange={(size) => updateMark({ size })} />
                : <RangeField label="Width" value={mark.size} min={5} max={100} unit="%" onChange={(size) => updateMark({ size })} />}
              <RangeField label="Opacity" value={mark.opacity} min={5} max={100} unit="%" onChange={(opacity) => updateMark({ opacity })} />
              <RangeField label="Angle" value={mark.angle} min={-90} max={90} unit="°" onChange={(angle) => updateMark({ angle })} />
              {mark.kind === "text" && <ColorField label="Color" value={mark.color} onChange={(color) => updateMark({ color })} />}
            </div>
            {pagesField(mark.pages, (pages) => updateMark({ pages }))}
          </>}
        </fieldset>
      </Panel>
      <Panel>
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} disabled={Boolean(busy) || Boolean(previewError) || !selection.pages?.length} onClick={save}>
            {busy === "exporting" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />Download PDF</>}
          </button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          {previewError ? <Alert>{previewError}</Alert> : <p className={subtle}>{previewNote || "This is your page as it will be saved."}</p>}
          <PdfPager index={page} count={source.count} onChange={setPage} />
          <PdfCanvasPreview document={previewDocument} name={source.name} page={0} labelPage={page} />
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}
