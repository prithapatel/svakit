"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileArchive, FileUp, LoaderCircle } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { appIcons, encodeIco, favicon, initials } from "@/lib/image-icons";
import type { IconFile } from "@/lib/image-icons";
import { Alert, ColorField, Field, Panel, PanelHeader, RangeField, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadZip } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-icon" }>["slug"];
type Shape = "square" | "rounded" | "circle";
type Settings = {
  padding: number; transparent: boolean; background: string; shape: Shape; text: string; color: string; font: "sans" | "serif" | "mono" | "rounded"; bold: boolean;
  sizes: number[]; name: string; round: boolean;
};
const fonts = { sans: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif", serif: "Georgia, 'Times New Roman', serif", mono: "ui-monospace, Consolas, monospace", rounded: "ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', 'Varela Round', system-ui, sans-serif" };
const emojiFonts = ", 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'";
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const presets: Record<Slug, { title: string; formats: string; settings: Partial<Settings> }> = {
  "image-to-ico": { title: "Drop an image to make an ICO", formats: "A Windows and browser icon file holding every size you choose, up to 256 × 256.", settings: { sizes: [16, 32, 48, 256] } },
  "favicon-generator": { title: "Drop your logo to make favicons", formats: "favicon.ico, PNG icons, an Apple touch icon, a web manifest, and the HTML tags to paste.", settings: {} },
  "app-icon-generator": { title: "Drop a square logo for app icons", formats: "iOS, Android (every density, with round icons), Play Store, and web app icons in one ZIP.", settings: { transparent: false, padding: 12, shape: "square" } },
  "text-favicon": { title: "", formats: "", settings: { transparent: false, background: "#4f46e5", shape: "rounded", padding: 10 } },
};
const base: Settings = { padding: 0, transparent: true, background: "#ffffff", shape: "square", text: "A", color: "#ffffff", font: "sans", bold: true, sizes: [16, 32, 48, 256], name: "My Site", round: true };

/** Draws the icon at one size: background shape, then the image or text inside the padding. */
type Drawable = { source: CanvasImageSource; width: number; height: number };

/** SVGs are drawn as vectors at each icon size, so large icons stay sharp; other images as bitmaps. */
async function openDrawable(file: File): Promise<Drawable> {
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
    const image = new window.Image();
    const url = URL.createObjectURL(file);
    image.src = url;
    try { await image.decode(); } finally { URL.revokeObjectURL(url); }
    const width = image.naturalWidth || 512, height = image.naturalHeight || 512;
    return { source: image, width, height };
  }
  const bitmap = await openBitmap(file);
  return { source: bitmap, width: bitmap.width, height: bitmap.height };
}

function drawIcon(size: number, s: Settings, image: Drawable | null, textMode: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  const path = new Path2D();
  if (s.shape === "circle") path.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  else if (s.shape === "rounded") path.roundRect(0, 0, size, size, size * 0.22);
  else path.rect(0, 0, size, size);
  c.save();
  c.clip(path);
  if (!s.transparent) { c.fillStyle = s.background; c.fill(path); }
  const inner = size * (1 - (2 * s.padding) / 100), offset = (size - inner) / 2;
  if (textMode) {
    const label = initials(s.text) || "?";
    c.fillStyle = s.color; c.textAlign = "center"; c.textBaseline = "middle";
    const family = fonts[s.font] + emojiFonts;
    let px = inner;
    c.font = (s.bold ? "700 " : "500 ") + px + "px " + family;
    const metrics = c.measureText(label);
    const height = (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) || px;
    px *= Math.min(inner / Math.max(1, metrics.width), (inner * 0.92) / height);
    c.font = (s.bold ? "700 " : "500 ") + px + "px " + family;
    const fitted = c.measureText(label);
    // Center the visible glyphs, not the font's line box.
    c.fillText(label, size / 2, size / 2 + (fitted.actualBoundingBoxAscent - fitted.actualBoundingBoxDescent) / 2, inner);
  } else if (image) {
    const scale = Math.min(inner / image.width, inner / image.height), w = image.width * scale, h = image.height * scale;
    c.drawImage(image.source, offset + (inner - w) / 2, offset + (inner - h) / 2, w, h);
  }
  c.restore();
  return canvas;
}
const png = async (canvas: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not save the icon.")), "image/png"))).arrayBuffer());

export function IconTool({ tool }: { tool: Extract<Tool, { kind: "image-icon" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const textMode = slug === "text-favicon";
  const [source, setSource] = useState<{ file: File; image: Drawable } | null>(null);
  const [s, setS] = useState<Settings>({ ...base, ...preset.settings });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previews = useRef<HTMLDivElement>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({ slug, accept: "image/*,.svg", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openDrawable(file).then((image) => {
      setSource({ file, image });
      if (image.width !== image.height && slug === "app-icon-generator") setError("This image isn’t square, so it will be centered with space around it. A square logo looks best.");
    }).catch(() => setError("This image could not be opened. Try a PNG or SVG."));
  } });
  const image = source?.image ?? null;
  const ready = textMode || Boolean(image);

  // Previews at true pixel sizes, redrawn whenever the settings change.
  useEffect(() => {
    const host = previews.current;
    if (!host || !ready) return;
    const frame = requestAnimationFrame(() => {
      for (const slot of host.querySelectorAll<HTMLCanvasElement>("canvas[data-size]")) {
        const size = Number(slot.dataset.size), dpr = Math.min(3, window.devicePixelRatio || 1);
        const drawn = drawIcon(Math.round(size * (slot.dataset.crisp ? 1 : dpr)), s, image, textMode);
        slot.width = drawn.width; slot.height = drawn.height;
        slot.getContext("2d")!.drawImage(drawn, 0, 0);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [s, image, textMode, ready]);

  if (!ready) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title={preset.title} formats={preset.formats} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const baseName = textMode ? "icon" : (source?.file.name.replace(/\.[^.]+$/, "") || "icon");
  const ico = async (sizes: number[]) => encodeIco(await Promise.all(sizes.map(async (size) => ({ size, png: await png(drawIcon(size, s, image, textMode)) }))));
  const pack = async (files: IconFile[], icoList: number[]) => Promise.all(files.map(async (file) => {
    // The App Store rejects icons with transparency, so iOS gets a white background.
    let settings = file.path.startsWith("ios/") && s.transparent ? { ...s, transparent: false, background: "#ffffff" } : s;
    // Android's round launcher icons are circles whatever shape the others use.
    if (file.path.includes("_round")) settings = { ...settings, shape: "circle" };
    return { name: file.path, data: file.kind === "ico" ? await ico(icoList) : await png(drawIcon(file.size, settings, image, textMode)) };
  }));
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (cause) { setError(cause instanceof Error ? cause.message : "The icons could not be created."); } finally { setBusy(false); } };
  const saveIco = () => run(async () => downloadBlob(new Blob([new Uint8Array(await ico(s.sizes))], { type: "image/x-icon" }), baseName + ".ico"));
  const saveFavicons = () => run(async () => downloadZip([...await pack(favicon.files, favicon.icoSizes), { name: "site.webmanifest", data: favicon.manifest(s.name, s.transparent ? "#ffffff" : s.background) }, { name: "favicon-tags.html", data: favicon.html + "\n" }], "favicons.zip"));
  const saveApp = () => run(async () => downloadZip([...await pack(appIcons.files(s.round), []), { name: "ios/AppIcon.appiconset/Contents.json", data: appIcons.contents }], "app-icons.zip"));
  const savePng = (size: number) => run(async () => downloadBlob(new Blob([new Uint8Array(await png(drawIcon(size, s, image, textMode)))], { type: "image/png" }), baseName + "-" + size + ".png"));
  const favicons = slug === "favicon-generator" || textMode;
  const iosBlocked = slug === "app-icon-generator" && s.transparent;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={textMode ? "Preview" : <span className="[overflow-wrap:anywhere]">{source?.file.name}</span>}>
        {!textMode && <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>}
      </PanelHeader>
      <div ref={previews} className="grid gap-5 p-4">
        <div className="checkerboard grid place-items-center rounded-xl p-6"><canvas data-size="192" role="img" aria-label="Icon preview" className="size-48 drop-shadow-md" /></div>
        <div className="grid gap-2">
          <p className="text-sm font-semibold">Actual sizes</p>
          <div className="flex flex-wrap items-end gap-4 rounded-xl bg-surface-2 p-4">
            {/* The ICO tool shows exactly the sizes it will save. */}
            {(slug === "image-to-ico" ? s.sizes : [16, 32, 48, 64, 128]).map((size) => <figure key={size} className="grid justify-items-center gap-1">
              <canvas data-size={size} data-crisp="" style={{ width: size, height: size }} aria-hidden="true" />
              <figcaption className="text-xs text-muted tabular-nums">{size}</figcaption>
            </figure>)}
          </div>
        </div>
        {favicons && <div className="grid gap-2">
          <p className="text-sm font-semibold">In a browser tab</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["light", "dark"] as const).map((theme) => <div key={theme} className={cx("flex items-end rounded-t-xl px-2 pt-2", theme === "light" ? "bg-zinc-200" : "bg-zinc-800")}>
              <div className={cx("flex min-w-0 items-center gap-2 rounded-t-lg px-3 py-2 text-sm", theme === "light" ? "bg-white text-zinc-900" : "bg-zinc-700 text-zinc-100")}>
                <canvas data-size="16" className="size-4 shrink-0" aria-hidden="true" /><span className="truncate">{s.name || "My Site"}</span><span aria-hidden="true" className="ml-2 opacity-50">×</span>
              </div>
            </div>)}
          </div>
        </div>}
        {slug === "app-icon-generator" && <div className="grid gap-2">
          <p className="text-sm font-semibold">On a home screen</p>
          <div className="flex gap-4 rounded-xl bg-gradient-to-br from-sky-700 to-indigo-900 p-4">
            {(["iOS", "Android"] as const).map((platform) => <figure key={platform} className="grid justify-items-center gap-1 text-xs text-white">
              <canvas data-size="60" className={cx("size-15 shadow-lg", platform === "iOS" ? "rounded-[22%]" : "rounded-full")} aria-hidden="true" />{platform}
            </figure>)}
          </div>
        </div>}
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Icon" />
      <div className="grid gap-4 p-4">
        {textMode && <>
          <Field label="Letters or emoji" hint="Up to two characters are used."><input type="text" value={s.text} maxLength={12} onChange={(event) => set("text", event.target.value)} /></Field>
          <div className="flex flex-wrap gap-1.5">{["A", "JK", "★", "🚀", "🍋", "💡"].map((sample) => <button key={sample} type="button" className={button("secondary", "min-w-10")} onClick={() => set("text", sample)}>{sample}</button>)}</div>
          <Field label="Font"><select value={s.font} onChange={(event) => set("font", event.target.value as Settings["font"])}><option value="sans">Sans</option><option value="rounded">Rounded</option><option value="serif">Serif</option><option value="mono">Mono</option></select></Field>
          <div className="flex flex-wrap items-end gap-4"><ColorField label="Text color" value={s.color} onChange={(value) => set("color", value)} />
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.bold} onChange={(event) => set("bold", event.target.checked)} />Bold</label></div>
        </>}
        <Segmented label="Shape" value={s.shape} options={[["square", "Square"], ["rounded", "Rounded"], ["circle", "Circle"]]} onChange={(value) => set("shape", value)} />
        <RangeField label="Padding" value={s.padding} min={0} max={30} unit="%" onChange={(value) => set("padding", value)} />
        <div className="grid gap-2">
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.transparent} onChange={(event) => set("transparent", event.target.checked)} />Transparent background</label>
          {!s.transparent && <ColorField label="Background" value={s.background} onChange={(value) => set("background", value)} />}
          {iosBlocked && <p className={subtle}>App stores reject transparent iOS icons; the iOS icon gets a white background.</p>}
        </div>
        {slug === "image-to-ico" && <fieldset className="grid gap-1.5"><legend className="mb-1.5 text-sm font-semibold">Sizes in the ICO</legend>
          <div className="flex flex-wrap gap-x-4">{icoSizes.map((size) => <label key={size} className="inline-flex min-h-11 items-center gap-2 text-sm tabular-nums"><input type="checkbox" checked={s.sizes.includes(size)}
            onChange={(event) => set("sizes", event.target.checked ? [...s.sizes, size].sort((a, b) => a - b) : s.sizes.filter((value) => value !== size))} />{size}</label>)}</div></fieldset>}
        {favicons && <Field label="Site name" hint="Used in the web manifest."><input type="text" value={s.name} onChange={(event) => set("name", event.target.value)} /></Field>}
        {slug === "app-icon-generator" && <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.round} onChange={(event) => set("round", event.target.checked)} />Include round Android icons</label>}
        {slug === "image-to-ico" && <button type="button" className={button("primary")} disabled={busy || !s.sizes.length} onClick={() => { void saveIco(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download ICO</button>}
        {favicons && <button type="button" className={button("primary")} disabled={busy} onClick={() => { void saveFavicons(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <FileArchive aria-hidden="true" />}Download favicon pack (ZIP)</button>}
        {slug === "app-icon-generator" && <button type="button" className={button("primary")} disabled={busy} onClick={() => { void saveApp(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <FileArchive aria-hidden="true" />}Download app icons (ZIP)</button>}
        <div className="flex flex-wrap gap-1.5">{(textMode ? [32, 180, 512] : [512]).map((size) => <button key={size} type="button" className={button("secondary")} disabled={busy} onClick={() => { void savePng(size); }}><Download aria-hidden="true" />PNG {size}</button>)}
          {textMode && <button type="button" className={button("secondary")} disabled={busy} onClick={() => { void saveIco(); }}><Download aria-hidden="true" />ICO</button>}</div>
        {favicons && <div className="grid gap-1.5"><div className="flex items-center justify-between"><span className="text-sm font-semibold">HTML to paste in &lt;head&gt;</span><CopyButton text={favicon.html} /></div>
          <pre {...scrollRegion("HTML snippet")} className="overflow-x-auto rounded-xl bg-surface-2 p-3 font-mono text-[0.72rem] leading-relaxed">{favicon.html}</pre></div>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
