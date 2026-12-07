"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Download, FileUp, Images, LoaderCircle, Type } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { openPdf } from "@/lib/pdf-pages";
import { compressLevels, optimizePdf } from "@/lib/pdf-compress";
import type { CompressLevel } from "@/lib/pdf-compress";
import { rasterizePdf, recodeJpeg } from "@/lib/pdf-images";
import { Alert, button, cx, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { PdfCanvasPreview, PdfPager, usePdfRenderer } from "./pdf-preview";
import { downloadBlob, WorkspacePanels } from "./workspace-panels";

type Source = { name: string; bytes: ArrayBuffer; count: number; size: number };
type Mode = "keep-text" | "images";
type Result = { bytes: ArrayBuffer; size: number; original: boolean; images: number; shrunk: number; key: string };

const formatBytes = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";

export function PdfCompressTool({ tool }: { tool: Tool }) {
  const job = useRef(0);
  const [source, setSource] = useState<Source | null>(null);
  const [mode, setMode] = useState<Mode>("keep-text");
  const [level, setLevel] = useState<CompressLevel>("balanced");
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState("");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const sourceDocument = usePdfRenderer(mode === "images" ? source?.bytes : undefined);
  const resultDocument = usePdfRenderer(result?.bytes);
  const key = source ? source.name + source.size + mode + level : "";
  const current = result?.key === key ? result : null;
  const renderError = mode === "images" && sourceDocument === null ? "This PDF could not be rendered as images. Use “Keep text selectable” instead." : "";
  const shownError = error || renderError;
  const working = Boolean(source) && !current && !shownError;

  const choose = useCallback(async (file: File) => {
    const ticket = ++job.current;
    setOpening(true);
    setError("");
    try {
      if (!isPdfFile(file)) throw new Error("Choose a file in PDF format.");
      const bytes = await file.arrayBuffer();
      const pdf = await openPdf(bytes);
      if (job.current !== ticket) return;
      setResult(null);
      setPage(0);
      setSource({ name: file.name, bytes, count: pdf.getPageCount(), size: bytes.byteLength });
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be opened.");
    } finally {
      if (job.current === ticket) setOpening(false);
    }
  }, []);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: opening, onFiles: ([file]) => { void choose(file); } });
  useEffect(() => () => { job.current++; }, []);

  // Compress automatically whenever the file or a setting changes; a newer request cancels the older one.
  useEffect(() => {
    if (!source || (mode === "images" && sourceDocument === undefined)) return;
    if (mode === "images" && sourceDocument === null) return;
    const ticket = ++job.current;
    const cancelled = () => job.current !== ticket;
    const timer = setTimeout(async () => {
      setError("");
      try {
        let bytes: Uint8Array | null;
        let images = 0;
        let shrunk = 0;
        if (mode === "images") {
          const { dpi, quality } = compressLevels[level];
          bytes = await rasterizePdf(sourceDocument!, dpi, quality, (index) => { if (!cancelled()) setProgress("Converting page " + (index + 1) + " of " + source.count + "…"); }, cancelled);
        } else {
          setProgress("Optimizing…");
          const optimized = await optimizePdf(source.bytes, level, recodeJpeg,
            (done, total) => { if (!cancelled()) setProgress("Shrinking image " + (done + 1) + " of " + total + "…"); }, cancelled);
          bytes = optimized?.bytes ?? null;
          images = optimized?.images ?? 0;
          shrunk = optimized?.shrunk ?? 0;
        }
        if (!bytes || cancelled()) return;
        const original = bytes.length >= source.size;
        setResult({ bytes: original ? source.bytes : bytes.slice().buffer, size: Math.min(bytes.length, source.size), original, images, shrunk, key: source.name + source.size + mode + level });
        setProgress("");
      } catch (cause) {
        if (!cancelled()) { setError(cause instanceof Error ? cause.message : "This PDF could not be compressed. Try the other method."); setProgress(""); }
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [level, mode, source, sourceDocument]);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title="Drop a PDF to compress"
      formats="Shrinks photos inside the PDF and keeps text selectable. You’ll see the new size before you download.">
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening PDF…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const saved = current ? Math.round((1 - current.size / source.size) * 100) : 0;
  const download = () => {
    if (!current || current.original) return;
    downloadBlob(new Blob([current.bytes], { type: "application/pdf" }), (source.name.replace(/\.pdf$/i, "").trim() || "document") + "-compressed.pdf");
  };

  return <div {...intake.dropTarget}>
    {intake.input}
    <WorkspacePanels phone="stack" inputLabel="Settings" resultLabel="Result" ready={Boolean(current)} busy={working}>
      <Panel>
        <PanelHeader title="Compression"><button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace PDF</button></PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{source.name}</strong>
            <span className="text-muted">{source.count} {source.count === 1 ? "page" : "pages"} · {formatBytes(source.size)}</span></p>
          <div className="grid gap-1.5 text-sm font-semibold">
            <span id="compress-method">Method</span>
            <div role="group" aria-labelledby="compress-method" className="grid gap-2">
              {([["keep-text", Type, "Keep text selectable", "Recommended. Shrinks photos and optimizes the file. Text, links, and search keep working."],
                ["images", Images, "Convert pages to images", "Strongest for scans. Every page becomes a picture, so text can’t be selected or searched."]] as const).map(([value, Icon, title, text]) =>
                <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}
                  className={cx("flex items-start gap-3 rounded-xl border p-3 text-left", mode === value ? "border-brand bg-surface-2 ring-1 ring-brand" : "border-line hover:border-line-strong")}>
                  <Icon className="mt-0.5 size-5 shrink-0 text-brand dark:text-accent" aria-hidden="true" />
                  <span className="grid gap-0.5"><span className="font-semibold">{title}</span><span className="text-[0.82rem] font-normal text-muted">{text}</span></span>
                </button>)}
            </div>
          </div>
          <Segmented label="Quality" value={level} onChange={setLevel}
            options={(Object.keys(compressLevels) as CompressLevel[]).map((value) => [value, compressLevels[value].label] as const)} />
          <p className={subtle}>{compressLevels[level].hint}{mode === "images" ? " · " + compressLevels[level].dpi + " DPI" : ""}.</p>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Result">
          <button type="button" className={button("primary")} disabled={!current || current.original} onClick={download}><Download aria-hidden="true" />Download PDF</button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          {shownError ? <Alert>{shownError}</Alert> : !current ? <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{progress || "Compressing…"}</p> : <>
            <dl role="status" className="grid grid-cols-3 gap-2">
              {([["Original", formatBytes(source.size), ""], ["Compressed", formatBytes(current.size), ""], ["Saved", current.original ? "0%" : saved + "%", current.original ? "" : formatBytes(source.size - current.size)]] as const).map(([label, value, note]) =>
                <div key={label} className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5"><dt className="text-xs text-muted">{label}</dt>
                  <dd className={cx("font-bold tabular-nums", label === "Saved" && !current.original && "text-success")}>{value}{note && <span className="block text-xs font-semibold">{note}</span>}</dd></div>)}
            </dl>
            {current.original
              ? <Alert tone="success"><strong>This PDF is already compact.</strong> {mode === "keep-text" ? "Try “Smallest”, or convert pages to images for scanned documents." : "Converting pages would make it larger. Keep the original."}</Alert>
              : <p className="inline-flex items-center gap-1.5 text-sm"><CircleCheck className="size-4 text-success" aria-hidden="true" />
                {mode === "keep-text" ? (current.shrunk ? current.shrunk + " of " + current.images + " photos shrunk. Text is still selectable." : "File structure optimized. Text is still selectable.") : "Pages converted to images. Check that the text is readable."}</p>}
            {mode === "keep-text" && current.images === 0 && <p className={subtle}>No photos were found to shrink. If this is a scan, try converting pages to images.</p>}
            <PdfPager index={page} count={source.count} onChange={setPage} />
            <PdfCanvasPreview document={resultDocument} name={source.name + (current.original ? "" : " (compressed)")} page={page} />
          </>}
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}
