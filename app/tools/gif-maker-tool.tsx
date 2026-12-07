"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownAZ, Download, Film, ImagePlus, LoaderCircle, Pause, Play, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { fitInto } from "@/lib/image-layout";
import { repeatFor } from "@/lib/gif";
import { runInWorker } from "@/lib/work";
import { moveItem } from "@/lib/pdf-pages";
import { Alert, button, ColorField, cx, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { OrderList } from "./order-list";

type Item = { id: number; file: File; image: ImageBitmap };
type Settings = { delay: number; width: number; fit: "contain" | "cover"; transparent: boolean; background: string; plays: number; colors: number; boomerang: boolean };
const formatBytes = (bytes: number) => bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
let nextId = 1;

/** The frame sequence: in order, then back again without repeating the ends for a boomerang. */
const sequence = (count: number, boomerang: boolean) => {
  const forward = Array.from({ length: count }, (_, index) => index);
  return boomerang && count > 2 ? [...forward, ...forward.slice(1, -1).reverse()] : forward;
};

function drawFrame(context: CanvasRenderingContext2D, image: ImageBitmap, width: number, height: number, s: Settings) {
  context.clearRect(0, 0, width, height);
  if (!s.transparent) { context.fillStyle = s.background; context.fillRect(0, 0, width, height); }
  const { box, source } = fitInto({ width: image.width, height: image.height }, { x: 0, y: 0, width, height }, s.fit);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, source.x, source.y, source.width, source.height, box.x, box.y, box.width, box.height);
}

export function GifMakerTool({ tool }: { tool: Tool }) {
  const [items, setItems] = useState<Item[]>([]);
  const [s, setS] = useState<Settings>({ delay: 500, width: 480, fit: "contain", transparent: false, background: "#ffffff", plays: 0, colors: 256, boomerang: false });
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ url: string; bytes: number; key: string } | null>(null);
  const [error, setError] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  // The GIF being made; a newer request or leaving the page cancels it (and ends its worker).
  const job = useRef<AbortController | null>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, multiple: true, onFiles: (files) => {
    setError("");
    void Promise.allSettled(files.map(async (file) => ({ id: nextId++, file, image: await openBitmap(file) }))).then((results) => {
      const added = results.flatMap((entry) => entry.status === "fulfilled" ? [entry.value] : []);
      if (added.length < results.length) setError("Some files could not be opened. Try PNG or JPEG copies.");
      if (!items.length && added.length) set("width", Math.min(800, Math.max(...added.map(({ image }) => image.width))));
      setItems((current) => [...current, ...added]);
    });
  } });
  const first = items[0]?.image;
  const width = Math.max(16, Math.round(s.width));
  const height = first ? Math.max(16, Math.round((width * first.height) / first.width)) : width;
  const order = useMemo(() => sequence(items.length, s.boomerang), [items.length, s.boomerang]);
  const key = items.map(({ id }) => id).join(",") + JSON.stringify(s);
  const current = result?.key === key ? result : null;
  const resultUrl = result?.url;
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl); }, [resultUrl]);
  useEffect(() => () => job.current?.abort(), []);

  // Live preview: plays the frames on a canvas with the current settings, without encoding.
  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !items.length) return;
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d")!;
    let step = 0, timer = 0;
    const show = () => {
      drawFrame(context, items[order[step % order.length]].image, width, height, s);
      if (!playing || items.length < 2) return;
      step++;
      timer = window.setTimeout(show, Math.max(20, s.delay));
    };
    show();
    return () => clearTimeout(timer);
  }, [items, order, width, height, s, playing]);

  if (!items.length) return <>
    <FileDrop tool={tool} intake={intake} action="Choose images" title="Drop images to make a GIF" formats="Each image becomes one frame. Reorder them, set the speed, and preview before saving." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const create = async () => {
    job.current?.abort();
    const run = job.current = new AbortController();
    setError(""); setProgress(0);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const frames = [];
      for (const [step, index] of order.entries()) {
        drawFrame(context, items[index].image, width, height, s);
        frames.push({ data: context.getImageData(0, 0, width, height).data, delay: s.delay });
        if (step % 4 === 3) { setProgress((step + 1) / order.length / 2); await new Promise((resolve) => setTimeout(resolve)); if (run.signal.aborted) return; }
      }
      setProgress(0.6);
      const bytes = await runInWorker("encodeGif", [frames, width, height, { colors: s.colors, repeat: repeatFor(s.plays), transparent: s.transparent }], { transfer: frames.map((frame) => frame.data.buffer), signal: run.signal });
      setResult({ url: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/gif" })), bytes: bytes.length, key });
    } catch { if (!run.signal.aborted) setError("The GIF could not be created. Try a smaller width or fewer frames."); }
    finally { if (!run.signal.aborted) setProgress(null); }
  };
  const duration = (order.length * s.delay) / 1000;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start">
    {intake.input}
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title={"Preview · " + width + " × " + height + " px"}>
          {items.length > 1 && <button type="button" className={linkButton} aria-pressed={!playing} onClick={() => setPlaying(!playing)}>{playing ? <><Pause aria-hidden="true" />Pause</> : <><Play aria-hidden="true" />Play</>}</button>}
        </PanelHeader>
        <div className={cx("grid min-h-64 place-items-center p-4", s.transparent ? "checkerboard" : "bg-stage")}>
          <canvas ref={preview} role="img" aria-label={"Animation preview, " + order.length + " frames"} className="h-auto max-h-[60svh] w-auto max-w-full shadow-sm" />
        </div>
        <p className={subtle + " border-t border-line px-4 py-3"}>{order.length} frames · {duration.toFixed(duration < 10 ? 1 : 0)} s per loop · {s.plays ? "plays " + s.plays + (s.plays === 1 ? " time" : " times") : "loops forever"}</p>
      </Panel>
      {current && <Panel>
        <PanelHeader title={"Your GIF · " + formatBytes(current.bytes)}>
          <a className={button("primary")} href={current.url} download="animation.gif"><Download aria-hidden="true" />Download GIF</a>
        </PanelHeader>
        <div className="checkerboard grid place-items-center p-4"><Image src={current.url} alt="The finished GIF" width={width} height={height} unoptimized className="h-auto max-h-[60svh] w-auto max-w-full" /></div>
      </Panel>}
    </div>
    <div className="grid min-w-0 gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title={items.length + (items.length === 1 ? " frame" : " frames")}>
          <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Add</button>
          {items.length > 1 && <button type="button" className={linkButton} onClick={() => setItems((list) => [...list].sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })))}><ArrowDownAZ aria-hidden="true" />Sort</button>}
          <button type="button" className={linkButton} onClick={() => { setItems([]); setResult(null); }}><X aria-hidden="true" />Clear</button>
        </PanelHeader>
        <div className="p-3"><OrderList label="Frame order" disabled={progress !== null} entries={items.map((item) => ({ id: item.id, name: item.file.name, detail: item.image.width + " × " + item.image.height }))}
          onMove={(from, to) => setItems((list) => moveItem(list, from, to))} onRemove={(index) => setItems((list) => list.filter((_, at) => at !== index))} /></div>
      </Panel>
      <Panel>
        <PanelHeader title="Animation" />
        <div className="grid gap-4 p-4">
          <RangeField label="Time per frame" value={s.delay} min={20} max={3000} unit=" ms" onChange={(value) => set("delay", Math.round(value / 10) * 10)} scale={["Faster", "Slower"]} />
          <RangeField label="Width" value={s.width} min={64} max={1200} unit=" px" onChange={(value) => set("width", value)} />
          <Segmented label="Fit" value={s.fit} options={[["contain", "Whole image"], ["cover", "Fill (crop)"]]} onChange={(value) => set("fit", value)} />
          <p className={subtle + " -mt-2"}>The frame shape follows the first image.</p>
          <Segmented label="Loop" value={String(Math.min(s.plays, 3))} options={[["0", "Forever"], ["1", "Once"], ["3", "3 times"]]} onChange={(value) => set("plays", Number(value))} />
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.boomerang} onChange={(event) => set("boomerang", event.target.checked)} />Boomerang (play forward, then backward)</label>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.transparent} onChange={(event) => set("transparent", event.target.checked)} />Transparent background</label>
          {!s.transparent && <ColorField label="Background" value={s.background} onChange={(value) => set("background", value)} />}
          <Segmented label="Colors" value={String(s.colors)} options={[["256", "256 (best)"], ["128", "128"], ["64", "64 (smaller)"]]} onChange={(value) => set("colors", Number(value))} />
          {/* Once created, the button becomes the download, so the result is reachable right where the user tapped. */}
          {current && progress === null
            ? <a className={button("primary")} href={current.url} download="animation.gif"><Download aria-hidden="true" />Download GIF · {formatBytes(current.bytes)}</a>
            : <button type="button" className={button("primary")} disabled={progress !== null} onClick={() => { void create(); }}>
              {progress !== null ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Creating… {Math.round(progress * 100)}%</> : <><Film aria-hidden="true" />Create GIF</>}
            </button>}
          {result && !current && progress === null && <p className={subtle}>Settings changed. Create the GIF again to update it.</p>}
          {error && <Alert>{error}</Alert>}
        </div>
      </Panel>
    </div>
  </div>;
}
