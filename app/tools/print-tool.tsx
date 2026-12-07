"use client";

import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { FileUp, Printer } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { buildPrintDocument, paperSizes } from "@/lib/print-document";
import type { PrintOptions, SourceFormat } from "@/lib/print-document";
import { button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { editorClasses } from "./common";
import { useFileIntake } from "./file-intake";
import { WorkspacePanels } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "doc-pdf" }>["slug"];

const formatFor: Record<Slug, SourceFormat> = { "text-to-pdf": "text", "markdown-to-pdf": "markdown", "html-to-pdf": "html" };
const examples: Record<SourceFormat, string> = {
  text: "Meeting notes\n\nThe project starts on Monday. Bring the signed forms.\nQuestions go to the front desk.\n\nThank you!",
  markdown: "# Quarterly report\n\nRevenue grew **12%** this quarter.\n\n## Highlights\n\n- New office opened\n- Two products launched\n\n| Region | Sales |\n| --- | ---: |\n| North | 1,200 |\n| South | 950 |\n\n> Keep up the great work.\n\n```\nnpm run build\n```",
  html: "<!doctype html>\n<html>\n<head>\n<style>\n  .badge { background: #e0f2fe; padding: 2px 8px; border-radius: 999px; }\n</style>\n</head>\n<body>\n  <h1>Invoice <span class=\"badge\">#1024</span></h1>\n  <p>Thank you for your order.</p>\n  <table>\n    <tr><th>Item</th><th>Price</th></tr>\n    <tr><td>Design work</td><td>$400</td></tr>\n  </table>\n</body>\n</html>",
};
const isSourceFile = (file: File) => file.type.startsWith("text/") || /\.(txt|md|markdown|html?|log)$/i.test(file.name);

export function PrintTool({ tool }: { tool: Extract<Tool, { kind: "doc-pdf" }> }) {
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState("");
  const [options, setOptions] = useState<PrintOptions>({
    format: formatFor[tool.slug as Slug], title: "", paper: "A4", orientation: "portrait", margin: "normal", font: "sans", size: 11, pageNumbers: true,
  });
  const frame = useRef<HTMLIFrameElement>(null);
  // Scale the on-screen sheet down to fit the preview; printing ignores this.
  const [shortSide, longSide] = paperSizes[options.paper];
  const sheetPixels = ((options.orientation === "portrait" ? shortSide : longSide) / 25.4) * 96 + 32;
  const fit = useCallback(() => {
    const element = frame.current, root = element?.contentDocument?.documentElement;
    if (element && root) root.style.zoom = String(Math.min(1, element.clientWidth / sheetPixels));
  }, [sheetPixels]);
  const hasFrame = Boolean(source.trim());
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fit, hasFrame]);
  const set = <K extends keyof PrintOptions>(key: K, value: PrintOptions[K]) => setOptions((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({
    slug: tool.slug, accept: ".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html", allows: isSourceFile, onFiles: ([file]) => {
      void file.text().then((text) => {
        setSource(text);
        setFileName(file.name.replace(/\.[^.]+$/, ""));
        const detected: SourceFormat | null = /\.html?$/i.test(file.name) ? "html" : /\.(md|markdown)$/i.test(file.name) ? "markdown" : /\.txt$/i.test(file.name) ? "text" : null;
        if (detected) set("format", detected);
      });
    },
  });
  const deferred = useDeferredValue(source);
  const html = buildPrintDocument(deferred, options);
  const empty = !source.trim();

  const print = () => {
    const view = frame.current?.contentWindow;
    if (!view) return;
    // Browsers name the saved PDF after the page title, so use the document’s name while printing.
    const previous = window.document.title;
    window.document.title = options.title.trim() || fileName || "document";
    // Print events fire on the window being printed (the frame's), not on this page's window.
    view.addEventListener("afterprint", () => { window.document.title = previous; }, { once: true });
    view.focus();
    view.print();
  };

  const label = options.format === "html" ? "HTML" : options.format === "markdown" ? "Markdown" : "Text";
  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <WorkspacePanels phone="stack" inputLabel={label} resultLabel="Preview" ready={!empty} wideResult>
      <div className="grid gap-3">
        <Panel>
          <PanelHeader title={<label htmlFor="print-source">{label}</label>} as="div">
            {empty && <button type="button" className={linkButton} onClick={() => setSource(examples[options.format])}>Insert example</button>}
            <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open file</button>
          </PanelHeader>
          <textarea id="print-source" value={source} spellCheck={options.format !== "html"} onChange={(event) => setSource(event.target.value)} className={editorClasses({ font: options.format === "text" ? "font-sans text-[0.88rem]" : undefined })}
            placeholder={options.format === "html" ? "Paste HTML, or drop an .html file…" : options.format === "markdown" ? "# Title\n\nWrite or paste Markdown, or drop a .md file…" : "Type or paste text, or drop a .txt file…"} />
        </Panel>
        <Panel>
          <PanelHeader title="Page setup" />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Segmented label="Source" value={options.format} options={[["text", "Text"], ["markdown", "Markdown"], ["html", "HTML"]]} onChange={(value) => set("format", value)} /></div>
            {options.format !== "html" && <Field label="Title (optional)" className="sm:col-span-2"><input type="text" value={options.title} onChange={(event) => set("title", event.target.value)} placeholder="Shown at the top and used as the file name" /></Field>}
            <Field label="Paper"><select value={options.paper} onChange={(event) => set("paper", event.target.value as PrintOptions["paper"])}><option value="A4">A4</option><option value="Letter">Letter</option><option value="Legal">Legal</option></select></Field>
            <Field label="Orientation"><select value={options.orientation} onChange={(event) => set("orientation", event.target.value as PrintOptions["orientation"])}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></Field>
            <Field label="Margins"><select value={options.margin} onChange={(event) => set("margin", event.target.value as PrintOptions["margin"])}><option value="narrow">Narrow (12.7 mm)</option><option value="normal">Normal (20 mm)</option><option value="wide">Wide (30 mm)</option></select></Field>
            {options.format !== "html" && <>
              <Field label="Font"><select value={options.font} onChange={(event) => set("font", event.target.value as PrintOptions["font"])}><option value="sans">Sans serif</option><option value="serif">Serif</option><option value="mono">Monospace</option></select></Field>
              <Field label="Text size"><select value={options.size} onChange={(event) => set("size", Number(event.target.value))}>{[9, 10, 11, 12, 14, 16, 18].map((size) => <option key={size} value={size}>{size} pt</option>)}</select></Field>
            </>}
            <label className="inline-flex min-h-11 items-center gap-2 self-end text-sm font-semibold"><input type="checkbox" checked={options.pageNumbers} onChange={(event) => set("pageNumbers", event.target.checked)} />Page numbers</label>
          </div>
        </Panel>
      </div>
      <Panel>
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} disabled={empty} onClick={print}><Printer aria-hidden="true" />Save as PDF</button>
        </PanelHeader>
        {empty ? <p className="grid h-[clamp(20rem,60svh,46rem)] place-items-center bg-stage p-6 text-center text-sm text-muted">Your document preview appears here.</p>
          : <iframe ref={frame} title="Document preview" sandbox="allow-same-origin allow-modals" srcDoc={html} onLoad={fit} className="block h-[clamp(20rem,60svh,46rem)] w-full border-0 bg-stage" />}
        <p className={cx(subtle, "border-t border-line px-4 py-3")}>In the print window, choose <strong>Save as PDF</strong> as the destination. Your browser lays out the text, so every language, emoji, and font works. Page breaks are set when printing.</p>
      </Panel>
    </WorkspacePanels>
  </div>;
}
