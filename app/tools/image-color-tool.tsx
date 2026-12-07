"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { Check, Copy, Download, FileUp, Pipette, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { exportPalette, extractPalette, formatColor, readableOn, toHex } from "@/lib/image-colors";
import type { PaletteFormat, Rgb } from "@/lib/image-colors";
import { Alert, Field, Panel, PanelHeader, RangeField, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton, useCopiedFlag } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-color" }>["slug"];
type Notation = "hex" | "rgb" | "hsl";
type Source = { file: File; width: number; height: number; data: Uint8ClampedArray; canvas: HTMLCanvasElement };
const MAX_SIDE = 1600;

function Swatch({ rgb, notation, label, onRemove }: { rgb: Rgb; notation: Notation; label?: string; onRemove?: () => void }) {
  const [copied, markCopied] = useCopiedFlag(1200);
  const value = formatColor(rgb, notation);
  return <li className="flex min-w-0 items-center gap-2 rounded-xl border border-line p-1.5 pr-1">
    <span className="grid h-11 w-14 shrink-0 place-items-center rounded-lg text-[0.7rem] font-bold" style={{ background: toHex(rgb), color: readableOn(rgb) }}>{label}</span>
    <code className="min-w-0 flex-1 truncate text-sm">{value}</code>
    <button type="button" aria-label={"Copy " + value} title="Copy" className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
      onClick={() => { void navigator.clipboard.writeText(value).then(markCopied); }}>{copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}</button>
    {onRemove && <button type="button" aria-label={"Remove " + value} className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" onClick={onRemove}><Trash2 className="size-4" /></button>}
  </li>;
}

export function ImageColorTool({ tool }: { tool: Extract<Tool, { kind: "image-color" }> }) {
  const slug = tool.slug as Slug;
  const picker = slug === "color-extractor";
  const [source, setSource] = useState<Source | null>(null);
  const [count, setCount] = useState(picker ? 6 : 8);
  const [notation, setNotation] = useState<Notation>("hex");
  const [format, setFormat] = useState<PaletteFormat>("css");
  const [picked, setPicked] = useState<Rgb[]>([]);
  const [hover, setHover] = useState<{ x: number; y: number; rgb: Rgb } | null>(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const [error, setError] = useState("");
  const view = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openBitmap(file).then((bitmap) => {
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      setSource({ file, width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data, canvas });
      setCursor({ x: Math.floor(canvas.width / 2), y: Math.floor(canvas.height / 2) });
    }).catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });
  const palette = useMemo(() => source ? extractPalette(source.data, count) : [], [source, count]);

  useEffect(() => {
    if (!source || !view.current) return;
    view.current.width = source.width; view.current.height = source.height;
    view.current.getContext("2d")!.drawImage(source.canvas, 0, 0);
  }, [source]);
  // The loupe shows a magnified 11 × 11 pixel neighborhood around the cursor.
  useEffect(() => {
    if (!source || !loupe.current || !hover) return;
    const c = loupe.current.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, 110, 110);
    c.drawImage(source.canvas, hover.x - 5, hover.y - 5, 11, 11, 0, 0, 110, 110);
    c.strokeStyle = readableOn(hover.rgb); c.lineWidth = 2; c.strokeRect(50, 50, 10, 10);
  }, [source, hover]);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title={picker ? "Drop an image to pick colors" : "Drop an image to get its palette"}
      formats={picker ? "Click any pixel to grab its color in HEX, RGB, or HSL, with a magnifier for precision." : "The main colors of any image, ready to copy as CSS variables, Tailwind, SCSS, or JSON."} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const at = (x: number, y: number) => { const index = (y * source.width + x) * 4; return [source.data[index], source.data[index + 1], source.data[index + 2]] as Rgb; };
  const locate = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(source.width - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * source.width)));
    const y = Math.min(source.height - 1, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * source.height)));
    return { x, y, rgb: at(x, y) };
  };
  const pick = (rgb: Rgb) => setPicked((current) => [rgb, ...current.filter((item) => toHex(item) !== toHex(rgb))].slice(0, 24));
  const onKey = (event: ReactKeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      const x = Math.min(source.width - 1, Math.max(0, cursor.x + moves[event.key][0])), y = Math.min(source.height - 1, Math.max(0, cursor.y + moves[event.key][1]));
      setCursor({ x, y }); setHover({ x, y, rgb: at(x, y) });
    } else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(at(cursor.x, cursor.y)); }
  };
  const screenPicker = typeof window !== "undefined" && "EyeDropper" in window;
  const pickFromScreen = async () => {
    try {
      const result = await new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper().open();
      const hex = result.sRGBHex.replace("#", "");
      pick([parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]);
    } catch { /* cancelled */ }
  };
  const colors = palette.map((swatch) => swatch.rgb);
  const exported = exportPalette(colors, format);
  const savePaletteImage = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160 * colors.length; canvas.height = 200;
    const c = canvas.getContext("2d")!;
    colors.forEach((rgb, index) => {
      c.fillStyle = toHex(rgb); c.fillRect(index * 160, 0, 160, 200);
      c.fillStyle = readableOn(rgb); c.font = "600 20px ui-monospace, Consolas, monospace"; c.textAlign = "center";
      c.fillText(toHex(rgb).toUpperCase(), index * 160 + 80, 180);
    });
    canvas.toBlob((blob) => { if (blob) downloadBlob(blob, (source.file.name.replace(/\.[^.]+$/, "") || "image") + "-palette.png"); }, "image/png");
  };

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{source.file.name}</span>}>
        {picker && screenPicker && <button type="button" className={linkButton} onClick={() => { void pickFromScreen(); }}><Pipette aria-hidden="true" />Pick from screen</button>}
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className="checkerboard relative grid place-items-center p-3">
        <canvas ref={view} tabIndex={picker ? 0 : -1} role="img" aria-label={picker ? "Image. Click a pixel to pick its color, or use arrow keys and Enter." : "Image"}
          className={cx("h-auto max-h-[70svh] w-auto max-w-full", picker && "cursor-crosshair touch-none outline-offset-2")}
          onPointerMove={picker ? (event) => setHover(locate(event)) : undefined} onPointerLeave={() => setHover(null)}
          onPointerDown={picker ? (event) => { const spot = locate(event); setHover(spot); setCursor(spot); pick(spot.rgb); } : undefined} onKeyDown={picker ? onKey : undefined} />
        {picker && hover && <div className="pointer-events-none absolute top-3 right-3 grid gap-1 rounded-xl bg-surface p-1.5 shadow-lg">
          <canvas ref={loupe} width={110} height={110} className="rounded-lg [image-rendering:pixelated]" aria-hidden="true" />
          <span className="flex items-center gap-1.5 px-1 text-xs"><span className="size-3 rounded-sm border border-line" style={{ background: toHex(hover.rgb) }} /><code>{toHex(hover.rgb)}</code></span>
        </div>}
      </div>
      {picker && <p className={subtle + " border-t border-line px-4 py-3"} aria-live="polite">{hover ? `Pixel ${hover.x}, ${hover.y}: ${formatColor(hover.rgb, notation)}` : "Move over the image to inspect colors; click to save one."}</p>}
    </Panel>
    <div className="grid min-w-0 gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title={picker ? "Picked colors" : "Palette"}>
          {picker && picked.length > 0 && <button type="button" className={linkButton} onClick={() => setPicked([])}>Clear</button>}
        </PanelHeader>
        <div className="grid gap-3 p-4">
          <Segmented label="Show as" value={notation} options={[["hex", "HEX"], ["rgb", "RGB"], ["hsl", "HSL"]]} onChange={setNotation} />
          {picker && (picked.length ? <ul className="grid gap-1.5">{picked.map((rgb, index) => <Swatch key={toHex(rgb)} rgb={rgb} notation={notation} onRemove={() => setPicked((current) => current.filter((_, at) => at !== index))} />)}</ul>
            : <p className={subtle}>Click the image to pick colors. They collect here.</p>)}
          {!picker && <>
            <div className="flex h-14 overflow-hidden rounded-xl" aria-hidden="true">{palette.map((swatch) => <span key={toHex(swatch.rgb)} style={{ background: toHex(swatch.rgb), flexGrow: Math.max(0.04, swatch.share) }} />)}</div>
            <RangeField label="Colors" value={count} min={2} max={16} unit="" onChange={setCount} />
            <ul className="grid gap-1.5">{palette.map((swatch) => <Swatch key={toHex(swatch.rgb)} rgb={swatch.rgb} notation={notation} label={Math.round(swatch.share * 100) + "%"} />)}</ul>
          </>}
        </div>
      </Panel>
      {picker ? <Panel>
        <PanelHeader title="Main colors" />
        <div className="grid gap-2 p-4">
          <p className={subtle}>The most common colors in this image. Click one to add it.</p>
          <div className="flex flex-wrap gap-1.5">{palette.map((swatch) => <button key={toHex(swatch.rgb)} type="button" aria-label={"Add " + toHex(swatch.rgb)} title={toHex(swatch.rgb)} onClick={() => pick(swatch.rgb)}
            className="size-10 rounded-lg border border-line shadow-sm" style={{ background: toHex(swatch.rgb) }} />)}</div>
        </div>
      </Panel> : <Panel>
        <PanelHeader title="Export"><CopyButton text={exported} /></PanelHeader>
        <div className="grid gap-3 p-4">
          <Field label="Format"><select value={format} onChange={(event) => setFormat(event.target.value as PaletteFormat)}>
            <option value="css">CSS variables</option><option value="tailwind">Tailwind v4 theme</option><option value="scss">SCSS variables</option><option value="json">JSON array</option><option value="text">Plain list</option>
          </select></Field>
          <pre {...scrollRegion("Palette code")} className="max-h-56 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-xs leading-relaxed">{exported}</pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button("secondary")} onClick={() => downloadText(exported, "text/plain", "palette." + ({ css: "css", tailwind: "css", scss: "scss", json: "json", text: "txt" } as const)[format])}><Download aria-hidden="true" />Save file</button>
            <button type="button" className={button("secondary")} onClick={savePaletteImage}><Download aria-hidden="true" />Palette image</button>
          </div>
        </div>
      </Panel>}
    </div>
  </div>;
}
