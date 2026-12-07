"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Download, FileArchive, FileUp, GalleryHorizontal, LoaderCircle } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { gifDuration } from "@/lib/gif";
import { runInWorker } from "@/lib/work";
import type { RgbaFrame } from "@/lib/gif";
import { limitScale } from "@/lib/image-layout";
import { Alert, button, cx, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadZip } from "./workspace-panels";

type Decoded = { file: File; width: number; height: number; frames: RgbaFrame[]; total: number; thumbs: string[] };
type Format = "image/png" | "image/jpeg" | "image/webp";
const isGif = (file: File) => file.type === "image/gif" || /\.gif$/i.test(file.name);

function frameCanvas(frame: RgbaFrame, width: number, height: number, opaque: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d")!;
  if (opaque) {
    // JPEG has no transparency: draw over white.
    const layer = document.createElement("canvas");
    layer.width = width; layer.height = height;
    layer.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(frame.data), width, height), 0, 0);
    context.fillStyle = "#ffffff"; context.fillRect(0, 0, width, height);
    context.drawImage(layer, 0, 0);
  } else context.putImageData(new ImageData(new Uint8ClampedArray(frame.data), width, height), 0, 0);
  return canvas;
}
const toBlob = (canvas: HTMLCanvasElement, format: Format) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The frame could not be saved.")), format, 0.92));

export function GifFramesTool({ tool }: { tool: Tool }) {
  const [gif, setGif] = useState<Decoded | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [format, setFormat] = useState<Format>("image/png");
  const [busy, setBusy] = useState<"opening" | "saving" | null>(null);
  const [error, setError] = useState("");
  const anchor = useRef<number | null>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: ".gif,image/gif", allows: isGif, disabled: Boolean(busy), onFiles: ([file]) => {
    setError(""); setBusy("opening");
    void (async () => {
      try {
        const buffer = await file.arrayBuffer();
        const decoded = await runInWorker("decodeGif", [buffer], { transfer: [buffer] });
        const scale = Math.min(1, 160 / Math.max(decoded.width, decoded.height));
        const thumb = document.createElement("canvas");
        thumb.width = Math.max(1, Math.round(decoded.width * scale)); thumb.height = Math.max(1, Math.round(decoded.height * scale));
        const context = thumb.getContext("2d")!;
        const thumbs = decoded.frames.map((frame) => {
          context.clearRect(0, 0, thumb.width, thumb.height);
          context.drawImage(frameCanvas(frame, decoded.width, decoded.height, false), 0, 0, thumb.width, thumb.height);
          return thumb.toDataURL("image/png");
        });
        setGif({ file, ...decoded, thumbs });
        setSelected(new Set(decoded.frames.map((_, index) => index)));
      } catch { setError("This file could not be read as a GIF. If it is an animated WebP or video, convert it to GIF first."); }
      finally { setBusy(null); }
    })();
  } });
  useEffect(() => { anchor.current = null; }, [gif]);

  if (!gif) return <>
    <FileDrop tool={tool} intake={intake} action="Choose GIF" title="Drop an animated GIF" formats="See every frame with its timing, then save the frames you pick as images." />
    {busy && <p role="status" className={subtle + " mt-3 inline-flex items-center gap-2"}><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading frames…</p>}
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const base = gif.file.name.replace(/\.[^.]+$/, "") || "frame";
  const ext = format === "image/jpeg" ? "jpg" : format.split("/")[1];
  const digits = String(gif.frames.length).length;
  const picked = [...selected].sort((a, b) => a - b);
  const toggle = (index: number, range: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (range && anchor.current !== null) {
        const on = !current.has(index) || current.has(anchor.current);
        for (let at = Math.min(anchor.current, index); at <= Math.max(anchor.current, index); at++) { if (on) next.add(at); else next.delete(at); }
      } else if (next.has(index)) next.delete(index); else next.add(index);
      return next;
    });
    anchor.current = index;
  };
  const saveFrames = async () => {
    setBusy("saving"); setError("");
    try {
      const files = [];
      for (const index of picked) files.push({ name: base + "-" + String(index + 1).padStart(digits, "0") + "." + ext, data: await toBlob(frameCanvas(gif.frames[index], gif.width, gif.height, format === "image/jpeg"), format) });
      if (files.length === 1) downloadBlob(files[0].data, files[0].name);
      else await downloadZip(files, base + "-frames.zip");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The frames could not be saved."); }
    finally { setBusy(null); }
  };
  const saveStrip = async () => {
    setBusy("saving"); setError("");
    try {
      const strip = { width: gif.width * picked.length, height: gif.height };
      const scale = limitScale(strip);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(strip.width * scale); canvas.height = Math.round(strip.height * scale);
      const context = canvas.getContext("2d")!;
      if (format === "image/jpeg") { context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height); }
      picked.forEach((index, at) => context.drawImage(frameCanvas(gif.frames[index], gif.width, gif.height, false), at * gif.width * scale, 0, gif.width * scale, gif.height * scale));
      downloadBlob(await toBlob(canvas, format), base + "-strip." + ext);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The strip could not be saved."); }
    finally { setBusy(null); }
  };
  const seconds = gifDuration(gif.frames) / 1000;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{gif.file.name}</span>}>
        <button type="button" className={linkButton} onClick={() => setSelected(new Set(gif.frames.map((_, index) => index)))}>Select all</button>
        <button type="button" className={linkButton} onClick={() => setSelected(new Set())}>None</button>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <p className={subtle + " border-b border-line px-4 py-2.5"}>Tap frames to select them<span className="max-sm:hidden">; Shift-click selects a range</span>.</p>
      <ol aria-label="Frames" className="grid max-h-[75svh] grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 overflow-y-auto p-3">
        {gif.thumbs.map((thumb, index) => <li key={index}>
          <button type="button" aria-pressed={selected.has(index)} onClick={(event) => toggle(index, event.shiftKey)}
            className={cx("relative grid w-full gap-1 rounded-xl border-2 p-1.5 text-start", selected.has(index) ? "border-brand bg-surface-2" : "border-line hover:border-line-strong")}>
            {/* A check mark, so selection isn't shown by border color alone. */}
            {selected.has(index) && <span className="absolute top-2.5 right-2.5 z-10 grid size-6 place-items-center rounded-full bg-brand text-brand-ink shadow" aria-hidden="true"><Check className="size-4" /></span>}
            {/* Data URLs of decoded frames: next/image adds nothing here. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumb} alt="" className="checkerboard aspect-square w-full rounded-md object-contain" />
            <span className="flex justify-between text-xs"><strong>Frame {index + 1}</strong><span className="text-muted tabular-nums">{gif.frames[index].delay} ms</span></span>
          </button>
        </li>)}
      </ol>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Save frames" />
      <div className="grid gap-4 p-4">
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {([["Size", gif.width + " × " + gif.height], ["Frames", String(gif.frames.length)], ["Length", seconds.toFixed(seconds < 10 ? 2 : 1) + " s"]] as const).map(([label, value]) =>
            <div key={label} className="min-w-0 rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">{label}</dt><dd className="font-bold tabular-nums">{value}</dd></div>)}
        </dl>
        {gif.total > gif.frames.length && <Alert>This GIF has {gif.total} frames. Only the first {gif.frames.length} fit in memory.</Alert>}
        <Segmented label="Format" value={format} options={[["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]]} onChange={setFormat} />
        <button type="button" className={button("primary")} disabled={!picked.length || Boolean(busy)} onClick={() => { void saveFrames(); }}>
          {busy === "saving" ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : picked.length > 1 ? <FileArchive aria-hidden="true" /> : <Download aria-hidden="true" />}
          {picked.length > 1 ? "Download " + picked.length + " frames (ZIP)" : picked.length === 1 ? "Download frame " + (picked[0] + 1) : "Select frames to save"}
        </button>
        <button type="button" className={button("secondary")} disabled={picked.length < 2 || Boolean(busy)} onClick={() => { void saveStrip(); }}><GalleryHorizontal aria-hidden="true" />Save as one strip image</button>
        <p className={subtle}>Each frame is saved as the full picture shown at that moment, not just the part that changed.</p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
