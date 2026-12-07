"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, LoaderCircle, Printer } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { buildSlidesDocument } from "@/lib/pptx-render";
import type { ParsedDeck } from "@/lib/pptx-render";
import { Alert, button, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PrintFrame, printBasics } from "./print-frame";
import type { PrintFrameHandle } from "./print-frame";

type Slug = Extract<Tool, { kind: "office-pdf" }>["slug"];
type Result = { name: string; html: string; pages: number; deck?: ParsedDeck; hasNotes?: boolean };

const presets: Record<Slug, { title: string; formats: string; accept: string; extension: RegExp; old: RegExp; unit: [string, string] }> = {
  "docx-to-pdf": { title: "Drop a Word document", formats: "Text, tables, images, headers, and page size are kept. Choose Save as PDF in the print window.", accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document", extension: /\.docx$/i, old: /\.(doc|rtf|odt)$/i, unit: ["page", "pages"] },
  "pptx-to-pdf": { title: "Drop a PowerPoint presentation", formats: "One slide per page with text, shapes, images, tables, and charts. Choose Save as PDF in the print window.", accept: ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation", extension: /\.pptx$/i, old: /\.(ppt|pps|odp|key)$/i, unit: ["slide", "slides"] },
};

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Renders a .docx with docx-preview and wraps it so printing uses the document’s own page size and margins on every page. */
async function renderDocx(bytes: ArrayBuffer, title: string) {
  const { renderAsync } = await import("docx-preview");
  const container = document.createElement("div");
  await renderAsync(bytes, container, undefined, { className: "docx", inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true, renderHeaders: true, renderFooters: true, useBase64URL: true, renderChanges: false, experimental: false });
  const sections = [...container.querySelectorAll<HTMLElement>("section.docx")];
  if (!sections.length) throw new Error("This document looks empty.");
  const first = sections[0].style;
  const size = (value: string, fallback: string) => value && value !== "auto" ? value : fallback;
  const page = "@page{size:" + size(first.width, "8.27in") + " " + size(first.minHeight, "11.69in") + ";margin:" + [first.paddingTop, first.paddingRight, first.paddingBottom, first.paddingLeft].map((value) => size(value, "1in")).join(" ") + "}";
  const print = "@media print{.docx-wrapper{background:none!important;padding:0!important;display:block!important}.docx-wrapper>section.docx{box-shadow:none!important;margin:0!important;padding:0!important;width:auto!important;min-height:0!important;break-after:page}.docx-wrapper>section.docx:last-child{break-after:auto}}";
  const html = "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:\"><title>" + escape(title) + "</title><style>" + printBasics + page + print + "body{margin:0}@media screen{html{background:gray}}</style></head><body>" + container.innerHTML + "</body></html>";
  return { html, pages: sections.length };
}

export function OfficeTool({ tool }: { tool: Extract<Tool, { kind: "office-pdf" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const job = useRef(0);
  const frame = useRef<PrintFrameHandle>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState(false);

  const choose = useCallback(async (file: File) => {
    const ticket = ++job.current;
    setBusy(true); setError("");
    try {
      if (preset.old.test(file.name)) throw new Error("This is an older format. Open it in Word or PowerPoint (or LibreOffice) and save it as ." + (slug === "docx-to-pdf" ? "docx" : "pptx") + " first.");
      if (!preset.extension.test(file.name)) throw new Error("Choose a ." + (slug === "docx-to-pdf" ? "docx" : "pptx") + " file.");
      const bytes = await file.arrayBuffer();
      const title = file.name.replace(/\.[^.]+$/, "");
      let next: Result;
      if (slug === "docx-to-pdf") next = { name: file.name, ...(await renderDocx(bytes, title)) };
      else {
        const { parse } = await import("pptxtojson");
        const deck = await parse(bytes, { imageMode: "base64", videoMode: "none", audioMode: "none" });
        if (!deck.slides.length) throw new Error("This presentation has no slides.");
        next = { name: file.name, html: "", pages: deck.slides.length, deck, hasNotes: deck.slides.some((slide) => slide.note.trim()) };
      }
      if (job.current === ticket) setResult(next);
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error && !/zip|central directory|end of data/i.test(cause.message) ? cause.message : "This file could not be read. It may be damaged, password-protected, or not a real ." + (slug === "docx-to-pdf" ? "docx" : "pptx") + " file.");
    } finally {
      if (job.current === ticket) setBusy(false);
    }
  }, [preset, slug]);
  const intake = useFileIntake({ slug, accept: preset.accept, allows: (file) => preset.extension.test(file.name) || preset.old.test(file.name), disabled: busy, onFiles: ([file]) => { void choose(file); } });
  useEffect(() => () => { job.current++; }, []);

  if (!result) return <>
    <FileDrop tool={tool} intake={intake} action={slug === "docx-to-pdf" ? "Choose Word file" : "Choose PowerPoint file"} title={preset.title} formats={preset.formats}>
      {busy && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Rendering…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const title = result.name.replace(/\.[^.]+$/, "");
  const html = result.deck ? buildSlidesDocument(result.deck, { notes, title }).replace("</style>", printBasics + "</style>") : result.html;
  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && <Alert>{error}</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{result.name}</span><span className="text-sm font-normal text-muted">{result.pages} {result.pages === 1 ? preset.unit[0] : preset.unit[1]}</span></span>}>
        <button type="button" className={linkButton} disabled={busy} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        <button type="button" className={button("primary")} onClick={() => frame.current?.print(title)}><Printer aria-hidden="true" />Save as PDF</button>
      </PanelHeader>
      {result.deck && <div className="flex flex-wrap items-center gap-x-4 border-b border-line px-4 py-2 text-sm">
        <label className="inline-flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={notes} disabled={!result.hasNotes} onChange={(event) => setNotes(event.target.checked)} />Add speaker notes after each slide</label>
        {!result.hasNotes && <span className="text-muted">This presentation has no speaker notes.</span>}
      </div>}
      <PrintFrame ref={frame} html={html} title={"Preview of " + result.name} className="block h-[clamp(22rem,70svh,52rem)] w-full border-0 bg-stage" />
      <p className={subtle + " border-t border-line px-4 py-3"}>In the print window, choose <strong>Save as PDF</strong> as the destination. Text stays selectable. {slug === "pptx-to-pdf" ? "Animations and transitions become still slides, and videos are left out." : "Fonts that aren’t on this device are replaced by similar ones."}</p>
    </Panel>
  </div>;
}
