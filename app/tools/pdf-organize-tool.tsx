"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ArrowDown10, ArrowDownToLine, ArrowUpToLine, CopyPlus, Download, FilePlus2, FileStack, FileUp, LoaderCircle, PenLine, RotateCcw, RotateCw, Trash2, Undo2 } from "lucide-react";
import { isImageFile, isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { openPdf } from "@/lib/pdf-pages";
import { buildOrganizedPdf, deletePages, duplicatePages, fromSource, insertBlank, movePages, moveTo, rangeBetween, reversePages, rotatePages } from "@/lib/pdf-organize";
import type { OrganizedPage } from "@/lib/pdf-organize";
import { appendToDocument, buildStudioPdf, fitsStandardFont, lineHeight } from "@/lib/pdf-annotate";
import type { Annotation } from "@/lib/pdf-annotate";
import { measureText, PageEditor } from "./page-editor";
import type { EditorTool } from "./page-editor";
import { Alert, button, cx, linkButton, Panel, PanelHeader } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PageGrid } from "./page-grid";
import { usePdfRenderer } from "./pdf-preview";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "pdf-organize" }>["slug"];
type Source = { name: string; bytes: ArrayBuffer; count: number };
type Preset = { title: string; formats: string; tip: string; suffix: string; studio?: boolean; edit?: EditorTool };

const presets: Record<Slug, Preset> = {
  "pdf-studio": { title: "Drop PDFs or images to start", formats: "Organize pages, combine files, and annotate or sign any page. Everything stays on this device.", tip: "Double-click a page to annotate or sign it. Drag to reorder.", suffix: "-edited", studio: true },
  "pdf-editor": { title: "Drop a PDF to edit it", formats: "Add text, cover content with white-out, draw, insert images, and sign, page by page.", tip: "Double-click a page to edit it.", suffix: "-edited", studio: true, edit: "text" },
  "pdf-annotate": { title: "Drop a PDF to annotate it", formats: "Highlight, underline, strike through, draw shapes and arrows, and add notes.", tip: "Double-click a page to annotate it.", suffix: "-annotated", studio: true, edit: "highlight" },
  "pdf-sign": { title: "Drop a PDF to sign it", formats: "Draw, type, or upload your signature and place it on any page.", tip: "Double-click a page to sign it.", suffix: "-signed", studio: true, edit: "signature" },
  "pdf-organizer": { title: "Drop a PDF to organize its pages", formats: "Rotate, duplicate, delete, reorder, and add blank pages, then save a new PDF.", tip: "Click pages to select them. Shift-click selects a range. Drag to reorder.", suffix: "-organized" },
  "pdf-delete-pages": { title: "Drop a PDF to delete pages", formats: "Select the pages you don’t need, delete them, and save the rest.", tip: "Select pages (Shift-click for a range), then press Delete.", suffix: "-edited" },
  "pdf-duplicate": { title: "Drop a PDF to duplicate pages", formats: "Each copy is placed right after its original.", tip: "Select pages, then choose Duplicate or press Ctrl+D.", suffix: "-duplicated" },
  "pdf-reverse": { title: "Drop a PDF to reverse its pages", formats: "The page order is flipped as soon as the file opens. Check it, then download.", tip: "Pages are reversed. Select some pages first to reverse only those.", suffix: "-reversed" },
};

export function PdfOrganizeTool({ tool }: { tool: Extract<Tool, { kind: "pdf-organize" }> }) {
  const slug: Slug = tool.slug;
  const preset = presets[slug];
  const job = useRef(0);
  const [source, setSource] = useState<Source | null>(null);
  const [pages, setPages] = useState<OrganizedPage[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [history, setHistory] = useState<OrganizedPage[][]>([]);
  const [busy, setBusy] = useState<"opening" | "exporting" | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const document = usePdfRenderer(source?.bytes);
  const [notes, setNotes] = useState<Record<number, Annotation[]>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const adder = useRef<HTMLInputElement>(null);

  const choose = useCallback(async (file: File) => {
    const ticket = ++job.current;
    setBusy("opening");
    setError("");
    try {
      if (!isPdfFile(file) && !(preset.studio && isImageFile(file))) throw new Error(preset.studio ? "Choose a PDF or an image." : "Choose a file in PDF format.");
      let bytes = await file.arrayBuffer();
      if (!isPdfFile(file)) bytes = (await appendToDocument(null, await asAddition(file))).bytes.slice().buffer;
      const pdf = await openPdf(bytes);
      if (job.current !== ticket) return;
      const initial = fromSource(pdf.getPageCount());
      setSource({ name: isPdfFile(file) ? file.name : file.name.replace(/\.[^.]+$/, "") + ".pdf", bytes, count: pdf.getPageCount() });
      setNotes({});
      setEditing(preset.edit ? 0 : null);
      setPages(slug === "pdf-reverse" ? reversePages(initial, new Set()) : initial);
      setSelected(new Set());
      setHistory([]);
      setStatus(slug === "pdf-reverse" ? "Page order reversed." : "Opened " + file.name + ".");
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be opened.");
    } finally {
      if (job.current === ticket) setBusy(null);
    }
  }, [slug, preset.studio, preset.edit]);
  const intake = useFileIntake({ slug, accept: preset.studio ? "application/pdf,.pdf,image/png,image/jpeg,image/webp" : "application/pdf,.pdf", allows: preset.studio ? acceptsStudio : isPdfFile, disabled: Boolean(busy), onFiles: ([file]) => { void choose(file); } });
  useEffect(() => () => { job.current++; }, []);

  const apply = (next: OrganizedPage[], message: string, nextSelection?: Set<number>) => {
    setHistory((past) => [...past.slice(-49), pages]);
    setPages(next);
    if (nextSelection) setSelected(nextSelection);
    setStatus(message);
  };
  const count = selected.size;
  const plural = (n: number) => n + (n === 1 ? " page" : " pages");
  const actions = {
    rotate: (angle: number) => count && apply(rotatePages(pages, selected, angle), "Rotated " + plural(count) + "."),
    duplicate: () => {
      if (!count) return;
      const result = duplicatePages(pages, selected);
      apply(result.pages, "Duplicated " + plural(count) + ".", new Set(result.copies));
    },
    remove: () => {
      if (!count) return;
      if (count >= pages.length) { setStatus("Keep at least one page."); return; }
      apply(deletePages(pages, selected), "Deleted " + plural(count) + ".", new Set());
    },
    move: (to: "start" | "end") => count && apply(movePages(pages, selected, to), "Moved " + plural(count) + " to the " + to + "."),
    reverse: () => apply(reversePages(pages, selected), count ? "Reversed the order of " + plural(count) + "." : "Reversed all pages."),
    blank: () => {
      const result = insertBlank(pages, selected);
      apply(result.pages, "Added a blank page.", new Set([result.blank]));
    },
    undo: () => {
      const previous = history.at(-1);
      if (!previous) return;
      setHistory(history.slice(0, -1));
      setPages(previous);
      setSelected(new Set([...selected].filter((id) => previous.some((page) => page.id === id))));
      setStatus("Undid the last change.");
    },
  };
  const select = (id: number, extend: boolean) => {
    const next = new Set(selected);
    if (extend && anchor !== null) for (const value of rangeBetween(pages, anchor, id)) next.add(value);
    else if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
    setAnchor(id);
  };
  const selectWhere = (keep: (index: number) => boolean) => setSelected(new Set(pages.filter((_, index) => keep(index)).map((page) => page.id)));
  const shortcuts = (event: KeyboardEvent) => {
    const command = event.ctrlKey || event.metaKey;
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); actions.remove(); }
    else if (command && event.key.toLowerCase() === "d") { event.preventDefault(); actions.duplicate(); }
    else if (command && event.key.toLowerCase() === "a") { event.preventDefault(); selectWhere(() => true); }
    else if (command && event.key.toLowerCase() === "z") { event.preventDefault(); actions.undo(); }
    else if (event.key === "Escape") setSelected(new Set());
  };

  const save = async () => {
    if (!source || busy || !pages.length) return;
    const ticket = ++job.current;
    setBusy("exporting");
    setError("");
    try {
      const bytes = preset.studio ? await buildStudioPdf({ bytes: new Uint8Array(source.bytes), pages, notes: await withTextImages(notes) }) : await buildOrganizedPdf(source.bytes, pages);
      if (job.current !== ticket) return;
      downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), (source.name.replace(/\.pdf$/i, "").trim() || "document") + preset.suffix + ".pdf");
      setStatus("Download started.");
    } catch {
      if (job.current === ticket) setError("The PDF could not be saved. Try another copy of the file.");
    } finally {
      if (job.current === ticket) setBusy(null);
    }
  };

  const openEditor = (id?: number) => {
    const target = id ?? pages.find((page) => selected.has(page.id))?.id;
    const position = target === undefined ? 0 : Math.max(0, pages.findIndex((page) => page.id === target));
    setEditing(position);
  };
  const addFiles = async (files: File[]) => {
    if (!source) return;
    setBusy("opening"); setError("");
    try {
      let bytes: Uint8Array = new Uint8Array(source.bytes);
      const added: OrganizedPage[] = [];
      for (const file of files) {
        if (!acceptsStudio(file)) continue;
        const result = await appendToDocument(bytes, await asAddition(file));
        bytes = result.bytes;
        added.push(...fromSource(result.added).map((page, offset) => ({ ...page, source: result.first + offset })));
      }
      if (!added.length) { setError("Choose PDFs or images."); return; }
      setSource({ ...source, bytes: bytes.slice().buffer, count: source.count + added.length });
      apply([...pages, ...added], "Added " + plural(added.length) + ".", new Set(added.map((page) => page.id)));
    } catch (cause) {
      setError(cause instanceof Error && /encrypt/i.test(cause.message) ? "One of the PDFs is protected. Unlock it first." : "A file could not be added. Try another copy.");
    } finally { setBusy(null); }
  };

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title={preset.title} formats={preset.formats}>
      {busy && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening PDF…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const primaryDelete = slug === "pdf-delete-pages";
  const primaryDuplicate = slug === "pdf-duplicate";
  const noteCount = (id: number) => notes[id]?.length ?? 0;
  const adderInput = <input ref={adder} type="file" multiple accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1}
    onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void addFiles(files); }} />;
  const downloadButton = <button type="button" className={button("primary")} disabled={Boolean(busy) || !pages.length} onClick={save}>
    {busy === "exporting" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />Download PDF</>}
  </button>;
  if (editing !== null && pages[editing]) return <div {...intake.dropTarget}>
    {intake.input}{adderInput}
    {error && <Alert className="mb-3">{error}</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{source.name}</span><span className="text-sm font-normal text-muted">{plural(pages.length)}</span></span>}>
        <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        {downloadButton}
      </PanelHeader>
      <PageEditor document={document} pages={pages} index={editing} notes={notes} initialTool={preset.edit ?? "select"}
        onNotes={(id, list) => setNotes((current) => ({ ...current, [id]: list }))} onIndex={setEditing} onClose={() => setEditing(null)} />
    </Panel>
  </div>;

  return <div {...intake.dropTarget}>
    {intake.input}{preset.studio && adderInput}
    {error && <Alert className="mb-3">{error}</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{source.name}</span><span className="text-sm font-normal text-muted">{plural(source.count)} → {plural(pages.length)}</span></span>}>
        <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        <button type="button" className={button("primary")} disabled={Boolean(busy) || !pages.length} onClick={save}>
          {busy === "exporting" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />Download PDF</>}
        </button>
      </PanelHeader>
      <div className="sticky top-14 z-10 grid gap-2 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur lg:top-0">
        <div role="toolbar" aria-label="Page actions" className="flex flex-wrap items-center gap-1.5 max-sm:-mx-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-4 max-sm:pb-1">
          {preset.studio && <>
            <button type="button" className={button("primary")} disabled={!pages.length} onClick={() => openEditor()}><PenLine aria-hidden="true" /><span className="max-sm:sr-only">{count ? "Edit page" : "Edit pages"}</span></button>
            <button type="button" className={button("secondary")} disabled={Boolean(busy)} onClick={() => adder.current?.click()}><FileStack aria-hidden="true" /><span className="max-sm:sr-only">Add PDFs or images</span></button>
          </>}
          <span className="mr-1 shrink-0 text-sm font-semibold tabular-nums">{count ? count + " selected" : "No pages selected"}</span>
          <button type="button" className={button(primaryDelete ? "primary" : "secondary")} disabled={!count} onClick={actions.remove}><Trash2 aria-hidden="true" /><span className="max-sm:sr-only">Delete</span></button>
          <button type="button" className={button(primaryDuplicate ? "primary" : "secondary")} disabled={!count} onClick={actions.duplicate}><CopyPlus aria-hidden="true" /><span className="max-sm:sr-only">Duplicate</span></button>
          <button type="button" className={button("secondary")} disabled={!count} onClick={() => actions.rotate(-90)} aria-label="Rotate left"><RotateCcw aria-hidden="true" /><span className="max-sm:sr-only">Rotate left</span></button>
          <button type="button" className={button("secondary")} disabled={!count} onClick={() => actions.rotate(90)} aria-label="Rotate right"><RotateCw aria-hidden="true" /><span className="max-sm:sr-only">Rotate right</span></button>
          <button type="button" className={button("secondary")} disabled={!count} onClick={() => actions.move("start")}><ArrowUpToLine aria-hidden="true" /><span className="max-sm:sr-only">To start</span></button>
          <button type="button" className={button("secondary")} disabled={!count} onClick={() => actions.move("end")}><ArrowDownToLine aria-hidden="true" /><span className="max-sm:sr-only">To end</span></button>
          <button type="button" className={button(slug === "pdf-reverse" ? "primary" : "secondary")} onClick={actions.reverse}><ArrowDown10 aria-hidden="true" /><span className="max-sm:sr-only">{count ? "Reverse selected" : "Reverse all"}</span></button>
          <button type="button" className={button("secondary")} onClick={actions.blank}><FilePlus2 aria-hidden="true" /><span className="max-sm:sr-only">Blank page</span></button>
          <button type="button" className={button("ghost")} disabled={!history.length} onClick={actions.undo}><Undo2 aria-hidden="true" /><span className="max-sm:sr-only">Undo</span></button>
        </div>
        <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-sm">
          <span className="text-muted">Select:</span>
          <button type="button" className={linkButton} onClick={() => selectWhere(() => true)}>All</button>
          <button type="button" className={linkButton} onClick={() => setSelected(new Set())}>None</button>
          <button type="button" className={linkButton} onClick={() => selectWhere((index) => index % 2 === 0)}>Odd</button>
          <button type="button" className={linkButton} onClick={() => selectWhere((index) => index % 2 === 1)}>Even</button>
          <span className="ml-auto text-muted max-md:hidden" aria-hidden="true">{preset.tip}</span>
        </div>
      </div>
      <div className="p-4" onKeyDown={shortcuts}>
        <p role="status" className="sr-only">{status}</p>
        <PageGrid document={document} label="Pages in output order" selected={selected} onSelect={select} onOpen={preset.studio ? (id) => openEditor(id) : undefined}
          onMove={(id, target) => apply(moveTo(pages, id, target), "Moved a page to position " + (target + 1) + ".")}
          pages={pages.map((page) => ({ ...page, label: (page.source === null ? "Blank" : "Page " + (page.source + 1)) + (noteCount(page.id) ? " · " + noteCount(page.id) + (noteCount(page.id) === 1 ? " note" : " notes") : "") }))} />
        <p className={cx("mt-3 text-[0.82rem] text-muted")}>Shortcuts: Delete removes, Ctrl+D duplicates, Ctrl+A selects all, Ctrl+Z undoes, Alt+arrow keys move the focused page.</p>
      </div>
    </Panel>
  </div>;
}

const acceptsStudio = (file: File) => isPdfFile(file) || isImageFile(file);

async function asAddition(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isPdfFile(file)) return { bytes, type: "pdf" as const };
  if (file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name)) return { bytes, type: "jpg" as const };
  if (file.type === "image/png" || /\.png$/i.test(file.name)) return { bytes, type: "png" as const };
  // Other formats (WebP, GIF, ...) are converted to PNG first.
  const bitmap = await createImageBitmap(file);
  const canvas = Object.assign(window.document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This image could not be read.");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "png" as const };
}

/** Lines the standard PDF font can't show (for example Hindi or Chinese) are rendered by the browser as sharp images; the rest stay real text. */
async function withTextImages(notes: Record<number, Annotation[]>) {
  const render = async (line: string, size: number, color: string) => {
    const factor = 4, width = measureText(line, size) + 2, height = size * lineHeight;
    const canvas = Object.assign(window.document.createElement("canvas"), { width: Math.ceil(width * factor), height: Math.ceil(height * factor) });
    const context = canvas.getContext("2d")!;
    context.scale(factor, factor);
    context.font = size + "px Helvetica, Arial, sans-serif";
    context.fillStyle = color; context.textBaseline = "top";
    context.fillText(line, 0, (height - size) / 2);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return blob ? { png: new Uint8Array(await blob.arrayBuffer()), width } : null;
  };
  const result: Record<number, Annotation[]> = {};
  for (const [id, list] of Object.entries(notes)) {
    result[Number(id)] = await Promise.all(list.map(async (note) => {
      if (note.kind !== "text" || fitsStandardFont(note.text)) return note;
      const images = await Promise.all(note.text.split(/\r?\n/).map((line) => line && !fitsStandardFont(line) ? render(line, note.size, note.color) : null));
      return { ...note, images };
    }));
  }
  return result;
}
