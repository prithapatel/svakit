"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, LoaderCircle, X } from "lucide-react";
import { isImageFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { placements, wrapText } from "@/lib/image-compose";
import type { Position } from "@/lib/image-compose";
import { Alert, button, ColorField, cx, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-text" }>["slug"];
type Style = "meme" | "caption" | "text" | "watermark";
type Font = "impact" | "sans" | "serif" | "mono" | "hand";
type Settings = {
  style: Style; top: string; bottom: string; caption: string; text: string; font: Font; size: number; bold: boolean; uppercase: boolean;
  color: string; outline: boolean; outlineColor: string; box: boolean; boxColor: string; position: Position; barAbove: boolean; barColor: string;
  opacity: number; rotation: number; logo: ImageBitmap | null; useLogo: boolean;
};

const fonts: Record<Font, [string, string]> = {
  impact: ["Impact (meme)", "Impact, 'Haettenschweiler', 'Arial Narrow Bold', 'Arial Black', sans-serif"],
  sans: ["Sans", "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"],
  serif: ["Serif", "Georgia, 'Times New Roman', serif"],
  mono: ["Mono", "ui-monospace, Consolas, 'Courier New', monospace"],
  hand: ["Handwritten", "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive"],
};
const presets: Record<Slug, { title: string; formats: string; settings: Partial<Settings>; styles: Style[] }> = {
  "meme-generator": { title: "Drop an image to make a meme", formats: "Classic top and bottom text, a caption bar, or free text.", settings: { style: "meme" }, styles: ["meme", "caption", "text"] },
  "add-caption": { title: "Drop an image to add a caption", formats: "A clean caption bar above or below the image, sized to fit.", settings: { style: "caption", font: "sans", size: 5, uppercase: false, outline: false, color: "#111111" }, styles: ["caption"] },
  "add-text-to-image": { title: "Drop an image to add text", formats: "Place text anywhere, with any font, color, outline, or background box.", settings: { style: "text", font: "sans", size: 7, uppercase: false, outline: false, box: true }, styles: ["text"] },
  "image-watermark": { title: "Drop images to watermark", formats: "Add text or a logo to one image or many, in a corner or tiled across.", settings: { style: "watermark", font: "sans", size: 4, uppercase: false, outline: false, color: "#ffffff", opacity: 60, position: "bottom-right" }, styles: ["watermark"] },
};
const base: Settings = {
  style: "meme", top: "When the code works", bottom: "On the first try", caption: "Write your caption here", text: "Your text", font: "impact", size: 9, bold: true, uppercase: true,
  color: "#ffffff", outline: true, outlineColor: "#000000", box: false, boxColor: "#000000", position: "center", barAbove: true, barColor: "#ffffff",
  opacity: 100, rotation: -30, logo: null, useLogo: false,
};
const grid: Position[] = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"];

function render(canvas: HTMLCanvasElement, image: ImageBitmap, s: Settings, scale: number, watermarkText: string) {
  const W = image.width, size = Math.max(8, (W * s.size) / 100), family = fonts[s.font][1];
  const font = (px: number) => (s.bold ? "700 " : "400 ") + px + "px " + family;
  const measureContext = canvas.getContext("2d")!;
  const lines = (text: string, max: number, px: number) => { measureContext.font = font(px); return wrapText(s.uppercase ? text.toUpperCase() : text, max, (value) => measureContext.measureText(value).width); };
  // Caption bars grow the canvas.
  const captionLines = s.style === "caption" ? lines(s.caption, W * 0.9, size) : [];
  const barHeight = s.style === "caption" ? Math.round(captionLines.length * size * 1.25 + size * 1.2) : 0;
  const H = image.height + barHeight;
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  const imageY = s.style === "caption" && s.barAbove ? barHeight : 0;
  if (s.style === "caption") { c.fillStyle = s.barColor; c.fillRect(0, s.barAbove ? 0 : image.height, W, barHeight); }
  c.drawImage(image, 0, imageY);
  const paint = (text: string, x: number, y: number) => {
    if (s.outline) { c.lineJoin = "round"; c.miterLimit = 2; c.lineWidth = Math.max(2, c.measureText("M").width * 0.16); c.strokeStyle = s.outlineColor; c.strokeText(text, x, y); }
    c.fillStyle = s.color; c.fillText(text, x, y);
  };
  c.textAlign = "center"; c.textBaseline = "top"; c.font = font(size);
  if (s.style === "meme") {
    const top = lines(s.top, W * 0.92, size), bottom = lines(s.bottom, W * 0.92, size);
    top.forEach((line, index) => paint(line, W / 2, size * 0.35 + index * size * 1.1));
    bottom.forEach((line, index) => paint(line, W / 2, H - size * 0.35 - (bottom.length - index) * size * 1.1));
  } else if (s.style === "caption") {
    const startY = (s.barAbove ? 0 : image.height) + (barHeight - captionLines.length * size * 1.25) / 2 + size * 0.1;
    captionLines.forEach((line, index) => paint(line, W / 2, startY + index * size * 1.25));
  } else if (s.style === "text") {
    const text = lines(s.text, W * 0.9, size), widths = text.map((line) => c.measureText(line).width);
    const blockW = Math.max(...widths) + size * (s.box ? 0.8 : 0), blockH = text.length * size * 1.2 + size * (s.box ? 0.5 : 0);
    const [spot] = placements({ width: W, height: H }, { width: blockW, height: blockH }, s.position === "tile" ? "center" : s.position, W * 0.04);
    if (s.box) { c.globalAlpha = 0.65; c.fillStyle = s.boxColor; c.beginPath(); c.roundRect(spot.x, spot.y, blockW, blockH, size * 0.25); c.fill(); c.globalAlpha = 1; }
    text.forEach((line, index) => paint(line, spot.x + blockW / 2, spot.y + size * (s.box ? 0.25 : 0) + index * size * 1.2));
  } else {
    c.globalAlpha = s.opacity / 100;
    let item: { width: number; height: number };
    const logo = s.useLogo ? s.logo : null;
    if (logo) { const w = (W * s.size * 4) / 100; item = { width: w, height: (w * logo.height) / logo.width }; }
    else { c.font = font(size); item = { width: c.measureText(watermarkText).width, height: size }; }
    const spots = placements({ width: W, height: H }, item, s.position, W * 0.03);
    for (const spot of spots) {
      c.save();
      c.translate(spot.x + item.width / 2, spot.y + item.height / 2);
      if (s.position === "tile") c.rotate((s.rotation * Math.PI) / 180);
      c.shadowColor = "rgb(0 0 0 / 0.45)"; c.shadowBlur = size * 0.2;
      if (logo) c.drawImage(logo, -item.width / 2, -item.height / 2, item.width, item.height);
      else { c.textBaseline = "middle"; c.fillStyle = s.color; c.fillText(watermarkText, 0, 0); }
      c.restore();
    }
    c.globalAlpha = 1;
  }
}

type Item = { id: number; file: File; image: ImageBitmap };
let nextId = 1;

export function ImageTextTool({ tool }: { tool: Extract<Tool, { kind: "image-text" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const watermark = slug === "image-watermark";
  const [items, setItems] = useState<Item[]>([]);
  const [s, setS] = useState<Settings>({ ...base, ...preset.settings, text: watermark ? "© Your Name" : base.text });
  const [format, setFormat] = useState<"same" | "image/png" | "image/jpeg" | "image/webp">(watermark ? "same" : "image/jpeg");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({ slug, accept: "image/*", allows: isImageFile, multiple: watermark, onFiles: (files) => {
    setError("");
    void Promise.all(files.filter(isImageFile).map(async (file) => ({ id: nextId++, file, image: await createImageBitmap(file) })))
      .then((added) => setItems((current) => watermark ? [...current, ...added] : added.slice(0, 1)))
      .catch(() => setError("An image could not be opened."));
  } });
  const first = items[0];

  useEffect(() => {
    if (!first || !preview.current) return;
    const frame = requestAnimationFrame(() => { if (preview.current) render(preview.current, first.image, s, Math.min(1, 1000 / Math.max(first.image.width, first.image.height)), s.text); });
    return () => cancelAnimationFrame(frame);
  }, [first, s]);

  if (!first) return <>
    <FileDrop tool={tool} intake={intake} action={watermark ? "Choose images" : "Choose image"} title={preset.title} formats={preset.formats} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const encode = async (item: Item) => {
    const canvas = document.createElement("canvas");
    render(canvas, item.image, s, 1, s.text);
    const type = format === "same" ? (["image/png", "image/jpeg", "image/webp"].includes(item.file.type) ? item.file.type : "image/png") : format;
    let output = canvas;
    if (type === "image/jpeg") { output = document.createElement("canvas"); output.width = canvas.width; output.height = canvas.height; const c = output.getContext("2d")!; c.fillStyle = "#fff"; c.fillRect(0, 0, output.width, output.height); c.drawImage(canvas, 0, 0); }
    const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, type, 0.92));
    if (!blob) throw new Error("The image could not be saved.");
    return { blob, name: (item.file.name.replace(/\.[^.]+$/, "") || "image") + "-" + (watermark ? "watermarked" : slug === "meme-generator" ? "meme" : "text") + "." + (type === "image/jpeg" ? "jpg" : type.split("/")[1]) };
  };
  const save = async () => {
    setBusy(true); setError("");
    try {
      if (items.length === 1) { const { blob, name } = await encode(first); downloadBlob(blob, name); return; }
      const { zipSync } = await import("fflate");
      const entries: Record<string, Uint8Array> = {};
      for (const item of items) { const { blob, name } = await encode(item); let unique = name; for (let n = 2; entries[unique]; n++) unique = name.replace(/(\.\w+)$/, " (" + n + ")$1"); entries[unique] = new Uint8Array(await blob.arrayBuffer()); }
      downloadBlob(new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" }), "watermarked.zip");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The images could not be saved."); }
    finally { setBusy(false); }
  };

  const fontControls = <>
    <Field label="Font"><select value={s.font} onChange={(event) => set("font", event.target.value as Font)}>{(Object.keys(fonts) as Font[]).map((id) => <option key={id} value={id}>{fonts[id][0]}</option>)}</select></Field>
    <RangeField label="Text size" value={s.size} min={2} max={20} unit="% of width" onChange={(value) => set("size", value)} />
    <div className="flex flex-wrap gap-x-4">
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.bold} onChange={(event) => set("bold", event.target.checked)} />Bold</label>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.uppercase} onChange={(event) => set("uppercase", event.target.checked)} />Uppercase</label>
      {s.style !== "watermark" && <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.outline} onChange={(event) => set("outline", event.target.checked)} />Outline</label>}
    </div>
    <div className="grid grid-cols-2 gap-3">
      <ColorField label="Text color" value={s.color} onChange={(value) => set("color", value)} />
      {s.outline && s.style !== "watermark" && <ColorField label="Outline" value={s.outlineColor} onChange={(value) => set("outlineColor", value)} />}
    </div>
  </>;
  const positionGrid = (allowTile: boolean) => <div className="grid gap-1.5 text-sm font-semibold">Position
    <div className="grid w-fit grid-cols-3 gap-1" role="radiogroup" aria-label="Position">
      {grid.map((spot) => <button key={spot} type="button" role="radio" aria-checked={s.position === spot} aria-label={spot.replace("-", " ")} onClick={() => set("position", spot)}
        className={cx("grid size-10 place-items-center rounded-lg border", s.position === spot ? "border-brand bg-brand text-brand-ink" : "border-line-strong text-muted hover:bg-surface-2", s.position === "tile" && "opacity-40")}><span className="size-2 rounded-full bg-current" aria-hidden="true" /></button>)}
    </div>
    {allowTile && <label className="inline-flex min-h-11 items-center gap-2 font-normal"><input type="checkbox" checked={s.position === "tile"} onChange={(event) => set("position", event.target.checked ? "tile" : "bottom-right")} />Tile across the whole image</label>}
  </div>;

  return <div {...intake.dropTarget} className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel className="sticky top-14 z-10 lg:top-4">
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{watermark ? items.length + (items.length === 1 ? " image" : " images") : first.file.name}</span>}>
        <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />{watermark ? "Add images" : "Replace"}</button>
        {watermark && items.length > 1 && <button type="button" className={linkButton} onClick={() => setItems([])}><X aria-hidden="true" />Clear</button>}
      </PanelHeader>
      <div className="checkerboard grid min-h-64 place-items-center p-4"><canvas ref={preview} role="img" aria-label="Preview" className="h-auto max-h-[34svh] w-auto max-w-full lg:max-h-[70svh]" /></div>
      {watermark && items.length > 1 && <p className={subtle + " border-t border-line px-4 py-3"}>Previewing the first image. The same settings apply to all {items.length}.</p>}
    </Panel>
    <Panel>
      <PanelHeader title="Text" />
      <div className="grid gap-4 p-4">
        {preset.styles.length > 1 && <Segmented label="Style" value={s.style} options={[["meme", "Meme"], ["caption", "Caption bar"], ["text", "Text"]]} onChange={(value) => setS({ ...s, style: value, ...(value === "meme" ? { font: "impact", uppercase: true, outline: true, color: "#ffffff" } : value === "caption" ? { font: "sans", uppercase: false, outline: false, color: "#111111", size: 5 } : { font: "sans", uppercase: false, outline: false, color: "#ffffff", box: true, size: 7 }) })} />}
        {s.style === "meme" && <><Field label="Top text"><textarea rows={2} value={s.top} onChange={(event) => set("top", event.target.value)} /></Field><Field label="Bottom text"><textarea rows={2} value={s.bottom} onChange={(event) => set("bottom", event.target.value)} /></Field></>}
        {s.style === "caption" && <>
          <Field label="Caption"><textarea rows={3} value={s.caption} onChange={(event) => set("caption", event.target.value)} /></Field>
          <Segmented label="Bar" value={s.barAbove ? "above" : "below"} options={[["above", "Above image"], ["below", "Below image"]]} onChange={(value) => set("barAbove", value === "above")} />
          <ColorField label="Bar color" value={s.barColor} onChange={(value) => set("barColor", value)} />
        </>}
        {s.style === "text" && <>
          <Field label="Text"><textarea rows={3} value={s.text} onChange={(event) => set("text", event.target.value)} /></Field>
          {positionGrid(false)}
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={s.box} onChange={(event) => set("box", event.target.checked)} />Background box</label>
          {s.box && <ColorField label="Box color" value={s.boxColor} onChange={(value) => set("boxColor", value)} />}
        </>}
        {s.style === "watermark" && <>
          <Segmented label="Watermark" value={s.useLogo ? "logo" : "text"} options={[["text", "Text"], ["logo", "Logo image"]]} onChange={(value) => { set("useLogo", value === "logo"); if (value === "logo" && !s.logo) logoInput.current?.click(); }} />
          {s.useLogo ? <button type="button" className={button("secondary", "w-fit")} onClick={() => logoInput.current?.click()}><ImagePlus aria-hidden="true" />{s.logo ? "Change logo" : "Choose logo (PNG with transparency works best)"}</button>
            : <Field label="Watermark text"><input type="text" value={s.text} onChange={(event) => set("text", event.target.value)} /></Field>}
          {positionGrid(true)}
          <RangeField label="Opacity" value={s.opacity} min={5} max={100} unit="%" onChange={(value) => set("opacity", value)} />
          {s.position === "tile" && <RangeField label="Tile angle" value={s.rotation} min={-90} max={90} unit="°" onChange={(value) => set("rotation", value)} />}
          <input ref={logoInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => { const logo = event.target.files?.[0]; event.target.value = ""; if (logo) void createImageBitmap(logo).then((bitmap) => setS((current) => ({ ...current, logo: bitmap, useLogo: true }))); }} />
        </>}
        {!(s.style === "watermark" && s.useLogo) ? fontControls : <RangeField label="Logo size" value={s.size} min={1} max={15} unit="" onChange={(value) => set("size", value)} />}
        <Segmented label="Save as" value={format} options={[...(watermark ? [["same", "Same"] as const] : []), ["image/jpeg", "JPEG"], ["image/png", "PNG"], ["image/webp", "WebP"]]} onChange={setFormat} />
        <button type="button" className={button("primary")} disabled={busy} onClick={() => { void save(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}{items.length > 1 ? "Download " + items.length + " images (ZIP)" : "Download"}</button>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
