"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { countText, isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { bodySize, layoutDocument, pageBlocks, semanticDocument } from "@/lib/pdf-html";
import type { Block, LayoutPage, StyledItem } from "@/lib/pdf-html";
import { Alert, button, cx, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { CopyButton, editorClass } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { usePdfRenderer } from "./pdf-preview";
import { downloadText } from "./workspace-panels";

type Mode = "clean" | "layout";
type Extracted = { pdf: PDFDocumentProxy; pages: Block[][]; words: number; empty: number };

async function extractClean(pdf: PDFDocumentProxy, onPage: (index: number) => void, cancelled: () => boolean) {
  const all: StyledItem[][] = [];
  for (let index = 0; index < pdf.numPages; index++) {
    if (cancelled()) return null;
    onPage(index);
    const page = await pdf.getPage(index + 1);
    await page.getOperatorList(); // loads fonts, so their names (and weight) are known
    const content = await page.getTextContent();
    const items: StyledItem[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str) continue;
      let bold = false;
      try { const font = page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName) as { name?: string; bold?: boolean } : null; bold = Boolean(font?.bold || /bold|black|heavy|semibold|demi/i.test(font?.name ?? "")); } catch { bold = false; }
      const [, , c, d, e, f] = item.transform;
      items.push({ str: item.str, x: e, y: f, width: item.width, size: Math.hypot(c, d) || item.height || 10, bold });
    }
    all.push(items);
    page.cleanup();
  }
  // One body size for the whole document keeps heading levels consistent across pages.
  const body = bodySize(all.flat());
  return all.map((items) => pageBlocks(items, body));
}

let measurer: CanvasRenderingContext2D | null = null;
async function extractLayout(pdf: PDFDocumentProxy, onPage: (index: number) => void, cancelled: () => boolean) {
  const { Util } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  measurer ??= document.createElement("canvas").getContext("2d");
  const pages: LayoutPage[] = [];
  for (let index = 0; index < pdf.numPages; index++) {
    if (cancelled()) return null;
    onPage(index);
    const page = await pdf.getPage(index + 1);
    const viewport = page.getViewport({ scale: 1 });
    const scale = 150 / 72;
    const canvas = document.createElement("canvas");
    const big = page.getViewport({ scale });
    canvas.width = Math.ceil(big.width); canvas.height = Math.ceil(big.height);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport: big }).promise;
    const image = canvas.toDataURL("image/jpeg", 0.82);
    canvas.width = 0;
    const content = await page.getTextContent();
    const items = content.items.flatMap((item) => {
      if (!("str" in item) || !item.str.trim()) return [];
      const [a, b, c, d, e, f] = Util.transform(viewport.transform, item.transform);
      if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a < 0) return []; // rotated text stays in the picture only
      const size = Math.abs(d) || 10;
      measurer!.font = size + "px sans-serif";
      const natural = measurer!.measureText(item.str).width || 1;
      return [{ str: item.str, left: e, top: f - size * 0.86, size, width: item.width, scale: item.width / natural }];
    });
    pages.push({ width: viewport.width, height: viewport.height, image, items });
    page.cleanup();
  }
  return pages;
}

export function PdfHtmlTool({ tool }: { tool: Extract<Tool, { kind: "pdf-html" }> }) {
  const [source, setSource] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [error, setError] = useState("");
  const pdf = usePdfRenderer(source?.bytes);
  const [mode, setMode] = useState<Mode>("clean");
  const [view, setView] = useState<"preview" | "code">("preview");
  const [clean, setClean] = useState<Extracted | null>(null);
  const [layout, setLayout] = useState<{ pdf: PDFDocumentProxy; pages: LayoutPage[] } | null>(null);
  const [progress, setProgress] = useState("");
  const job = useRef(0);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, onFiles: ([file]) => {
    if (!isPdfFile(file)) { setError("Choose a file in PDF format."); return; }
    setError("");
    void file.arrayBuffer().then((bytes) => setSource({ name: file.name, bytes }));
  } });

  useEffect(() => {
    if (!pdf) return;
    if (mode === "clean" && clean?.pdf === pdf) return;
    if (mode === "layout" && layout?.pdf === pdf) return;
    const ticket = ++job.current;
    const cancelled = () => job.current !== ticket;
    const report = (index: number) => { if (!cancelled()) setProgress((mode === "clean" ? "Reading" : "Rendering") + " page " + (index + 1) + " of " + pdf.numPages + "…"); };
    void (async () => {
      if (mode === "clean") {
        const pages = await extractClean(pdf, report, cancelled);
        if (!pages || cancelled()) return;
        const words = pages.flat().reduce((sum, block) => sum + countText(block.text).words, 0);
        setClean({ pdf, pages, words, empty: pages.filter((blocks) => !blocks.length).length });
      } else {
        const pages = await extractLayout(pdf, report, cancelled);
        if (!pages || cancelled()) return;
        setLayout({ pdf, pages });
      }
      setProgress("");
    })().catch(() => { if (!cancelled()) setError("This PDF could not be converted."); });
  }, [pdf, mode, clean, layout]);
  useEffect(() => () => { job.current++; }, []);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title="Drop a PDF to convert it to HTML" formats="Clean, readable HTML with headings, paragraphs, lists, and links, or a page-faithful version with selectable text." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const title = source.name.replace(/\.pdf$/i, "").trim() || "document";
  const html = mode === "clean" ? (clean?.pdf === pdf && clean ? semanticDocument(clean.pages, title) : null) : (layout?.pdf === pdf && layout ? layoutDocument(layout.pages, title) : null);
  const stats = clean?.pdf === pdf ? clean : null;
  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && <Alert>{error}</Alert>}
    {pdf === null && <Alert>This PDF could not be opened. It may be damaged or protected with a password.</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{source.name}</span>{pdf && <span className="text-sm font-normal text-muted">{pdf.numPages} {pdf.numPages === 1 ? "page" : "pages"}{stats ? " · " + stats.words.toLocaleString() + " words" : ""}</span>}</span>}>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        <CopyButton text={html} label="Copy HTML" />
        <button type="button" className={button("primary")} disabled={!html} onClick={() => html && downloadText(html, "text/html;charset=utf-8", title + ".html")}><Download aria-hidden="true" />Download .html</button>
      </PanelHeader>
      <div className="grid items-start gap-3 border-b border-line p-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Segmented label="Style" value={mode} options={[["clean", "Clean HTML"], ["layout", "Keep layout"]]} onChange={setMode} />
          <span className="text-[0.82rem] text-muted">{mode === "clean" ? "Reflows on any screen. Best for reusing the text on a website." : "Looks like the PDF, with selectable text. Larger file."}</span>
        </div>
        <Segmented label="Show" value={view} options={[["preview", "Preview"], ["code", "Code"]]} onChange={setView} />
      </div>
      {stats && mode === "clean" && stats.empty > 0 && <div className="border-b border-line p-4"><Alert>{stats.empty === pdf?.numPages ? "No text was found. This PDF may be a scan, so there’s no text layer to convert. Try Keep layout to keep the pictures." : stats.empty + " pages have no text (likely scanned images)."}</Alert></div>}
      {!html ? <p role="status" className="inline-flex items-center gap-2 p-4 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{progress || "Opening…"}</p>
        : view === "code" ? <textarea readOnly aria-label="HTML code" className={editorClass} value={html} />
        : <iframe title="HTML preview" sandbox="" srcDoc={html} className={cx("block h-[clamp(22rem,70svh,52rem)] w-full border-0", mode === "clean" ? "bg-white" : "bg-stage")} />}
      <p className={subtle + " border-t border-line px-4 py-3"}>{mode === "clean" ? "Headings come from larger or bold text, and lists from bullet or number markers. Check the result, since PDFs don’t store document structure." : "Each page is a picture at 150 DPI with invisible text over it, so you can search and copy."}</p>
    </Panel>
  </div>;
}
