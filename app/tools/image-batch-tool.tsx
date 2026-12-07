"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FlipHorizontal2, FlipVertical2, ImagePlus, LoaderCircle, RotateCcw, RotateCw, X } from "lucide-react";
import { isImageFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { defaultOptions, extensions, outputName, planImage, ratios, targetType } from "@/lib/image-batch";
import type { Anchor, BatchOptions, OutputFormat } from "@/lib/image-batch";
import { Alert, button, ColorField, cx, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-batch" }>["slug"];
type Section = "format" | "resize" | "rotate" | "crop" | "names" | "svg";
type Item = { id: number; file: File; url: string; width: number; height: number; error?: string };
type Output = { id: number; name: string; blob: Blob; width: number; height: number; kept: boolean };

const fromTo = (from: string, to: OutputFormat, title: string): Preset => ({ title, formats: "Drop one or many " + from + " images. Transparent areas get the background color you choose.", options: { format: to }, sections: ["format", "resize", "names"] });
type Preset = { title: string; formats: string; options: Partial<BatchOptions>; sections: Section[]; compare?: boolean };
const presets: Record<Slug, Preset> = {
  "avif-to-jpg": fromTo("AVIF", "image/jpeg", "Drop AVIF images to convert to JPG"),
  "avif-to-png": fromTo("AVIF", "image/png", "Drop AVIF images to convert to PNG"),
  "bmp-to-png": fromTo("BMP", "image/png", "Drop BMP images to convert to PNG"),
  "gif-to-png": { ...fromTo("GIF", "image/png", "Drop GIF images to convert to PNG"), formats: "Each GIF becomes a PNG of its first frame, with transparency kept." },
  "jpg-to-png": fromTo("JPG", "image/png", "Drop JPG images to convert to PNG"),
  "jpg-to-webp": fromTo("JPG", "image/webp", "Drop JPG images to convert to WebP"),
  "png-to-jpg": fromTo("PNG", "image/jpeg", "Drop PNG images to convert to JPG"),
  "png-to-webp": fromTo("PNG", "image/webp", "Drop PNG images to convert to WebP"),
  "webp-to-jpg": fromTo("WebP", "image/jpeg", "Drop WebP images to convert to JPG"),
  "webp-to-png": fromTo("WebP", "image/png", "Drop WebP images to convert to PNG"),
  "svg-to-png": { title: "Drop SVG files to convert to PNG", formats: "Vector graphics are drawn at the size you pick, so the PNG stays sharp.", options: { format: "image/png" }, sections: ["svg", "format", "names"] },
  "batch-convert": { title: "Drop images to convert", formats: "Convert a whole folder of images to PNG, JPEG, or WebP at once, optionally resized.", options: { format: "image/webp" }, sections: ["format", "resize", "names"] },
  "batch-compress": { title: "Drop images to compress", formats: "Shrink many photos at once. See the savings for each before downloading.", options: { format: "same", quality: 75, resize: "max", maxSide: 2560, skipLarger: true }, sections: ["format", "resize", "names"], compare: true },
  "image-optimizer": { title: "Drop an image to optimize", formats: "Find the smallest file that still looks good, with a before-and-after comparison.", options: { format: "image/webp", quality: 80, skipLarger: true }, sections: ["format", "resize", "names"], compare: true },
  "batch-resize": { title: "Drop images to resize", formats: "Resize many images to a maximum size, a percentage, or exact dimensions.", options: { resize: "max", maxSide: 1920 }, sections: ["resize", "format", "names"] },
  "batch-rotate": { title: "Drop images to rotate", formats: "Turn or mirror many images at once.", options: { turns: 1 }, sections: ["rotate", "format", "names"] },
  "batch-crop": { title: "Drop images to crop", formats: "Crop many images to the same shape, such as square or 16:9, from the center or an edge.", options: { ratio: 1 }, sections: ["crop", "resize", "format", "names"] },
  "image-transform": { title: "Drop images to rotate, flip, or crop", formats: "Apply the same rotation, mirroring, and crop to many images at once.", options: {}, sections: ["rotate", "crop", "format", "names"] },
  "batch-images": { title: "Drop images to process", formats: "Rotate, crop, resize, and convert many images in one go.", options: {}, sections: ["rotate", "crop", "resize", "format", "names"] },
};

let avif: Promise<boolean> | null = null;
/** Whether this browser can encode AVIF (most can decode it, few can encode). */
const canEncodeAvif = () => (avif ??= new Promise((resolve) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2;
  canvas.toBlob((blob) => resolve(blob?.type === "image/avif"), "image/avif", 0.5);
}));

const isSvg = (file: File) => file.type === "image/svg+xml" || /\.svg$/i.test(file.name);

/** Decodes any supported image. SVGs are drawn at `svgWidth` pixels wide so they stay sharp. */
async function decode(file: File, svgWidth?: number): Promise<ImageBitmap> {
  if (isSvg(file)) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const natural = { width: image.naturalWidth || 512, height: image.naturalHeight || 512 };
      const width = svgWidth ?? natural.width, height = Math.round(width * natural.height / natural.width);
      return await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
    } finally { URL.revokeObjectURL(url); }
  }
  try { return await createImageBitmap(file); }
  catch {
    const url = URL.createObjectURL(file);
    try { const image = new Image(); image.src = url; await image.decode(); return await createImageBitmap(image); }
    catch { throw new Error(/\.(heic|heif)$/i.test(file.name) ? "This browser can’t open HEIC photos. Try Safari, or export the photo as JPEG first." : "This image could not be opened."); }
    finally { URL.revokeObjectURL(url); }
  }
}

async function render(file: File, options: BatchOptions, svgWidth?: number): Promise<{ blob: Blob; width: number; height: number; type: string }> {
  const bitmap = await decode(file, svgWidth);
  try {
    const plan = planImage(bitmap, options);
    if (plan.output.width * plan.output.height > 64_000_000) throw new Error("The result would be too large. Choose a smaller size.");
    const type = targetType(options.format, file.type);
    const canvas = document.createElement("canvas");
    canvas.width = plan.output.width; canvas.height = plan.output.height;
    const context = canvas.getContext("2d")!;
    if (type === "image/jpeg") { context.fillStyle = options.background; context.fillRect(0, 0, canvas.width, canvas.height); }
    context.imageSmoothingQuality = "high";
    context.save();
    context.beginPath(); context.rect(plan.draw.x, plan.draw.y, plan.draw.width, plan.draw.height); context.clip();
    // Map the turned, cropped image into the draw box, then turn and mirror the source into that space.
    context.translate(plan.draw.x, plan.draw.y);
    context.scale(plan.draw.width / plan.crop.width, plan.draw.height / plan.crop.height);
    context.translate(-plan.crop.x, -plan.crop.y);
    context.translate(plan.turned.width / 2, plan.turned.height / 2);
    context.rotate((options.turns * Math.PI) / 2);
    context.scale(options.flipH ? -1 : 1, options.flipV ? -1 : 1);
    context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    context.restore();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, options.quality / 100));
    canvas.width = canvas.height = 1;
    if (!blob || blob.type !== type) throw new Error("This browser can’t save " + extensions[type].toUpperCase() + ". Choose another format.");
    return { blob, width: plan.output.width, height: plan.output.height, type };
  } finally { bitmap.close(); }
}

const formatBytes = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
let nextId = 1;

export function ImageBatchTool({ tool }: { tool: Extract<Tool, { kind: "image-batch" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [options, setOptions] = useState<BatchOptions>({ ...defaultOptions, ...preset.options });
  const [svgWidth, setSvgWidth] = useState(1024);
  const [avifSupported, setAvifSupported] = useState(false);
  const [preview, setPreview] = useState<{ id: number; key: string; url: string; bytes: number; width: number; height: number; error?: string } | null>(null);
  const [outputs, setOutputs] = useState<{ key: string; list: Output[] } | null>(null);
  const [progress, setProgress] = useState("");
  const [split, setSplit] = useState(50);
  const urls = useRef<string[]>([]);
  const set = <K extends keyof BatchOptions>(key: K, value: BatchOptions[K]) => setOptions((current) => ({ ...current, [key]: value }));

  useEffect(() => { void canEncodeAvif().then(setAvifSupported); }, []);
  useEffect(() => () => { for (const url of urls.current) URL.revokeObjectURL(url); }, []);

  const add = async (files: File[]) => {
    const added: Item[] = [];
    for (const file of files) {
      if (!isImageFile(file)) continue;
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      try { const bitmap = await decode(file); added.push({ id: nextId++, file, url, width: bitmap.width, height: bitmap.height }); bitmap.close(); }
      catch (cause) { added.push({ id: nextId++, file, url, width: 0, height: 0, error: cause instanceof Error ? cause.message : "Could not be opened." }); }
    }
    setItems((current) => [...current, ...added]);
    setSelected((current) => current ?? added.find((item) => !item.error)?.id ?? null);
  };
  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif,.svg,.bmp", allows: isImageFile, multiple: slug !== "image-optimizer", onFiles: (files) => { void add(files); } });

  const key = JSON.stringify([options, svgWidth, items.map((item) => item.id)]);
  const current = items.find((item) => item.id === selected && !item.error) ?? items.find((item) => !item.error) ?? null;
  const previewKey = current ? key + ":" + current.id : "";

  // Live preview of the selected image with the current settings.
  useEffect(() => {
    if (!current) return;
    let active = true;
    const timer = setTimeout(() => {
      void render(current.file, options, isSvg(current.file) ? svgWidth : undefined).then((result) => {
        if (!active) return;
        const url = URL.createObjectURL(result.blob);
        urls.current.push(url);
        setPreview({ id: current.id, key: previewKey, url, bytes: result.blob.size, width: result.width, height: result.height });
      }).catch((cause) => { if (active) setPreview({ id: current.id, key: previewKey, url: "", bytes: 0, width: 0, height: 0, error: cause instanceof Error ? cause.message : "This image could not be processed." }); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [current, options, svgWidth, previewKey]);

  const processAll = async () => {
    const list: Output[] = [];
    const taken = new Set<string>();
    const usable = items.filter((item) => !item.error);
    for (const [index, item] of usable.entries()) {
      setProgress("Processing " + (index + 1) + " of " + usable.length + "…");
      try {
        const result = await render(item.file, options, isSvg(item.file) ? svgWidth : undefined);
        const sameType = result.type === item.file.type;
        // Only fall back to the original when nothing visible changed: same format, size, and orientation.
        const unchanged = result.width === item.width && result.height === item.height && !options.turns && !options.flipH && !options.flipV;
        const keep = options.skipLarger && sameType && unchanged && result.blob.size >= item.file.size;
        const blob = keep ? item.file : result.blob;
        list.push({ id: item.id, name: outputName(item.file.name, keep ? (item.file.name.split(".").pop() ?? "img") : extensions[result.type as keyof typeof extensions], keep ? "" : options.suffix, taken), blob, width: result.width, height: result.height, kept: keep });
      } catch (cause) {
        setItems((all) => all.map((other) => other.id === item.id ? { ...other, error: cause instanceof Error ? cause.message : "Could not be processed." } : other));
      }
    }
    setProgress("");
    setOutputs({ key, list });
    if (list.length === 1) downloadBlob(list[0].blob, list[0].name);
  };
  const downloadZip = async () => {
    if (!outputs) return;
    const { zipSync } = await import("fflate");
    const entries: Record<string, Uint8Array> = {};
    for (const output of outputs.list) entries[output.name] = new Uint8Array(await output.blob.arrayBuffer());
    downloadBlob(new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" }), "images.zip");
  };

  const formatChoices = useMemo(() => [
    ...(slug.startsWith("batch") || slug === "image-optimizer" || slug === "batch-images" || slug === "image-transform" ? [["same", "Same"] as [OutputFormat, string]] : []),
    ["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"], ...(avifSupported ? [["image/avif", "AVIF"] as [OutputFormat, string]] : []),
  ] as [OutputFormat, string][], [slug, avifSupported]);

  if (!items.length) return <FileDrop tool={tool} intake={intake} action={slug === "image-optimizer" ? "Choose image" : "Choose images"} title={preset.title} formats={preset.formats} />;

  const ready = outputs?.key === key ? outputs.list : null;
  const usable = items.filter((item) => !item.error).length;
  const totalIn = ready ? items.filter((item) => ready.some((output) => output.id === item.id)).reduce((sum, item) => sum + item.file.size, 0) : 0;
  const totalOut = ready ? ready.reduce((sum, output) => sum + output.blob.size, 0) : 0;
  const shown = preview && preview.key === previewKey ? preview : null;
  const type = current ? targetType(options.format, current.file.type) : "image/png";
  const lossy = (options.format === "same" ? (current?.file.type ?? "") : options.format) !== "image/png";
  const saved = shown && current ? Math.round((1 - shown.bytes / current.file.size) * 100) : 0;

  const sections: Record<Section, React.ReactNode> = {
    svg: <div className="grid gap-2" key="svg">
      <Field label="PNG width" hint={current ? "Height follows the drawing’s proportions." : undefined}>
        <select value={svgWidth} onChange={(event) => setSvgWidth(Number(event.target.value))}>{[256, 512, 1024, 2048, 4096].map((width) => <option key={width} value={width}>{width} px</option>)}</select>
      </Field>
    </div>,
    format: <div className="grid gap-3" key="format">
      <Segmented label="Output format" value={options.format} options={formatChoices} onChange={(value) => set("format", value)} />
      {lossy ? <RangeField label="Quality" value={options.quality} min={1} max={100} unit="%" onChange={(value) => set("quality", value)} scale={["Smaller file", "Better quality"]} />
        : <p className={subtle}>PNG is lossless, so there is no quality setting.</p>}
      {type === "image/jpeg" && current?.file.type !== "image/jpeg" && <ColorField label="Background for transparent areas" value={options.background} onChange={(value) => set("background", value)} />}
      {preset.compare && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={options.skipLarger} onChange={(event) => set("skipLarger", event.target.checked)} />Keep the original if the result isn’t smaller</label>}
    </div>,
    resize: <div className="grid gap-3" key="resize">
      <Segmented label="Resize" value={options.resize} options={[["none", "None"], ["max", "Max size"], ["percent", "Percent"], ["exact", "Exact"]]} onChange={(value) => set("resize", value)} />
      {options.resize === "max" && <Field label="Longest side" hint="Smaller images are left as they are."><select value={options.maxSide} onChange={(event) => set("maxSide", Number(event.target.value))}>{[4096, 2560, 1920, 1600, 1280, 1080, 800, 640, 320].map((side) => <option key={side} value={side}>{side} px</option>)}</select></Field>}
      {options.resize === "percent" && <RangeField label="Scale" value={options.percent} min={5} max={200} unit="%" onChange={(value) => set("percent", value)} />}
      {options.resize === "exact" && <div className="grid grid-cols-2 gap-3">
        <Field label="Width (px)"><input type="number" min={1} max={8192} value={options.width} onChange={(event) => set("width", Math.min(8192, Math.max(1, event.target.valueAsNumber || 1)))} /></Field>
        <Field label="Height (px)"><input type="number" min={1} max={8192} value={options.height} onChange={(event) => set("height", Math.min(8192, Math.max(1, event.target.valueAsNumber || 1)))} /></Field>
        <div className="col-span-2"><Segmented label="Fit" value={options.fit} options={[["contain", "Fit inside"], ["cover", "Fill and crop"], ["stretch", "Stretch"]]} onChange={(value) => set("fit", value)} /></div>
      </div>}
    </div>,
    rotate: <div className="grid gap-2" key="rotate">
      <span className="text-sm font-semibold">Rotate and flip <span className="font-normal text-muted">({options.turns * 90}°{options.flipH ? ", mirrored" : ""}{options.flipV ? ", flipped" : ""})</span></span>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button("secondary")} onClick={() => set("turns", ((options.turns + 3) % 4) as BatchOptions["turns"])}><RotateCcw aria-hidden="true" />Left</button>
        <button type="button" className={button("secondary")} onClick={() => set("turns", ((options.turns + 1) % 4) as BatchOptions["turns"])}><RotateCw aria-hidden="true" />Right</button>
        <button type="button" aria-pressed={options.flipH} className={button(options.flipH ? "primary" : "secondary")} onClick={() => set("flipH", !options.flipH)}><FlipHorizontal2 aria-hidden="true" />Mirror</button>
        <button type="button" aria-pressed={options.flipV} className={button(options.flipV ? "primary" : "secondary")} onClick={() => set("flipV", !options.flipV)}><FlipVertical2 aria-hidden="true" />Flip</button>
      </div>
    </div>,
    crop: <div className="grid gap-3" key="crop">
      <div className="grid gap-1.5 text-sm font-semibold">Crop to shape
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Crop to shape">
          {ratios.map(([label, value]) => <button key={label} type="button" role="radio" aria-checked={options.ratio === value} onClick={() => set("ratio", value)}
            className={cx("min-h-10 rounded-lg border px-3 font-semibold", options.ratio === value ? "border-brand bg-brand text-brand-ink" : "border-line-strong hover:bg-surface-2")}>{label}</button>)}
        </div>
      </div>
      {options.ratio !== null && <Segmented label="Keep" value={options.anchor} options={[["center", "Center"], ["top", "Top"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"]] as [Anchor, string][]} onChange={(value) => set("anchor", value)} />}
    </div>,
    names: <Field key="names" label="File name suffix" hint={"Example: " + (current ? outputName(current.file.name, extensions[type], options.suffix, new Set()) : "photo.webp")}>
      <input type="text" value={options.suffix} placeholder="e.g. -small" onChange={(event) => set("suffix", event.target.value)} />
    </Field>,
  };

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
    {intake.input}
    <div className="grid gap-3">
      <Panel>
        <PanelHeader title="Preview">
          {current && <span className="text-sm text-muted [overflow-wrap:anywhere]">{current.file.name}</span>}
        </PanelHeader>
        <div className="grid gap-3 p-4">
          {!current ? <Alert>None of these images could be opened.</Alert>
            : shown?.error ? <Alert>{shown.error}</Alert>
            : <div className="checkerboard relative grid min-h-64 place-items-center overflow-hidden rounded-xl">
              {!shown ? <LoaderCircle className="size-6 animate-spin text-muted" aria-label="Preparing preview" />
                : preset.compare ? <div className="relative max-h-[60svh] w-full" style={{ aspectRatio: shown.width + " / " + shown.height }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                  <img src={current.url} alt="Original" className="absolute inset-0 size-full object-contain" />
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                  <img src={shown.url} alt="Result" className="absolute inset-0 size-full object-contain" style={{ clipPath: "inset(0 0 0 " + split + "%)" }} />
                  <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: split + "%" }} aria-hidden="true" />
                  <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">Original</span>
                  <span className="absolute top-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">Result</span>
                </div>
                // eslint-disable-next-line @next/next/no-img-element -- local preview
                : <img src={shown.url} alt={"Result preview of " + current.file.name} className="max-h-[60svh] max-w-full object-contain" />}
            </div>}
          {preset.compare && shown && !shown.error && <label className="grid gap-1 text-sm font-semibold">Compare
            <input className="range" type="range" min={0} max={100} value={split} onChange={(event) => setSplit(Number(event.target.value))} aria-label="Compare original and result" style={{ "--fill": split + "%" } as React.CSSProperties} />
          </label>}
          {current && shown && !shown.error && <dl className="grid grid-cols-3 gap-2 text-sm" role="status">
            <div className="rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">Original</dt><dd className="font-bold tabular-nums">{formatBytes(current.file.size)}<span className="block text-xs font-normal text-muted">{current.width} × {current.height}</span></dd></div>
            <div className="rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">Result</dt><dd className="font-bold tabular-nums">{formatBytes(shown.bytes)}<span className="block text-xs font-normal text-muted">{shown.width} × {shown.height}</span></dd></div>
            {isSvg(current.file)
              ? <div className="rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">Scale</dt><dd className="font-bold tabular-nums">{current.width ? Math.round((shown.width / current.width) * 10) / 10 + "×" : "—"}</dd></div>
              : <div className="rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">Change</dt><dd className={cx("font-bold tabular-nums", saved > 0 ? "text-success" : saved < 0 ? "text-danger" : "")}>{saved > 0 ? "−" + saved + "%" : saved < 0 ? "+" + Math.abs(saved) + "%" : "Same"}</dd></div>}
          </dl>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title={items.length + (items.length === 1 ? " image" : " images")}>
          <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />{slug === "image-optimizer" ? "Replace" : "Add images"}</button>
          {items.length > 1 && <button type="button" className={linkButton} onClick={() => { setItems([]); setSelected(null); setOutputs(null); }}><X aria-hidden="true" />Clear</button>}
        </PanelHeader>
        <ul className="grid max-h-[22rem] gap-1 overflow-auto p-2">
          {items.map((item) => {
            const output = ready?.find((entry) => entry.id === item.id);
            return <li key={item.id} className={cx("flex items-center gap-3 rounded-xl p-2", item.id === current?.id && "bg-surface-2")}>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setSelected(item.id)} aria-current={item.id === current?.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local thumbnail */}
                <img src={item.url} alt="" className="checkerboard size-12 shrink-0 rounded-lg object-cover" />
                <span className="min-w-0">
                  <strong className="block truncate text-sm">{item.file.name}</strong>
                  <span className={cx("block text-xs", item.error ? "text-danger" : "text-muted")}>{item.error ?? (formatBytes(item.file.size) + " · " + item.width + " × " + item.height + (output ? " → " + formatBytes(output.blob.size) + (output.kept ? " (original kept)" : "") : ""))}</span>
                </span>
              </button>
              {output && <button type="button" className={button("ghost")} aria-label={"Download " + output.name} onClick={() => downloadBlob(output.blob, output.name)}><Download aria-hidden="true" /></button>}
              <button type="button" className={button("ghost")} aria-label={"Remove " + item.file.name} onClick={() => { setItems(items.filter((other) => other.id !== item.id)); if (selected === item.id) setSelected(null); }}><X aria-hidden="true" /></button>
            </li>;
          })}
        </ul>
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Settings" />
      <div className="grid gap-5 p-4">
        {preset.sections.map((section) => sections[section])}
        <button type="button" className={button("primary")} disabled={!usable || Boolean(progress)} onClick={() => { void processAll(); }}>
          {progress ? <><LoaderCircle className="animate-spin" aria-hidden="true" />{progress}</> : <><Download aria-hidden="true" />{usable === 1 ? "Download image" : "Process " + usable + " images"}</>}
        </button>
        {ready && ready.length > 1 && <div className="grid gap-2 rounded-xl bg-surface-2 p-3 text-sm" role="status">
          <p><strong>{ready.length} images ready</strong> · {formatBytes(totalIn)} → {formatBytes(totalOut)}{totalIn > totalOut ? " (" + Math.round((1 - totalOut / totalIn) * 100) + "% smaller)" : ""}</p>
          <button type="button" className={button("primary")} onClick={() => { void downloadZip(); }}><Download aria-hidden="true" />Download all (ZIP)</button>
        </div>}
        <p className={subtle}>Saving re-encodes each image, which also removes hidden metadata such as camera details and GPS location. Animated GIFs and WebPs keep only their first frame.</p>
      </div>
    </Panel>
  </div>;
}
