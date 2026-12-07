"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowLeftRight, Download, ImagePlus } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { compareImages } from "@/lib/image-layout";
import { Alert, button, cx, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Side = { file: File; url: string; image: ImageBitmap };
type Mode = "slider" | "side" | "onion" | "difference";
const formatBytes = (bytes: number) => bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";

async function open(file: File): Promise<Side> {
  return { file, url: URL.createObjectURL(file), image: await openBitmap(file) };
}

/** Pixels of an image drawn at a given size, for comparing two images at the same resolution. */
function pixelsAt(image: ImageBitmap, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

export function ImageCompareTool({ tool }: { tool: Tool }) {
  const [a, setA] = useState<Side | null>(null);
  const [b, setB] = useState<Side | null>(null);
  const [mode, setMode] = useState<Mode>("slider");
  const [split, setSplit] = useState(50);
  const [opacity, setOpacity] = useState(50);
  const [tolerance, setTolerance] = useState(16);
  const [diff, setDiff] = useState<{ changed: number; ratio: number; key: string } | null>(null);
  const [error, setError] = useState("");
  const diffCanvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pickB = useRef<HTMLInputElement>(null);
  const pickA = useRef<HTMLInputElement>(null);
  const add = async (files: File[], target?: "a" | "b") => {
    setError("");
    try {
      const opened = await Promise.all(files.slice(0, 2).map(open));
      if (target === "a") setA(opened[0]);
      else if (target === "b" || (a && !b && opened.length === 1)) setB(opened[0]);
      else { setA(opened[0]); setB(opened[1] ?? null); }
    } catch { setError("An image could not be opened. Try a PNG or JPEG copy."); }
  };
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, multiple: true, onFiles: (files) => { void add(files); } });
  const aUrl = a?.url, bUrl = b?.url;
  useEffect(() => () => { if (aUrl) URL.revokeObjectURL(aUrl); }, [aUrl]);
  useEffect(() => () => { if (bUrl) URL.revokeObjectURL(bUrl); }, [bUrl]);

  // The difference view compares at up to 2000 px on the long side; image B is scaled to image A's size.
  const width = a ? Math.max(1, Math.round(a.image.width * Math.min(1, 2000 / Math.max(a.image.width, a.image.height)))) : 1;
  const height = a ? Math.max(1, Math.round((width * a.image.height) / a.image.width)) : 1;
  const key = (aUrl ?? "") + (bUrl ?? "") + tolerance;
  useEffect(() => {
    if (mode !== "difference" || !a || !b || !diffCanvas.current) return;
    const timer = setTimeout(() => {
      const canvas = diffCanvas.current;
      if (!canvas) return;
      const result = compareImages(pixelsAt(a.image, width, height), pixelsAt(b.image, width, height), width, height, tolerance, [239, 68, 68]);
      canvas.width = width; canvas.height = height;
      canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(result.pixels), width, height), 0, 0);
      setDiff({ changed: result.changed, ratio: result.ratio, key });
    }, 60);
    return () => clearTimeout(timer);
  }, [mode, a, b, width, height, tolerance, key]);

  const filePickers = <>
    <input ref={pickA} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void add([file], "a"); }} />
    <input ref={pickB} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void add([file], "b"); }} />
  </>;

  if (!a) return <>
    <FileDrop tool={tool} intake={intake} action="Choose two images" title="Drop two images to compare" formats="Before and after, two versions of a design, or two exports. Compare with a slider, side by side, overlaid, or as a difference map." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  if (!b) return <div {...intake.dropTarget}>
    {intake.input}{filePickers}
    <div className="grid place-items-center gap-3 rounded-3xl border-2 border-dashed border-line-strong bg-surface px-5 py-12 text-center">
      <p className="font-semibold">Image A: <span className="[overflow-wrap:anywhere]">{a.file.name}</span></p>
      <h2 className="text-xl font-bold">Now add the second image</h2>
      <button type="button" className={button("primary")} onClick={() => pickB.current?.click()}><ImagePlus aria-hidden="true" />Choose image B</button>
      {error && <Alert>{error}</Alert>}
    </div>
  </div>;

  const sameSize = a.image.width === b.image.width && a.image.height === b.image.height;
  const ratio = (a.image.width / a.image.height).toString();
  const moveSplit = (clientX: number) => {
    const rect = stage.current?.getBoundingClientRect();
    if (rect?.width) setSplit(Math.round(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))));
  };
  const imageClass = "absolute inset-0 size-full object-contain";
  const current = diff?.key === key ? diff : null;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    {intake.input}{filePickers}
    <Panel>
      <PanelHeader title="Compare">
        <button type="button" className={linkButton} onClick={() => { setA(b); setB(a); }}><ArrowLeftRight aria-hidden="true" />Swap</button>
      </PanelHeader>
      <div className="grid place-items-center bg-stage p-4">
        {mode === "side" ? <div className="grid w-full gap-3 sm:grid-cols-2">
          {([["A", a], ["B", b]] as const).map(([label, side]) => <figure key={label} className="grid gap-1.5">
            <Image src={side.url} alt={"Image " + label} width={side.image.width} height={side.image.height} unoptimized className="checkerboard h-auto max-h-[60svh] w-full object-contain" />
            <figcaption className="text-center text-sm font-semibold">{label}</figcaption>
          </figure>)}
        </div> : mode === "difference" ? <canvas ref={diffCanvas} role="img" aria-label="Difference map: changed pixels in red" className="h-auto max-h-[70svh] w-auto max-w-full" />
          : <div ref={stage} className={cx("checkerboard relative w-full max-w-full select-none touch-none overflow-hidden", mode === "slider" && "cursor-ew-resize")}
            style={{ aspectRatio: ratio, maxHeight: "70svh", maxWidth: "calc(70svh * " + ratio + ")" } as CSSProperties}
            onPointerDown={(event) => { if (mode !== "slider") return; event.currentTarget.setPointerCapture(event.pointerId); moveSplit(event.clientX); }}
            onPointerMove={(event) => { if (mode === "slider" && event.buttons) moveSplit(event.clientX); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.url} alt="Image A" draggable={false} className={imageClass} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={b.url} alt="Image B" draggable={false} className={imageClass}
              style={mode === "slider" ? { clipPath: `inset(0 0 0 ${split}%)` } : { opacity: opacity / 100 }} />
            {mode === "slider" && <>
              <span aria-hidden="true" className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35)]" style={{ left: split + "%" }}>
                <span className="absolute top-1/2 left-1/2 grid size-9 -translate-1/2 place-items-center rounded-full bg-white text-zinc-800 shadow-md"><ArrowLeftRight className="size-4" /></span>
              </span>
              <span aria-hidden="true" className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs font-bold text-white">A</span>
              <span aria-hidden="true" className="absolute top-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-xs font-bold text-white">B</span>
            </>}
          </div>}
      </div>
      {!sameSize && <p className={subtle + " border-t border-line px-4 py-3"}>The images have different sizes. {mode === "difference" ? "Image B is resized to image A’s dimensions to compare pixels." : "Both are scaled to fit the same frame."}</p>}
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="View" />
      <div className="grid gap-4 p-4">
        <Segmented label="Mode" value={mode} options={[["slider", "Slider"], ["side", "Side by side"], ["onion", "Overlay"], ["difference", "Difference"]]} onChange={setMode} />
        {mode === "slider" && <RangeField label="Divider" value={split} min={0} max={100} unit="%" onChange={setSplit} scale={["Show B", "Show A"]} />}
        {mode === "onion" && <RangeField label="Opacity of B" value={opacity} min={0} max={100} unit="%" onChange={setOpacity} scale={["A", "B"]} />}
        {mode === "difference" && <>
          <RangeField label="Tolerance" value={tolerance} min={0} max={128} unit="" onChange={setTolerance} scale={["Every change", "Big changes only"]} />
          <p role="status" className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm">{current ? (current.changed === 0 ? "No differences above the tolerance." : <><strong>{(current.ratio * 100).toFixed(current.ratio < 0.01 ? 2 : 1)}%</strong> of pixels differ ({current.changed.toLocaleString()}), shown in red.</>) : "Comparing…"}</p>
          <button type="button" className={button("secondary")} disabled={!current} onClick={() => diffCanvas.current?.toBlob((blob) => { if (blob) downloadBlob(blob, "difference.png"); }, "image/png")}><Download aria-hidden="true" />Download difference map</button>
        </>}
        <dl className="grid gap-2 text-sm">
          {([["A", a, pickA], ["B", b, pickB]] as const).map(([label, side, picker]) => <div key={label} className="flex min-w-0 items-center gap-2 rounded-xl bg-surface-2 px-3 py-2">
            <dt className="font-bold">{label}</dt>
            <dd className="min-w-0 flex-1"><span className="block truncate" title={side.file.name}>{side.file.name}</span><span className="text-xs text-muted tabular-nums">{side.image.width} × {side.image.height} · {formatBytes(side.file.size)}</span></dd>
            <button type="button" className={linkButton} aria-label={"Replace image " + label} onClick={() => picker.current?.click()}>Replace</button>
          </div>)}
        </dl>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
