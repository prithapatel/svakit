"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { countText, isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { openPdf } from "@/lib/pdf-pages";
import { extractPdfText, joinPages, readingTime } from "@/lib/pdf-text";
import type { PageText } from "@/lib/pdf-text";
import { Alert, button, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton, editorClass } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { usePdfRenderer } from "./pdf-preview";
import { downloadText } from "./workspace-panels";

type Source = { name: string; bytes: ArrayBuffer; count: number };

export function PdfTextTool({ tool }: { tool: Extract<Tool, { kind: "pdf-text" }> }) {
  const counting = tool.slug === "pdf-word-counter";
  const job = useRef(0);
  const [source, setSource] = useState<Source | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ name: string; pages: PageText[] } | null>(null);
  const [progress, setProgress] = useState("");
  const [markBreaks, setMarkBreaks] = useState(true);
  const pdf = usePdfRenderer(source?.bytes);

  const choose = useCallback(async (file: File) => {
    const ticket = ++job.current;
    setOpening(true);
    setError("");
    try {
      if (!isPdfFile(file)) throw new Error("Choose a file in PDF format.");
      const bytes = await file.arrayBuffer();
      const doc = await openPdf(bytes);
      if (job.current !== ticket) return;
      setResult(null);
      setSource({ name: file.name, bytes, count: doc.getPageCount() });
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be opened.");
    } finally {
      if (job.current === ticket) setOpening(false);
    }
  }, []);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: opening, onFiles: ([file]) => { void choose(file); } });

  useEffect(() => {
    if (!pdf || !source) return;
    const ticket = ++job.current;
    const cancelled = () => job.current !== ticket;
    void extractPdfText(pdf, (index) => { if (!cancelled()) setProgress("Reading page " + (index + 1) + " of " + pdf.numPages + "…"); }, cancelled)
      .then((pages) => { if (pages && !cancelled()) { setResult({ name: source.name, pages }); setProgress(""); } })
      .catch(() => { if (!cancelled()) setError("The text could not be read from this PDF."); });
  }, [pdf, source]);
  useEffect(() => () => { job.current++; }, []);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title={counting ? "Drop a PDF to count its words" : "Drop a PDF to extract its text"}
      formats={counting ? "Words, characters, and reading time, in total and for every page." : "Clean plain text with lines and paragraphs kept together. Copy it or save a .txt file."}>
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const ready = result?.name === source.name ? result : null;
  const text = ready ? joinPages(ready.pages, markBreaks) : "";
  const totals = ready ? countText(ready.pages.map((page) => page.text).join("\n")) : null;
  const noText = ready && totals && totals.words === 0;
  const charactersNoSpaces = ready ? ready.pages.reduce((sum, page) => sum + page.text.replace(/\s/g, "").length, 0) : 0;
  const times = totals ? readingTime(totals.words) : null;
  const base = source.name.replace(/\.pdf$/i, "").trim() || "document";
  const summary = ready && totals && times ? ["Words: " + totals.words, "Characters: " + totals.characters, "Characters without spaces: " + charactersNoSpaces, "Pages: " + ready.pages.length, "Reading time: " + times.reading, "Speaking time: " + times.speaking].join("\n") : null;

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && <Alert>{error}</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{source.name}</span><span className="text-sm font-normal text-muted">{source.count} {source.count === 1 ? "page" : "pages"}</span></span>}>
        <button type="button" className={linkButton} disabled={opening} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        {counting ? <CopyButton text={summary} label="Copy summary" /> : <>
          <CopyButton text={ready && !noText ? text : null} />
          <button type="button" className={button("primary")} disabled={!ready || Boolean(noText)} onClick={() => downloadText(text, "text/plain;charset=utf-8", base + ".txt")}><Download aria-hidden="true" />Download .txt</button>
        </>}
      </PanelHeader>
      {!ready ? <p role="status" className="inline-flex items-center gap-2 p-4 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{progress || "Reading text…"}</p>
        : noText ? <div className="p-4"><Alert>No text was found. This PDF may be a scan or contain only images, so there is no text layer to read.</Alert></div>
        : counting && totals && times ? <div className="grid gap-4 p-4">
          <dl role="status" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {([["Words", totals.words.toLocaleString()], ["Characters", totals.characters.toLocaleString()], ["Without spaces", charactersNoSpaces.toLocaleString()],
              ["Pages", String(ready.pages.length)], ["Reading time", times.reading], ["Speaking time", times.speaking]] as const).map(([label, value]) =>
              <div key={label} className="rounded-xl bg-surface-2 p-3.5"><dt className="text-sm text-muted">{label}</dt><dd className="text-2xl font-bold tabular-nums">{value}</dd></div>)}
          </dl>
          <div className="max-h-[50svh] overflow-auto rounded-xl border border-line" tabIndex={0} role="region" aria-label="Words per page">
            <table className="w-full border-collapse text-sm tabular-nums">
              <thead className="sticky top-0 bg-surface-2"><tr className="text-left"><th scope="col" className="px-3 py-2 font-semibold">Page</th><th scope="col" className="px-3 py-2 text-right font-semibold">Words</th><th scope="col" className="px-3 py-2 text-right font-semibold">Characters</th></tr></thead>
              <tbody>{ready.pages.map((item) => <tr key={item.page} className="border-t border-line">
                <td className="px-3 py-2 font-semibold">{item.page}</td><td className="px-3 py-2 text-right">{item.words.toLocaleString()}</td><td className="px-3 py-2 text-right">{item.characters.toLocaleString()}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className={subtle}>Counts come from the PDF’s text layer. Reading time assumes about 238 words a minute; speaking time about 130.</p>
        </div>
        : <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2 text-sm">
            <label className="inline-flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={markBreaks} onChange={(event) => setMarkBreaks(event.target.checked)} />Mark page breaks</label>
            <span className="text-muted">{totals?.words.toLocaleString()} words · {ready.pages.length} pages</span>
          </div>
          <textarea readOnly aria-label="Extracted text" className={editorClass} value={text} />
        </>}
    </Panel>
  </div>;
}
