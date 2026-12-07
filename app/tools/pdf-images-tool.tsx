"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { formatRanges } from "@/lib/pdf-pages";
import { Alert, button, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { usePdfRenderer } from "./pdf-preview";
import { downloadBlob } from "./workspace-panels";

type Found = { key: string; width: number; height: number; pages: number[]; canvas: HTMLCanvasElement; print: string };
type DecodedImage = { width: number; height: number; kind?: number; data?: Uint8ClampedArray | Uint8Array; bitmap?: ImageBitmap };

/** Paints a pdf.js decoded image (bitmap or raw 1-bit gray, RGB, or RGBA pixels) onto a canvas. */
function toCanvas(image: DecodedImage) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width; canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  if (image.bitmap) { context.drawImage(image.bitmap, 0, 0); return canvas; }
  if (!image.data) return null;
  const pixels = context.createImageData(image.width, image.height);
  const out = pixels.data, data = image.data, count = image.width * image.height;
  if (image.kind === 3) out.set(data.subarray(0, count * 4));
  else if (image.kind === 2) for (let i = 0, j = 0; i < count; i++, j += 3) { out[i * 4] = data[j]; out[i * 4 + 1] = data[j + 1]; out[i * 4 + 2] = data[j + 2]; out[i * 4 + 3] = 255; }
  else if (image.kind === 1) {
    const rowBytes = Math.ceil(image.width / 8);
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const on = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
      const value = on ? 255 : 0, p = (y * image.width + x) * 4;
      out[p] = out[p + 1] = out[p + 2] = value; out[p + 3] = 255;
    }
  } else return null;
  context.putImageData(pixels, 0, 0);
  return canvas;
}

async function collectImages(pdf: PDFDocumentProxy, onPage: (index: number) => void, cancelled: () => boolean) {
  const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const found = new Map<string, Found>();
  for (let index = 0; index < pdf.numPages; index++) {
    if (cancelled()) return null;
    onPage(index);
    const page = await pdf.getPage(index + 1);
    const list = await page.getOperatorList();
    for (let op = 0; op < list.fnArray.length; op++) {
      const fn = list.fnArray[op];
      if (fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject) continue;
      const argument = list.argsArray[op][0];
      const key = typeof argument === "string" ? argument : "inline-" + index + "-" + op;
      const known = found.get(key);
      if (known) { if (!known.pages.includes(index + 1)) known.pages.push(index + 1); continue; }
      let image: DecodedImage | null = null;
      if (typeof argument === "string") {
        const store = argument.startsWith("g_") ? page.commonObjs : page.objs;
        image = await new Promise<DecodedImage | null>((resolve) => { try { store.get(argument, (value: DecodedImage) => resolve(value)); } catch { resolve(null); } });
      } else image = argument as DecodedImage;
      const canvas = image && toCanvas(image);
      if (!canvas) continue;
      // pdf.js names images per page, so the same picture on several pages is matched by its pixels.
      const print = fingerprint(canvas);
      const same = [...found.values()].find((other) => other.print === print);
      if (same) { if (!same.pages.includes(index + 1)) same.pages.push(index + 1); found.set(key, same); continue; }
      found.set(key, { key, width: canvas.width, height: canvas.height, pages: [index + 1], canvas, print });
    }
  }
  return [...new Set(found.values())];
}

/** A quick hash of an image's size and (sampled) pixels. */
function fingerprint(canvas: HTMLCanvasElement) {
  const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  const step = Math.max(1, Math.floor(data.length / 400_000));
  let hash = 2166136261;
  for (let index = 0; index < data.length; index += step) hash = Math.imul(hash ^ data[index], 16777619);
  return canvas.width + "x" + canvas.height + ":" + (hash >>> 0).toString(36);
}

const formats = { png: { type: "image/png", label: "PNG", ext: "png" }, jpeg: { type: "image/jpeg", label: "JPEG", ext: "jpg" }, webp: { type: "image/webp", label: "WebP", ext: "webp" } } as const;

export function PdfImagesTool({ tool }: { tool: Extract<Tool, { kind: "pdf-images" }> }) {
  const [source, setSource] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [error, setError] = useState("");
  const [images, setImages] = useState<{ bytes: ArrayBuffer; list: Found[] } | null>(null);
  const [progress, setProgress] = useState("");
  const [format, setFormat] = useState<keyof typeof formats>("png");
  const [minimum, setMinimum] = useState(32);
  const [busy, setBusy] = useState(false);
  const pdf = usePdfRenderer(source?.bytes);
  const job = useRef(0);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, onFiles: ([file]) => {
    if (!isPdfFile(file)) { setError("Choose a file in PDF format."); return; }
    setError("");
    void file.arrayBuffer().then((bytes) => setSource({ name: file.name, bytes }));
  } });

  useEffect(() => {
    if (!pdf || !source) return;
    const ticket = ++job.current;
    const cancelled = () => job.current !== ticket;
    void collectImages(pdf, (index) => { if (!cancelled()) setProgress("Looking at page " + (index + 1) + " of " + pdf.numPages + "…"); }, cancelled)
      .then((list) => { if (list && !cancelled()) { setImages({ bytes: source.bytes, list }); setProgress(""); } })
      .catch(() => { if (!cancelled()) setError("The images could not be read from this PDF."); });
  }, [pdf, source]);
  useEffect(() => () => { job.current++; }, []);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title="Drop a PDF to extract its images" formats="Every picture at its full stored resolution, with transparency kept. Save one or all of them." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const failed = pdf === null;
  const ready = images && images.bytes === source.bytes ? images.list : null;
  const shown = ready?.filter((image) => image.width >= minimum && image.height >= minimum) ?? [];
  const hidden = (ready?.length ?? 0) - shown.length;
  const base = source.name.replace(/\.pdf$/i, "").trim() || "document";
  const encode = (image: Found) => new Promise<Blob>((resolve, reject) => {
    let canvas = image.canvas;
    if (format === "jpeg") {
      // JPEG has no transparency, so place the image on white.
      canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#fff"; context.fillRect(0, 0, image.width, image.height); context.drawImage(image.canvas, 0, 0);
    }
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Encoding failed")), formats[format].type, 0.92);
  });
  const nameOf = (position: number) => base + "-image-" + String(position + 1).padStart(3, "0") + "." + formats[format].ext;
  const saveOne = async (image: Found, position: number) => downloadBlob(await encode(image), nameOf(position));
  const saveAll = async () => {
    setBusy(true);
    try {
      const { zipSync } = await import("fflate");
      const entries: Record<string, Uint8Array> = {};
      for (const [position, image] of shown.entries()) entries[nameOf(position)] = new Uint8Array(await (await encode(image)).arrayBuffer());
      downloadBlob(new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" }), base + "-images.zip");
    } finally { setBusy(false); }
  };

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && <Alert>{error}</Alert>}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{source.name}</span>{ready && <span className="text-sm font-normal text-muted">{shown.length} {shown.length === 1 ? "image" : "images"}</span>}</span>}>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        <button type="button" className={button("primary")} disabled={!shown.length || busy} onClick={() => { void saveAll(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download all (ZIP)</button>
      </PanelHeader>
      <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
        <label className="grid gap-1 text-sm font-semibold">Format
          <select value={format} onChange={(event) => setFormat(event.target.value as keyof typeof formats)}>{Object.entries(formats).map(([key, value]) => <option key={key} value={key}>{value.label}{key === "png" ? " (lossless)" : ""}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Skip images smaller than
          <select value={minimum} onChange={(event) => setMinimum(Number(event.target.value))}>{[[0, "Show all"], [16, "16 px"], [32, "32 px"], [64, "64 px"], [128, "128 px"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </label>
        {hidden > 0 && <p className="pb-2.5 text-sm text-muted">{hidden} small {hidden === 1 ? "image" : "images"} hidden</p>}
      </div>
      {failed ? <div className="p-4"><Alert>This PDF could not be opened. It may be damaged or protected with a password.</Alert></div>
        : !ready ? <p role="status" className="inline-flex items-center gap-2 p-4 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{progress || "Opening…"}</p>
        : !shown.length ? <p className="p-4 text-sm text-muted">{ready.length ? "All images are smaller than the size limit." : "This PDF has no images. Text and drawings aren’t images, so there’s nothing to extract."}</p>
        : <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((image, position) => <li key={image.key} className="grid min-w-0 gap-2 rounded-xl border border-line p-2">
            <Thumb canvas={image.canvas} label={"Image " + (position + 1)} />
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="min-w-0 text-sm"><strong className="block">{image.width} × {image.height}</strong><span className="text-muted">Page {formatRanges(image.pages.map((page) => page - 1))}</span></span>
              <button type="button" className={button("ghost")} aria-label={"Download image " + (position + 1)} onClick={() => { void saveOne(image, position); }}><Download aria-hidden="true" /></button>
            </div>
          </li>)}
        </ul>}
      <p className={subtle + " border-t border-line px-4 py-3"}>Images are saved at the resolution stored in the PDF. Transparent areas stay transparent in PNG and WebP.</p>
    </Panel>
  </div>;
}

function Thumb({ canvas, label }: { canvas: HTMLCanvasElement; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const scale = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.round(canvas.width * scale)); small.height = Math.max(1, Math.round(canvas.height * scale));
    small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
    let made = "";
    small.toBlob((blob) => { if (blob) { made = URL.createObjectURL(blob); setUrl(made); } }, "image/png");
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [canvas]);
  return <div className="checkerboard grid aspect-square place-items-center overflow-hidden rounded-lg">
    {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
    {url ? <img src={url} alt={label} className="max-h-full max-w-full object-contain" /> : <LoaderCircle className="size-5 animate-spin text-muted" aria-label="Loading" />}
  </div>;
}
