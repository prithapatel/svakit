"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, ImagePlus, LoaderCircle } from "lucide-react";
import { isImageFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { applyEffect, defaultParams, looks } from "@/lib/image-effects";
import { effectPipeline } from "@/lib/pixel-jobs";
import { runInWorker } from "@/lib/work";
import type { EffectId, Look, Params, Pixels, Vision } from "@/lib/image-effects";
import { Alert, button, ColorField, cx, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-effect" }>["slug"];
type Mode = "single" | "all" | "looks" | "vision-grid";
type Preset = { effect: EffectId; mode?: Mode; params?: Partial<Params>; title: string; formats: string };

const effects: [EffectId, string][] = [
  ["grayscale", "Grayscale"], ["sepia", "Sepia"], ["invert", "Invert"], ["duotone", "Duotone"], ["posterize", "Posterize"], ["threshold", "Black & white"],
  ["emboss", "Emboss"], ["edges", "Edge detection"], ["sketch", "Pencil sketch"], ["halftone", "Halftone dots"], ["pixelate", "Pixelate"], ["colorize", "Colorize"],
  ["vignette", "Vignette"], ["grain", "Film grain"], ["gamma", "Gamma"], ["sharpen", "Sharpen"], ["blur", "Blur"], ["solarize", "Solarize"],
  ["brightness", "Brightness & contrast"], ["hue", "Hue shift"], ["temperature", "Warm / cool"],
];
const visions: [Vision, string, string][] = [
  ["protanopia", "Protanopia", "No red cones (about 1% of men)"], ["deuteranopia", "Deuteranopia", "No green cones (about 1% of men)"],
  ["tritanopia", "Tritanopia", "No blue cones (rare)"], ["achromatopsia", "Achromatopsia", "No color vision (very rare)"],
];
const p = (effect: EffectId, title: string, formats: string, params?: Partial<Params>, mode?: Mode): Preset => ({ effect, title, formats, params, mode });
const presets: Record<Slug, Preset> = {
  "grayscale-image": p("grayscale", "Drop an image to make it grayscale", "Turn color photos into black-and-white shades, with an adjustable strength."),
  "sepia-filter": p("sepia", "Drop an image for a sepia tone", "Give photos a warm, old-fashioned brown tone."),
  "invert-image": p("invert", "Drop an image to invert its colors", "Turn colors into their opposites, like a photo negative."),
  "blur-image": p("blur", "Drop an image to blur it", "Soften an image, from a gentle blur to fully unrecognizable.", { radius: 8 }),
  "sharpen-image": p("sharpen", "Drop an image to sharpen it", "Make soft or slightly blurry photos crisper.", { amount: 40 }),
  "hue-shift": p("hue", "Drop an image to shift its hues", "Rotate every color around the color wheel."),
  "gamma-correction": p("gamma", "Drop an image to correct gamma", "Brighten dark midtones or darken washed-out ones without clipping highlights.", { gamma: 1.4 }),
  "posterize-image": p("posterize", "Drop an image to posterize it", "Reduce each color channel to a few flat levels for a poster look."),
  "threshold-image": p("threshold", "Drop an image to make it pure black and white", "Every pixel becomes black or white, great for scans, stamps, and stencils."),
  "solarize-image": p("solarize", "Drop an image to solarize it", "Invert the brightest tones for a surreal darkroom effect."),
  "emboss-image": p("emboss", "Drop an image to emboss it", "Make edges look raised, like stamped metal or paper."),
  "edge-detection": p("edges", "Drop an image to find its edges", "Outline the shapes in a photo, as light lines on black or dark lines on white."),
  "vignette-effect": p("vignette", "Drop an image to add a vignette", "Darken the corners to draw the eye to the center."),
  "film-grain": p("grain", "Drop an image to add film grain", "Add analog film texture to clean digital photos.", { amount: 30 }),
  "duotone-generator": p("duotone", "Drop an image for a duotone effect", "Map shadows and highlights to two colors of your choice."),
  "colorize-image": p("colorize", "Drop an image to colorize it", "Tint the whole image with a single color."),
  "image-pixelate": p("pixelate", "Drop an image to pixelate it", "Turn an image into big square blocks.", { size: 16 }),
  "pixel-art-maker": p("pixelart" as EffectId, "Drop an image to turn it into pixel art", "Big pixels and a limited palette for a retro game look.", { size: 12, levels: 5 }),
  "photo-to-sketch": p("sketch", "Drop a photo to turn it into a pencil sketch", "Turn photos into soft pencil drawings.", { radius: 10 }),
  "halftone-generator": p("halftone", "Drop an image for a halftone effect", "Recreate the dot pattern of printed newspapers and comics.", { size: 10 }),
  "image-effects": p("duotone", "Drop an image to apply effects", "Twenty-one effects, from grayscale and duotone to pencil sketch and halftone.", undefined, "all"),
  "image-filters": p("look", "Drop an image to try filters", "One-click looks such as Cinematic, Vintage, Noir, and Film, with adjustable strength.", undefined, "looks"),
  "color-blindness-simulator": p("colorblind", "Drop an image to see it with color blindness", "Check how people with color vision deficiencies see a design, photo, or chart."),
  "image-color-blindness": p("colorblind", "Drop an image to check it for color blindness", "See your image through four types of color vision side by side.", undefined, "vision-grid"),
};
const duotones: [string, string][] = [["#1e1b4b", "#fde68a"], ["#0f172a", "#38bdf8"], ["#3b0764", "#f472b6"], ["#052e16", "#a3e635"], ["#7f1d1d", "#fdba74"], ["#111827", "#f9fafb"]];
const maxPreview = 1000;

function readPixels(source: ImageBitmap, maxSide: number): Pixels {
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * scale)); canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return { data: image.data, width: image.width, height: image.height };
}

function Swatch({ pixels, className, label }: { pixels: Pixels | null; className?: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !pixels) return;
    surface.width = pixels.width; surface.height = pixels.height;
    surface.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
  }, [pixels]);
  return <canvas ref={canvas} role="img" aria-label={label} className={className} />;
}

export function ImageEffectTool({ tool }: { tool: Extract<Tool, { kind: "image-effect" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const mode = preset.mode ?? "single";
  const [file, setFile] = useState<File | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState("");
  const [effect, setEffect] = useState<EffectId>(preset.effect);
  const [params, setParams] = useState<Params>({ ...defaultParams, ...preset.params });
  const [strength, setStrength] = useState(100);
  const [holding, setHolding] = useState(false);
  const [choice, setFormat] = useState<"same" | "image/png" | "image/jpeg" | "image/webp">("same");
  const format: "image/png" | "image/jpeg" | "image/webp" = choice !== "same" ? choice
    : file?.type === "image/jpeg" ? "image/jpeg" : file?.type === "image/webp" ? "image/webp" : "image/png";
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Params>(key: K, value: Params[K]) => setParams((current) => ({ ...current, [key]: value }));

  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([next]) => {
    setError("");
    void createImageBitmap(next).then((decoded) => { setBitmap((old) => { old?.close(); return decoded; }); setFile(next); })
      .catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });

  const original = useMemo(() => bitmap ? readPixels(bitmap, maxPreview) : null, [bitmap]);
  const thumb = useMemo(() => bitmap ? readPixels(bitmap, 140) : null, [bitmap]);
  const scale = original && bitmap ? original.width / bitmap.width : 1;
  // Sliders update at once; the preview follows as soon as it's computed (React shows the previous one meanwhile).
  const shownEffect = useDeferredValue(effect), shownParams = useDeferredValue(params), shownStrength = useDeferredValue(strength);
  const shown = useMemo(() => original && mode !== "vision-grid" ? effectPipeline(original, shownEffect, shownParams, scale, shownStrength) : null,
    [original, shownEffect, shownParams, scale, shownStrength, mode]);

  const lookThumbs = useMemo(() => mode === "looks" && thumb ? (Object.keys(looks) as Look[]).map((look) => [look, applyEffect(thumb, "look", { ...params, look }, thumb.width / (bitmap?.width ?? 1))] as const) : [], [mode, thumb, params, bitmap]);
  const visionTiles = useMemo(() => mode === "vision-grid" && original ? visions.map(([vision]) => [vision, applyEffect(original, "colorblind", { ...params, vision }, scale)] as const) : [], [mode, original, params, scale]);

  const exportImage = useCallback(async (overrides?: Partial<Params>) => {
    if (!bitmap || !file) return;
    setBusy(true);
    try {
      if (bitmap.width * bitmap.height > 64_000_000) throw new Error("This image is too large to process here.");
      const full = readPixels(bitmap, Math.max(bitmap.width, bitmap.height));
      const done = await runInWorker("effect", [full, effect, { ...params, ...overrides }, 1, strength], { transfer: [full.data.buffer] });
      const canvas = document.createElement("canvas");
      canvas.width = done.width; canvas.height = done.height;
      const context = canvas.getContext("2d")!;
      if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
      const layer = document.createElement("canvas");
      layer.width = done.width; layer.height = done.height;
      layer.getContext("2d")!.putImageData(new ImageData(done.data, done.width, done.height), 0, 0);
      context.drawImage(layer, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format, quality / 100));
      if (!blob) throw new Error("The image could not be saved.");
      const name = (file.name.replace(/\.[^.]+$/, "") || "image") + "-" + (overrides?.vision ?? (effect === "look" ? params.look : effect === "colorblind" ? params.vision : effect)) + "." + (format === "image/jpeg" ? "jpg" : format.split("/")[1]);
      downloadBlob(blob, name);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The image could not be saved."); }
    finally { setBusy(false); }
  }, [bitmap, file, effect, params, strength, format, quality]);

  if (!file || !bitmap) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title={preset.title} formats={preset.formats} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const controls = (() => {
    switch (effect as string) {
      case "blur": return <RangeField label="Blur radius" value={params.radius} min={1} max={60} unit=" px" onChange={(value) => set("radius", value)} />;
      case "sharpen": return <RangeField label="Amount" value={params.amount} min={0} max={100} unit="%" onChange={(value) => set("amount", value)} />;
      case "hue": return <RangeField label="Hue rotation" value={params.degrees} min={-180} max={180} unit="°" onChange={(value) => set("degrees", value)} />;
      case "gamma": return <RangeField label="Gamma" value={Math.round(params.gamma * 100)} min={20} max={300} unit="" onChange={(value) => set("gamma", value / 100)} scale={["Darker", "Brighter"]} />;
      case "posterize": return <RangeField label="Levels per color" value={params.levels} min={2} max={16} unit="" onChange={(value) => set("levels", value)} />;
      case "threshold": case "solarize": return <RangeField label="Threshold" value={params.threshold} min={0} max={255} unit="" onChange={(value) => set("threshold", value)} />;
      case "edges": return <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={params.inverted} onChange={(event) => set("inverted", event.target.checked)} />Dark lines on white</label>;
      case "vignette": return <RangeField label="Darkness" value={params.amount} min={0} max={100} unit="%" onChange={(value) => set("amount", value)} />;
      case "grain": return <RangeField label="Grain" value={params.amount} min={0} max={100} unit="%" onChange={(value) => set("amount", value)} />;
      case "duotone": return <div className="grid gap-3">
        <div role="group" className="flex flex-wrap gap-2" aria-label="Color pairs">{duotones.map(([a, b]) => <button key={a + b} type="button" aria-label={"Use " + a + " and " + b} onClick={() => setParams({ ...params, shadow: a, highlight: b })}
          className={cx("h-9 w-14 rounded-lg border-2", params.shadow === a && params.highlight === b ? "border-brand" : "border-transparent")} style={{ background: "linear-gradient(90deg," + a + "," + b + ")" }} />)}</div>
        <ColorField label="Shadows" value={params.shadow} onChange={(value) => set("shadow", value)} />
        <ColorField label="Highlights" value={params.highlight} onChange={(value) => set("highlight", value)} />
      </div>;
      case "colorize": return <ColorField label="Tint color" value={params.color} onChange={(value) => set("color", value)} />;
      case "pixelate": return <RangeField label="Block size" value={params.size} min={2} max={100} unit=" px" onChange={(value) => set("size", value)} />;
      case "pixelart": return <><RangeField label="Pixel size" value={params.size} min={2} max={60} unit=" px" onChange={(value) => set("size", value)} /><RangeField label="Colors per channel" value={params.levels} min={2} max={12} unit="" onChange={(value) => set("levels", value)} /></>;
      case "sketch": return <RangeField label="Pencil softness" value={params.radius} min={1} max={40} unit=" px" onChange={(value) => set("radius", value)} />;
      case "halftone": return <><RangeField label="Dot spacing" value={params.size} min={4} max={48} unit=" px" onChange={(value) => set("size", value)} />
        <Segmented label="Dots" value={params.mono ? "mono" : "color"} options={[["mono", "Black ink"], ["color", "Original colors"]]} onChange={(value) => set("mono", value === "mono")} /></>;
      case "brightness": return <><RangeField label="Brightness" value={params.brightness} min={-100} max={100} unit="" onChange={(value) => set("brightness", value)} />
        <RangeField label="Contrast" value={params.contrast} min={-100} max={100} unit="" onChange={(value) => set("contrast", value)} />
        <RangeField label="Saturation" value={params.saturation} min={-100} max={100} unit="" onChange={(value) => set("saturation", value)} /></>;
      case "temperature": return <RangeField label="Temperature" value={params.temperature} min={-100} max={100} unit="" onChange={(value) => set("temperature", value)} scale={["Cooler", "Warmer"]} />;
      case "colorblind": return <Field label="Color vision"><select value={params.vision} onChange={(event) => set("vision", event.target.value as Vision)}>{visions.map(([id, label, note]) => <option key={id} value={id}>{label}: {note}</option>)}</select></Field>;
      default: return null;
    }
  })();

  const exportBar = <div className="grid gap-3">
    <Segmented label="Save as" value={choice} options={[["same", "Same"], ["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]]} onChange={setFormat} />
    {format !== "image/png" && <RangeField label="Quality" value={quality} min={40} max={100} unit="%" onChange={setQuality} />}
    <button type="button" className={button("primary")} disabled={busy} onClick={() => { void exportImage(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download {bitmap.width} × {bitmap.height}</button>
  </div>;

  if (mode === "vision-grid") return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.name}</span>}><button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Replace</button></PanelHeader>
      <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
        <figure className="grid gap-1.5"><Swatch pixels={original} label="Original" className="checkerboard w-full rounded-xl" /><figcaption className="text-sm"><strong>Typical vision</strong></figcaption></figure>
        {visionTiles.map(([vision, pixels]) => { const info = visions.find(([id]) => id === vision)!; return <figure key={vision} className="grid gap-1.5">
          <Swatch pixels={pixels} label={"As seen with " + info[1]} className="checkerboard w-full rounded-xl" />
          <figcaption className="flex items-start justify-between gap-2 text-sm"><span><strong>{info[1]}</strong><span className="block text-muted">{info[2]}</span></span>
            <button type="button" className={button("ghost")} aria-label={"Download " + info[1] + " version"} disabled={busy} onClick={() => { void exportImage({ vision }); }}><Download aria-hidden="true" /></button></figcaption>
        </figure>; })}
      </div>
      <p className={subtle + " border-t border-line px-4 py-3"}>Simulations use the Machado (2009) model at full severity. Many people have milder forms. If two colors that carry meaning look alike here, add labels, patterns, or more contrast.</p>
    </Panel>
  </div>;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.name}</span>}>
        <button type="button" className={button("ghost", "select-none")} aria-pressed={holding} onPointerDown={() => setHolding(true)} onPointerUp={() => setHolding(false)} onPointerLeave={() => setHolding(false)}
          onKeyDown={(event) => { if (event.key === " " || event.key === "Enter") setHolding(true); }} onKeyUp={() => setHolding(false)}><Eye aria-hidden="true" />Hold to compare</button>
        <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className="checkerboard grid min-h-64 place-items-center p-3">
        <Swatch pixels={holding ? original : shown ?? original} label={holding ? "Original image" : "Image with the effect"} className="h-auto max-h-[70svh] w-auto max-w-full" />
      </div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title={mode === "looks" ? "Filters" : mode === "all" ? "Effect" : effects.find(([id]) => id === effect)?.[1] ?? "Settings"} />
      <div className="grid gap-4 p-4">
        {mode === "all" && <Field label="Effect"><select value={effect} onChange={(event) => setEffect(event.target.value as EffectId)}>{effects.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>}
        {mode === "looks" && <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Filter">
          {lookThumbs.map(([look, pixels]) => <button key={look} type="button" role="radio" aria-checked={params.look === look} onClick={() => set("look", look)}
            className={cx("grid gap-1 rounded-xl border-2 p-1 text-xs font-semibold", params.look === look ? "border-brand" : "border-transparent hover:bg-surface-2")}>
            <Swatch pixels={pixels} label="" className="aspect-square w-full rounded-lg object-cover" />{looks[look]}
          </button>)}
        </div>}
        {controls}
        <RangeField label="Strength" value={strength} min={0} max={100} unit="%" onChange={setStrength} />
        {exportBar}
        <p className={subtle}>The preview is scaled down; the download is full size.</p>
      </div>
    </Panel>
  </div>;
}
