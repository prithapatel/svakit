"use client";

import Link from "@/app/locale-link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PDFDocument, PDFObject } from "pdf-lib";
import { ChevronRight, Download, FileUp, LoaderCircle, Paperclip } from "lucide-react";
import { isPdfFile, toolPath } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { inspectPdf } from "@/lib/pdf-info";
import type { PdfFacts } from "@/lib/pdf-info";
import { analyzePdf, decodeStream, formatSize, openForInspection, treeEntries } from "@/lib/pdf-inspect";
import type { PdfAnalysis, TreeEntry } from "@/lib/pdf-inspect";
import { formatRanges } from "@/lib/pdf-pages";
import { Alert, Panel, PanelHeader, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { useTabs } from "./tabs";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "pdf-inspect" }>["slug"];
type Tab = "overview" | "fonts" | "colors" | "attachments" | "size" | "structure";
const tabIds: readonly Tab[] = ["overview", "fonts", "colors", "attachments", "size", "structure"];
type Opened = { name: string; size: number; doc: PDFDocument; facts: PdfFacts; analysis: PdfAnalysis };

const presets: Record<Slug, { tab: Tab; title: string; formats: string }> = {
  "pdf-attachments": { tab: "attachments", title: "Drop a PDF to find its attachments", formats: "Save files embedded in the document or attached to pages, one by one or all as a ZIP." },
  "pdf-fonts": { tab: "fonts", title: "Drop a PDF to list its fonts", formats: "Which fonts are used, on which pages, and whether they’re embedded or substituted." },
  "pdf-color-space": { tab: "colors", title: "Drop a PDF to check its colors", formats: "See whether pages and images use RGB, CMYK, grayscale, or spot colors before printing." },
  "pdf-structure": { tab: "structure", title: "Drop a PDF to browse its structure", formats: "Explore the object tree: catalog, pages, resources, and streams with their decoded contents." },
  "pdf-size-analyzer": { tab: "size", title: "Drop a PDF to see what makes it large", formats: "A byte-by-byte breakdown into images, fonts, page content, attachments, and overhead." },
};
const standardFonts = /^(Helvetica|Times|Courier|Symbol|ZapfDingbats|Arial|TimesNewRoman)/;
const pageList = (pages: number[]) => pages.length ? formatRanges(pages.map((page) => page - 1)) : "—";
const plural = (count: number, word: string) => count + " " + word + (count === 1 ? "" : "s");

export function PdfInspectTool({ tool }: { tool: Extract<Tool, { kind: "pdf-inspect" }> }) {
  const preset = presets[tool.slug as Slug];
  const job = useRef(0);
  const [file, setFile] = useState<Opened | null>(null);
  const [tab, setTab] = useState<Tab>(preset.tab);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");

  const choose = useCallback(async (picked: File) => {
    const ticket = ++job.current;
    setOpening(true);
    setError("");
    try {
      if (!isPdfFile(picked)) throw new Error("Choose a file in PDF format.");
      const bytes = new Uint8Array(await picked.arrayBuffer());
      const doc = await openForInspection(bytes);
      const [facts, analysis] = await Promise.all([inspectPdf(bytes, doc), analyzePdf(doc, bytes.length)]);
      if (job.current === ticket) setFile({ name: picked.name, size: bytes.length, doc, facts, analysis });
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be read.");
    } finally {
      if (job.current === ticket) setOpening(false);
    }
  }, []);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: opening, onFiles: ([picked]) => { void choose(picked); } });
  useEffect(() => () => { job.current++; }, []);
  // Keep the chosen tab visible in the scrollable tab row on phones, without moving the page.
  const tablist = useRef<HTMLDivElement>(null);
  const sections = useTabs(tabIds, tab, setTab);
  const loaded = Boolean(file);
  useEffect(() => {
    const row = tablist.current, active = row?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!row || !active) return;
    if (active.offsetLeft < row.scrollLeft || active.offsetLeft + active.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = active.offsetLeft - 8;
  }, [tab, loaded]);

  if (!file) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title={preset.title} formats={preset.formats}>
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const { facts, analysis } = file;
  const tabs: [Tab, string][] = [["overview", "Overview"], ["fonts", "Fonts (" + analysis.fonts.length + ")"], ["colors", "Colors"],
    ["attachments", "Attachments (" + analysis.attachments.length + ")"], ["size", "Size"], ["structure", "Structure"]];
  const base = file.name.replace(/\.pdf$/i, "").trim() || "document";

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && <Alert>{error}</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{file.name}</span>
        <span className="text-sm font-normal text-muted">PDF {facts.version} · {plural(facts.pages.length, "page")} · {formatSize(file.size)}</span></span>}>
        {opening && <LoaderCircle className="size-4 animate-spin text-muted" aria-label="Opening" />}
        <button type="button" className={linkButton} disabled={opening} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div ref={tablist} {...sections.list} aria-label="Report sections" className="relative flex gap-1 overflow-x-auto border-b border-line px-2 [scrollbar-width:none]">
        {tabs.map(([id, label]) => <button key={id} {...sections.tab(id)}
          className={cx("min-h-11 shrink-0 border-b-2 px-3 text-sm font-semibold whitespace-nowrap", tab === id ? "border-brand text-ink dark:border-accent" : "border-transparent text-muted hover:text-ink")}>{label}</button>)}
      </div>
      <div {...sections.panel} className="grid gap-4 p-4">
        {tab === "overview" && <Overview file={file} />}
        {tab === "fonts" && <Fonts analysis={analysis} />}
        {tab === "colors" && <Colors analysis={analysis} />}
        {tab === "attachments" && <Attachments analysis={analysis} base={base} />}
        {tab === "size" && <SizeReport analysis={analysis} pages={facts.pages.length} />}
        {tab === "structure" && <Structure doc={file.doc} />}
      </div>
    </Panel>
  </div>;
}

function Stats({ items }: { items: [string, ReactNode][] }) {
  return <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
    {items.map(([label, value]) => <div key={label} className="rounded-xl bg-surface-2 p-3.5"><dt className="text-sm text-muted">{label}</dt><dd className="text-lg font-bold [overflow-wrap:anywhere]">{value}</dd></div>)}
  </dl>;
}

function Table({ label, head, rows, numeric = [] }: { label: string; head: string[]; rows: ReactNode[][]; numeric?: number[] }) {
  return <div className="max-h-[60svh] overflow-auto rounded-xl border border-line" tabIndex={0} role="region" aria-label={label}>
    <table className="w-full border-collapse text-sm">
      <thead className="sticky top-0 bg-surface-2"><tr className="text-left">{head.map((cell, index) => <th key={cell} scope="col" className={cx("px-3 py-2 font-semibold whitespace-nowrap", numeric.includes(index) && "text-right")}>{cell}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-line">{row.map((cell, column) => <td key={column} className={cx("px-3 py-2 align-top", numeric.includes(column) ? "text-right tabular-nums whitespace-nowrap" : "[overflow-wrap:break-word]")}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

function Overview({ file }: { file: Opened }) {
  const { facts, analysis } = file;
  const sizes = new Map<string, number>();
  for (const page of facts.pages) { const label = (page.paper ?? Math.round(page.width) + " × " + Math.round(page.height) + " pt") + " " + page.orientation; sizes.set(label, (sizes.get(label) ?? 0) + 1); }
  const missing = analysis.fonts.filter((font) => !font.embedded).length;
  return <>
    <Stats items={[
      ["PDF version", facts.version], ["Pages", facts.pages.length], ["Page sizes", sizes.size === 1 ? [...sizes.keys()][0] : sizes.size + " different"], ["Objects", facts.objects.toLocaleString()],
      ["Encrypted", facts.encrypted ? "Yes" : "No"], ["Form fields", facts.formFields], ["JavaScript", facts.javascript ? "Found" : "None found"], ["Tagged (accessible)", facts.tagged ? "Yes" : "No"],
      ["Fast web view", facts.linearized ? "Yes" : "No"], ["Fonts", analysis.fonts.length + (missing ? " (" + missing + " not embedded)" : "")], ["Images", analysis.images.filter((image) => image.space !== "Transparency mask").length], ["Attachments", analysis.attachments.length],
    ]} />
    {facts.encrypted && <Alert>This PDF is protected. Its structure can be read, but text, images, and attachments may be encrypted and show as unreadable.</Alert>}
  </>;
}

function Fonts({ analysis }: { analysis: PdfAnalysis }) {
  const { fonts } = analysis;
  if (!fonts.length) return <p className="text-sm text-muted">No fonts found. The pages may contain only images, such as a scan.</p>;
  const missing = fonts.filter((font) => !font.embedded);
  const risky = missing.filter((font) => !standardFonts.test(font.name));
  const report = ["Font\tType\tEmbedded\tSubset\tEncoding\tPages", ...fonts.map((font) => [font.name, font.type, font.embedded ? "Yes" : "No", font.subset ? "Yes" : "No", font.encoding, pageList(font.pages)].join("\t"))].join("\n");
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="text-sm"><strong>{plural(fonts.length, "font")}</strong> · {fonts.length - missing.length} embedded{missing.length ? " · " + missing.length + " not embedded" : ""}</p>
      <CopyButton text={report} label="Copy table" />
    </div>
    {risky.length > 0 ? <Alert>{risky.map((font) => font.name).join(", ")} {risky.length === 1 ? "isn’t" : "aren’t"} embedded. Other computers will substitute a similar font, so text may look different or reflow.</Alert>
      : missing.length > 0 ? <Alert tone="success">The fonts that aren’t embedded are standard PDF fonts, which every viewer provides.</Alert>
      : <Alert tone="success">Every font is embedded, so the text looks the same everywhere.</Alert>}
    <Table label="Fonts" head={["Font", "Type", "Embedded", "Subset", "Encoding", "Pages"]} rows={fonts.map((font) => [
      <strong key="n">{font.name}</strong>, font.type,
      font.embedded ? <span key="e" className="font-semibold text-success">Yes{font.bytes ? " · " + formatSize(font.bytes) : ""}</span> : <span key="e" className="text-muted">No{standardFonts.test(font.name) ? " (standard)" : ""}</span>,
      font.subset ? "Yes" : "No", font.encoding, pageList(font.pages),
    ])} />
    <p className={subtle}>A subset contains only the characters used, which keeps the file small but makes the text harder to edit.</p>
  </>;
}

function Colors({ analysis }: { analysis: PdfAnalysis }) {
  const models = new Set([...analysis.contentColors.map((use) => use.model), ...analysis.imageSpaces.map((use) => use.space).map((space) => /CMYK/.test(space) ? "CMYK" : /RGB|Lab/.test(space) ? "RGB" : /Gray|mask/i.test(space) ? "Gray" : /^(Separation|DeviceN)/.test(space) ? "Spot" : "Other")]);
  const verdict = !models.size ? "No color operators or images were found."
    : models.has("RGB") && models.has("CMYK") ? "This PDF mixes RGB and CMYK. Printers convert RGB to CMYK, so bright RGB colors may print duller."
    : models.has("RGB") ? "This PDF uses RGB, which is right for screens. A print shop may ask for CMYK."
    : models.has("CMYK") ? "This PDF uses CMYK" + (models.has("Spot") ? " and spot colors" : "") + ", ready for professional printing."
    : models.has("Gray") && models.size === 1 ? "This PDF is grayscale only." : "This PDF uses " + [...models].join(", ") + " colors.";
  return <>
    <Alert tone="success">{verdict}</Alert>
    <section className="grid gap-2">
      <h3 className="font-semibold">Page content</h3>
      {analysis.contentColors.length ? <Table label="Colors in page content" head={["Color model", "Pages"]} rows={analysis.contentColors.map((use) => [<strong key="m">{use.model}</strong>, pageList(use.pages)])} />
        : <p className="text-sm text-muted">The text and drawings don’t set a color, so they use the default black.</p>}
    </section>
    <section className="grid gap-2">
      <h3 className="font-semibold">Images</h3>
      {analysis.imageSpaces.length ? <Table label="Image color spaces" head={["Color space", "Images"]} numeric={[1]} rows={analysis.imageSpaces.map((use) => [<strong key="s">{use.space}</strong>, use.count])} />
        : <p className="text-sm text-muted">No images.</p>}
    </section>
    <p className={subtle}>Page content colors come from the drawing commands on each page; image color spaces are read from each image.</p>
  </>;
}

function Attachments({ analysis, base }: { analysis: PdfAnalysis; base: string }) {
  const { attachments } = analysis;
  const readable = attachments.filter((item) => item.data);
  const save = (item: PdfAnalysis["attachments"][number]) => { if (item.data) downloadBlob(new Blob([new Uint8Array(item.data)], { type: item.mime || "application/octet-stream" }), item.name.split(/[\\/]/).pop() || "attachment"); };
  const saveAll = async () => {
    const { zipSync } = await import("fflate");
    const entries: Record<string, Uint8Array> = {};
    for (const item of readable) {
      let fileName = item.name.split(/[\\/]/).pop() || "attachment";
      for (let copy = 2; entries[fileName]; copy++) fileName = fileName.replace(/(\.[^.]*)?$/, (ext) => " (" + copy + ")" + ext);
      entries[fileName] = item.data!;
    }
    downloadBlob(new Blob([new Uint8Array(zipSync(entries))], { type: "application/zip" }), base + "-attachments.zip");
  };
  if (!attachments.length) return <p className="text-sm text-muted">This PDF has no attachments.</p>;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="text-sm"><strong>{plural(attachments.length, "attachment")}</strong> · {formatSize(attachments.reduce((sum, item) => sum + item.size, 0))}</p>
      {readable.length > 1 && <button type="button" className={button("primary")} onClick={() => { void saveAll(); }}><Download aria-hidden="true" />Save all as ZIP</button>}
    </div>
    <ul className="grid gap-2">
      {attachments.map((item, index) => <li key={index} className="flex items-center gap-3 rounded-xl border border-line p-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted"><Paperclip className="size-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <strong className="block [overflow-wrap:anywhere]">{item.name}</strong>
          <span className="block text-sm text-muted">{[item.mime, formatSize(item.size), item.where === "Document" ? "" : item.where, item.description].filter(Boolean).join(" · ")}</span>
        </span>
        {item.data ? <button type="button" className={button("secondary")} onClick={() => save(item)}><Download aria-hidden="true" /><span className="max-sm:sr-only">Save</span></button>
          : <span className="text-sm text-muted">Can’t be read</span>}
      </li>)}
    </ul>
    <p className={subtle}>Attachments can contain anything. Only open files you trust.</p>
  </>;
}

const barColors: Record<string, string> = { images: "bg-sky-500", fonts: "bg-violet-500", content: "bg-emerald-500", attachments: "bg-amber-500", metadata: "bg-pink-500", other: "bg-slate-400", overhead: "bg-slate-300 dark:bg-slate-600" };

function SizeReport({ analysis, pages }: { analysis: PdfAnalysis; pages: number }) {
  const { total, categories } = analysis.size;
  const percent = (bytes: number) => total ? Math.round((bytes / total) * 1000) / 10 : 0;
  const top = categories[0];
  const imageShare = percent(categories.find((category) => category.key === "images")?.bytes ?? 0);
  const fontRows = analysis.fonts.filter((font) => font.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  return <>
    <div>
      <p className="text-3xl font-extrabold tracking-tight">{formatSize(total)}</p>
      <p className="text-sm text-muted">{plural(pages, "page")} · about {formatSize(Math.round(total / Math.max(1, pages)))} per page</p>
    </div>
    <div className="flex h-4 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={categories.map((category) => category.label + " " + percent(category.bytes) + "%").join(", ")}>
      {categories.map((category) => <span key={category.key} className={barColors[category.key]} style={{ width: percent(category.bytes) + "%" }} />)}
    </div>
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {categories.map((category) => <li key={category.key} className="flex items-center gap-2.5 rounded-lg bg-surface-2 px-3 py-2 text-sm">
        <span className={cx("size-3 shrink-0 rounded-sm", barColors[category.key])} aria-hidden="true" />
        <span className="flex-1 font-semibold">{category.label}{category.count ? " (" + category.count + ")" : ""}</span>
        <span className="tabular-nums">{formatSize(category.bytes)}</span><span className="w-12 text-right text-muted tabular-nums">{percent(category.bytes)}%</span>
      </li>)}
    </ul>
    {top && imageShare >= 40 && <Alert tone="success">Images make up {imageShare}% of this file. <Link className="font-semibold underline underline-offset-4" href={toolPath("pdf-compress")}>Compress PDF</Link> can make them smaller.</Alert>}
    {analysis.images.length > 0 && <section className="grid gap-2">
      <h3 className="font-semibold">Largest images</h3>
      <Table label="Largest images" head={["Image", "Pixels", "Encoding", "Color", "Pages", "Size"]} numeric={[5]} rows={analysis.images.slice(0, 20).map((image, index) => [
        "#" + (index + 1), image.width + " × " + image.height, image.filter, image.space, pageList(image.pages), formatSize(image.bytes)])} />
    </section>}
    {fontRows.length > 0 && <section className="grid gap-2">
      <h3 className="font-semibold">Embedded fonts</h3>
      <Table label="Embedded font sizes" head={["Font", "Type", "Size"]} numeric={[2]} rows={fontRows.map((font) => [font.name, font.type + (font.subset ? " subset" : ""), formatSize(font.bytes)])} />
    </section>}
    <p className={subtle}>Sizes are as stored in the file, after compression. Overhead covers the page tree, cross-reference table, and small objects.</p>
  </>;
}

function Structure({ doc }: { doc: PDFDocument }) {
  const [root, setRoot] = useState<TreeEntry[] | null>(null);
  useEffect(() => {
    let active = true;
    void treeEntries(doc.context, doc.context.trailerInfo.Root ? doc.context.obj({ Root: doc.context.trailerInfo.Root, ...(doc.context.trailerInfo.Info ? { Info: doc.context.trailerInfo.Info } : {}) }) : doc.catalog)
      .then((entries) => { if (active) setRoot(entries); });
    return () => { active = false; };
  }, [doc]);
  if (!root) return <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading structure…</p>;
  return <>
    <p className="text-sm text-muted">Trailer · {doc.context.enumerateIndirectObjects().length.toLocaleString()} objects. Expand an entry to look inside; references show their object number.</p>
    <ul className="overflow-x-auto rounded-xl border border-line p-2 font-mono text-[0.82rem]">
      {root.map((entry) => <TreeNode key={entry.key} entry={entry} doc={doc} ancestors={[]} startOpen={entry.key === "/Root"} />)}
    </ul>
  </>;
}

function TreeNode({ entry, doc, ancestors, startOpen = false }: { entry: TreeEntry; doc: PDFDocument; ancestors: string[]; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [children, setChildren] = useState<TreeEntry[] | null>(null);
  const [contents, setContents] = useState<string | null>(null);
  const cycle = Boolean(entry.ref && ancestors.includes(entry.ref));
  const expandable = Boolean(entry.children) && !cycle;
  const target = entry.children;
  useEffect(() => {
    if (!open || !target || children) return;
    let active = true;
    void treeEntries(doc.context, target).then((list) => { if (active) setChildren(list); });
    return () => { active = false; };
  }, [open, target, children, doc]);
  const showStream = async () => {
    const lib = await import("pdf-lib");
    const data = decodeStream(lib, target as PDFObject);
    if (!data) { setContents("This stream uses an image codec, so it can’t be shown as text."); return; }
    const text = new TextDecoder("latin1").decode(data.subarray(0, 20000));
    const binary = /[\x00-\x08\x0e-\x1f]/.test(text.slice(0, 2000));
    setContents(binary ? "Binary data, " + formatSize(data.length) + " decoded." : text + (data.length > 20000 ? "\n… " + formatSize(data.length - 20000) + " more" : ""));
  };
  return <li>
    <div className="flex min-h-8 items-start gap-1">
      {expandable ? <button type="button" aria-expanded={open} aria-label={(open ? "Collapse " : "Expand ") + entry.key} onClick={() => setOpen(!open)}
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2"><ChevronRight className={cx("size-4 transition-transform", open && "rotate-90")} aria-hidden="true" /></button>
        : <span className="size-7 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 py-1 [overflow-wrap:anywhere]">
        <span className="font-semibold text-ink">{entry.key}</span>{" "}
        {entry.ref && <span className="text-brand dark:text-accent">{entry.ref}</span>}{" "}
        <span className="text-muted">{entry.type}</span>{" "}
        <span>{entry.summary}</span>
        {cycle && <span className="text-muted"> (shown above)</span>}
      </span>
    </div>
    {open && expandable && <ul className="ml-3.5 border-l border-line pl-2">
      {entry.type === "Stream" && <li className="py-1 pl-8">
        {contents === null ? <button type="button" className={linkButton} onClick={() => { void showStream(); }}>Show decoded contents</button>
          : <pre {...scrollRegion("Decoded contents")} className="max-h-72 overflow-auto rounded-lg bg-surface-2 p-2 whitespace-pre-wrap">{contents}</pre>}
      </li>}
      {children ? children.map((child) => <TreeNode key={child.key} entry={child} doc={doc} ancestors={entry.ref ? [...ancestors, entry.ref] : ancestors} />)
        : <li className="py-1 pl-8 text-muted">Loading…</li>}
    </ul>}
  </li>;
}
