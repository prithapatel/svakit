"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, FileUp, LoaderCircle, Pipette } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import type { Pixels } from "@/lib/image-effects";
import { borderColor } from "@/lib/image-cutout";
import { cutoutPipeline } from "@/lib/pixel-jobs";
import type { Cutout, CutoutMode } from "@/lib/pixel-jobs";
import { runInWorker } from "@/lib/work";
import { toHex } from "@/lib/image-colors";
import { Alert, button, ColorField, cx, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-cutout" }>["slug"];
type Backdrop = "checker" | "white" | "black" | "pink";
type Settings = Cutout & { format: "image/png" | "image/webp" };
const presets: Record<Slug, { title: string; formats: string; settings: Partial<Settings>; mode: CutoutMode }> = {
  "remove-background": { title: "Drop an image with a solid background", formats: "Remove a plain background color, such as a studio backdrop or a flat logo background. Picks the color automatically.", settings: {}, mode: "color" },
  "remove-white-background": { title: "Drop an image with a white background", formats: "Make the white background of a logo, product photo, or scan transparent, with clean edges.", settings: { key: "#ffffff", tolerance: 6, softness: 10 }, mode: "color" },
  "green-screen-remover": { title: "Drop a green screen photo", formats: "Key out a green or blue screen, with spill removal for clean hair and edges.", settings: {}, mode: "screen" },
  "signature-extractor": { title: "Drop a photo or scan of a signature", formats: "Lift the ink off the paper as a transparent PNG, ready to place in documents.", settings: { trim: true }, mode: "ink" },
};
const base: Settings = { key: "#ffffff", tolerance: 12, softness: 12, contiguous: true, screen: "green", threshold: 12, spill: 60, ink: 150, smooth: 30, inkColor: "original", customInk: "#1d3a8a", trim: false, format: "image/png" };
const PREVIEW = 1400, MAX_PIXELS = 40_000_000;

function pixelsOf(image: ImageBitmap, maxSide: number): Pixels {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height), Math.sqrt(MAX_PIXELS / (image.width * image.height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  return { data, width, height };
}

export function ImageCutoutTool({ tool }: { tool: Extract<Tool, { kind: "image-cutout" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const [source, setSource] = useState<{ file: File; image: ImageBitmap; preview: Pixels } | null>(null);
  const [s, setS] = useState<Settings>({ ...base, ...preset.settings });
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [original, setOriginal] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openBitmap(file).then((image) => {
      const preview = pixelsOf(image, PREVIEW);
      setSource({ file, image, preview });
      if (slug === "remove-background") set("key", toHex(borderColor(preview)));
    }).catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });
  const result = useMemo(() => source ? cutoutPipeline(source.preview, s, preset.mode) : null, [source, s, preset.mode]);
  const removed = useMemo(() => {
    if (!result) return 0;
    let clear = 0;
    for (let i = 3; i < result.data.length; i += 4) if (result.data[i] < 16) clear++;
    return clear / (result.width * result.height);
  }, [result]);

  useEffect(() => {
    if (!canvas.current || !source || !result) return;
    const shown = original ? source.preview : result;
    canvas.current.width = shown.width; canvas.current.height = shown.height;
    canvas.current.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(shown.data), shown.width, shown.height), 0, 0);
  }, [source, result, original]);

  if (!source || !result) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title={preset.title} formats={preset.formats} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const pickAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect(), p = source.preview;
    const x = Math.min(p.width - 1, Math.floor(((event.clientX - rect.left) / rect.width) * p.width)), y = Math.min(p.height - 1, Math.floor(((event.clientY - rect.top) / rect.height) * p.height));
    const i = (y * p.width + x) * 4;
    set("key", toHex([p.data[i], p.data[i + 1], p.data[i + 2]]));
    setPicking(false);
  };
  const save = async () => {
    setBusy(true); setError("");
    try {
      const pixels = pixelsOf(source.image, Infinity);
      const full = await runInWorker("cutout", [pixels, s, preset.mode], { transfer: [pixels.data.buffer] });
      const out = document.createElement("canvas");
      out.width = full.width; out.height = full.height;
      out.getContext("2d")!.putImageData(new ImageData(full.data, full.width, full.height), 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, s.format, 0.95));
      if (!blob) throw new Error("The image could not be saved.");
      downloadBlob(blob, (source.file.name.replace(/\.[^.]+$/, "") || "image") + (preset.mode === "ink" ? "-signature" : "-transparent") + "." + s.format.split("/")[1]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The image could not be saved."); }
    finally { setBusy(false); }
  };
  const backdrops: Record<Backdrop, string> = { checker: "checkerboard", white: "bg-white", black: "bg-zinc-950", pink: "bg-fuchsia-500" };

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{source.file.name}</span>}>
        <button type="button" className={linkButton} aria-pressed={original} onPointerDown={() => setOriginal(true)} onPointerUp={() => setOriginal(false)} onPointerLeave={() => setOriginal(false)}
          onKeyDown={(event) => { if (event.key === " " || event.key === "Enter") setOriginal(true); }} onKeyUp={() => setOriginal(false)}><Eye aria-hidden="true" />Hold to compare</button>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className={cx("grid min-h-64 place-items-center p-4", backdrops[backdrop])}>
        <canvas ref={canvas} role="img" aria-label={original ? "Original image" : "Result with transparent background"} onPointerDown={picking ? pickAt : undefined}
          className={cx("h-auto max-h-[70svh] w-auto max-w-full", picking && "cursor-crosshair")} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-sm">
        <span className="text-muted" role="status">{Math.round(removed * 100)}% transparent{s.trim && ` · trimmed to ${result.width} × ${result.height} (preview)`}</span>
        {/* Nearly everything gone usually means the subject's color was taken for the background. */}
        {removed > 0.95 && <p className="w-full rounded-lg bg-danger-soft px-3 py-2 text-ink">Almost the whole image was removed. Use <strong>Pick</strong> to choose the background color yourself, or lower the tolerance.</p>}
        <span className="flex items-center gap-1.5 text-muted">Check edges on
          {(Object.keys(backdrops) as Backdrop[]).map((value) => <button key={value} type="button" aria-label={value + " background"} aria-pressed={backdrop === value} onClick={() => setBackdrop(value)}
            className={cx("size-7 rounded-md border-2", backdrop === value ? "border-brand" : "border-line-strong", backdrops[value])} />)}
        </span>
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Settings" />
      <div className="grid gap-4 p-4">
        {preset.mode === "color" && <>
          <div className="flex flex-wrap items-end gap-2">
            <ColorField label="Background color" value={s.key} onChange={(value) => set("key", value)} />
            <button type="button" className={button(picking ? "primary" : "secondary")} aria-pressed={picking} onClick={() => setPicking(!picking)}><Pipette aria-hidden="true" />{picking ? "Click the image" : "Pick"}</button>
          </div>
          {slug === "remove-background" && <button type="button" className={cx(linkButton, "-mt-2 w-fit")} onClick={() => set("key", toHex(borderColor(source.preview)))}>Detect from edges again</button>}
          <RangeField label="Tolerance" value={s.tolerance} min={0} max={60} unit="%" onChange={(value) => set("tolerance", value)} scale={["Exact color", "Similar colors"]} />
          <RangeField label="Edge softness" value={s.softness} min={0} max={40} unit="%" onChange={(value) => set("softness", value)} />
          <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={s.contiguous} onChange={(event) => set("contiguous", event.target.checked)} />
            <span>Only the outer background<span className="block text-muted">Keeps the same color inside your subject, like white eyes or text.</span></span></label>
        </>}
        {preset.mode === "screen" && <>
          <Segmented label="Screen" value={s.screen} options={[["green", "Green"], ["blue", "Blue"]]} onChange={(value) => set("screen", value)} />
          <RangeField label="Threshold" value={s.threshold} min={0} max={60} unit="%" onChange={(value) => set("threshold", value)} scale={["Remove more", "Keep more"]} />
          <RangeField label="Edge softness" value={s.softness} min={1} max={60} unit="%" onChange={(value) => set("softness", value)} />
          <RangeField label="Spill removal" value={s.spill} min={0} max={100} unit="%" onChange={(value) => set("spill", value)} />
        </>}
        {preset.mode === "ink" && <>
          <RangeField label="Ink threshold" value={s.ink} min={40} max={240} unit="" onChange={(value) => set("ink", value)} scale={["Only darkest ink", "Lighter strokes too"]} />
          <RangeField label="Edge smoothing" value={s.smooth} min={1} max={80} unit="" onChange={(value) => set("smooth", value)} />
          <Segmented label="Ink color" value={s.inkColor} options={[["original", "Original"], ["black", "Black"], ["blue", "Blue"], ["custom", "Custom"]]} onChange={(value) => set("inkColor", value)} />
          {s.inkColor === "custom" && <ColorField label="Custom ink" value={s.customInk} onChange={(value) => set("customInk", value)} />}
          <p className={subtle}>Photographed in shadow? Raise the threshold until the strokes are solid, then lower it if paper spots appear.</p>
        </>}
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.trim} onChange={(event) => set("trim", event.target.checked)} />Trim empty space around the result</label>
        <Segmented label="Save as" value={s.format} options={[["image/png", "PNG"], ["image/webp", "WebP"]]} onChange={(value) => set("format", value)} />
        <button type="button" className={button("primary")} disabled={busy} onClick={() => { void save(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download transparent {s.format === "image/png" ? "PNG" : "WebP"}</button>
        <p className={subtle}>Works best on plain, even backgrounds. Busy photo backgrounds, like a person in a room, need an AI cut-out model, which this tool doesn’t use.</p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
