"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownAZ, Download, FileArchive, ImagePlus, LoaderCircle, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { gridLayout, limitScale, spriteCss, spriteJson, spriteLayout, spriteName, squareColumns, stackLayout } from "@/lib/image-layout";
import type { Box } from "@/lib/image-layout";
import { moveItem } from "@/lib/pdf-pages";
import { Alert, ColorField, Field, Panel, PanelHeader, RangeField, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { OrderList } from "./order-list";
import { downloadBlob, downloadZip } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-layout" }>["slug"];
type Mode = "row" | "column" | "grid" | "sprite";
type Format = "image/png" | "image/jpeg" | "image/webp";
type Settings = {
  mode: Mode; gap: number; padding: number; transparent: boolean; background: string; align: "start" | "center" | "end"; match: boolean;
  columns: number; autoColumns: boolean; cell: number; fit: "contain" | "cover"; labels: boolean; title: string; format: Format; radius: number;
};
type Item = { id: number; file: File; image: ImageBitmap };

const base: Settings = { mode: "row", gap: 16, padding: 16, transparent: false, background: "#ffffff", align: "center", match: true, columns: 3, autoColumns: true, cell: 320, fit: "cover", labels: false, title: "", format: "image/png", radius: 0 };
const presets: Record<Slug, { title: string; formats: string; settings: Partial<Settings>; modes: Mode[]; output: string }> = {
  "image-combine": { title: "Drop images to combine", formats: "Join two or more images side by side, stacked, or in a grid.", settings: {}, modes: ["row", "column", "grid"], output: "combined" },
  "screenshot-stitch-horizontal": { title: "Drop images to stitch side by side", formats: "Joins images left to right at the same height, with no gaps by default.", settings: { mode: "row", gap: 0, padding: 0 }, modes: ["row"], output: "stitched" },
  "screenshot-stitch-vertical": { title: "Drop screenshots to stitch", formats: "Stacks screenshots top to bottom at the same width, for long scrolling captures.", settings: { mode: "column", gap: 0, padding: 0 }, modes: ["column"], output: "stitched" },
  "contact-sheet": { title: "Drop photos for a contact sheet", formats: "Thumbnails in a neat grid with file names, ready to print or share.", settings: { mode: "grid", labels: true, fit: "contain", cell: 240, gap: 12, padding: 32, format: "image/jpeg", title: "Contact sheet", background: "#ffffff" }, modes: ["grid"], output: "contact-sheet" },
  "sprite-sheet-generator": { title: "Drop icons or frames for a sprite sheet", formats: "Packs images into one PNG, with CSS classes and a JSON atlas for games.", settings: { mode: "sprite", gap: 2, padding: 0, transparent: true, format: "image/png" }, modes: ["sprite"], output: "sprites" },
};
const modeNames: Record<Mode, string> = { row: "Side by side", column: "Stacked", grid: "Grid", sprite: "Sprite sheet" };
const extension = (format: Format) => format === "image/jpeg" ? "jpg" : format.split("/")[1];
let nextId = 1;

function plan(items: Item[], s: Settings) {
  const sizes = items.map(({ image }) => ({ width: image.width, height: image.height }));
  if (s.mode === "row" || s.mode === "column") {
    const stack = stackLayout(sizes, { direction: s.mode === "row" ? "horizontal" : "vertical", gap: s.gap, padding: s.padding, align: s.align, match: s.match });
    return { canvas: stack.canvas, draws: stack.items, labels: [] as Box[], header: null as Box | null };
  }
  if (s.mode === "sprite") {
    const sheet = spriteLayout(sizes, { columns: s.autoColumns ? squareColumns(items.length) : s.columns, gap: s.gap });
    return { canvas: sheet.canvas, draws: sheet.items.map((box, index) => ({ box, source: { x: 0, y: 0, ...sizes[index] } })), labels: [], header: null };
  }
  const label = s.labels ? Math.round(Math.max(16, s.cell * 0.13)) : 0;
  const header = s.title.trim() ? Math.round(Math.max(28, s.cell * 0.28)) : 0;
  const grid = gridLayout(sizes, { columns: s.autoColumns ? squareColumns(items.length) : s.columns, cell: { width: s.cell, height: s.cell }, gap: s.gap, padding: s.padding, fit: s.fit, label, header });
  return { canvas: grid.canvas, draws: grid.items, labels: grid.items.map((item) => item.label), header: header ? { x: s.padding, y: s.padding, width: grid.canvas.width - s.padding * 2, height: header } : null };
}

const isDark = (hex: string) => {
  const value = parseInt(hex.slice(1), 16);
  return ((value >> 16) & 255) * 0.299 + ((value >> 8) & 255) * 0.587 + (value & 255) * 0.114 < 140;
};

function render(canvas: HTMLCanvasElement, items: Item[], s: Settings, layout: ReturnType<typeof plan>, scale: number, opaque: boolean) {
  canvas.width = Math.max(1, Math.round(layout.canvas.width * scale));
  canvas.height = Math.max(1, Math.round(layout.canvas.height * scale));
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, layout.canvas.width, layout.canvas.height);
  if (!s.transparent || opaque) { c.fillStyle = s.transparent ? "#ffffff" : s.background; c.fillRect(0, 0, layout.canvas.width, layout.canvas.height); }
  c.imageSmoothingQuality = "high";
  layout.draws.forEach(({ box, source }, index) => {
    c.save();
    if (s.radius > 0 && s.mode !== "sprite") { c.beginPath(); c.roundRect(box.x, box.y, box.width, box.height, (Math.min(box.width, box.height) * s.radius) / 100); c.clip(); }
    c.drawImage(items[index].image, source.x, source.y, source.width, source.height, box.x, box.y, box.width, box.height);
    c.restore();
  });
  const ink = !s.transparent && isDark(s.background) ? "#f4f4f5" : "#27272a";
  c.fillStyle = ink; c.textAlign = "center"; c.textBaseline = "middle";
  layout.labels.forEach((box, index) => {
    c.font = "500 " + Math.round(box.height * 0.62) + "px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    let text = items[index].file.name;
    if (c.measureText(text).width > box.width) {
      while (text.length > 1 && c.measureText(text + "…").width > box.width) text = text.slice(0, -1);
      text += "…";
    }
    c.fillText(text, box.x + box.width / 2, box.y + box.height / 2 + 1);
  });
  if (layout.header) {
    c.textAlign = "left";
    c.font = "700 " + Math.round(layout.header.height * 0.5) + "px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    c.fillText(s.title.trim(), layout.header.x, layout.header.y + layout.header.height * 0.42);
  }
}

export function ImageLayoutTool({ tool }: { tool: Extract<Tool, { kind: "image-layout" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const [items, setItems] = useState<Item[]>([]);
  const [s, setS] = useState<Settings>({ ...base, ...preset.settings });
  const [busy, setBusy] = useState<"opening" | "saving" | null>(null);
  const [error, setError] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif", allows: isImageFile, multiple: true, disabled: busy === "opening", onFiles: (files) => {
    setError(""); setBusy("opening");
    void Promise.allSettled(files.map(async (file) => ({ id: nextId++, file, image: await openBitmap(file) }))).then((results) => {
      const added = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const failed = results.length - added.length;
      if (failed) setError(failed + (failed === 1 ? " file could not be opened." : " files could not be opened.") + " Try a PNG or JPEG copy.");
      setItems((current) => [...current, ...added]);
      setBusy(null);
    });
  } });
  const layout = useMemo(() => plan(items, s), [items, s]);
  const exportScale = limitScale(layout.canvas);
  const sprite = s.mode === "sprite";
  const sprites = useMemo(() => {
    if (!sprite) return [];
    const taken = new Set<string>();
    return items.map((item, index) => ({ name: spriteName(item.file.name, taken), box: layout.draws[index].box }));
  }, [sprite, items, layout]);
  const sheetName = preset.output + ".png";
  const css = sprite ? spriteCss(sprites, sheetName) : "";
  const json = sprite ? spriteJson(sprites, sheetName, layout.canvas) : "";

  useEffect(() => {
    if (!items.length || !preview.current) return;
    const frame = requestAnimationFrame(() => {
      if (preview.current) render(preview.current, items, s, layout, Math.min(1, 1600 / Math.max(layout.canvas.width, layout.canvas.height)), false);
    });
    return () => cancelAnimationFrame(frame);
  }, [items, s, layout]);

  if (!items.length) return <>
    <FileDrop tool={tool} intake={intake} action="Choose images" title={preset.title} formats={preset.formats} />
    {busy && <p role="status" className={subtle + " mt-3 inline-flex items-center gap-2"}><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening images…</p>}
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const encode = async () => {
    const canvas = document.createElement("canvas");
    const format = sprite ? "image/png" : s.format;
    render(canvas, items, s, layout, exportScale, format === "image/jpeg");
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format, 0.92));
    canvas.width = canvas.height = 1;
    if (!blob) throw new Error("This image is too large for the browser to save. Use fewer or smaller images.");
    return blob;
  };
  const save = async (all: boolean) => {
    setBusy("saving"); setError("");
    try {
      const blob = await encode();
      if (!all) downloadBlob(blob, preset.output + "." + extension(sprite ? "image/png" : s.format));
      else await downloadZip([{ name: sheetName, data: blob }, { name: preset.output + ".css", data: css }, { name: preset.output + ".json", data: json }], preset.output + ".zip");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The image could not be saved."); }
    finally { setBusy(null); }
  };
  const remove = (index: number) => setItems((current) => current.filter((_, at) => at !== index));
  const outputSize = Math.round(layout.canvas.width * exportScale) + " × " + Math.round(layout.canvas.height * exportScale) + " px";
  const grid = s.mode === "grid" || sprite;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start">
    {intake.input}
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title={"Preview · " + outputSize}>
          {busy === "opening" && <LoaderCircle className="size-4 animate-spin text-muted" aria-label="Opening images" />}
        </PanelHeader>
        <div className={cx("grid min-h-64 place-items-center overflow-auto p-4", s.transparent ? "checkerboard" : "bg-stage")}>
          <canvas ref={preview} role="img" aria-label={"Preview of " + items.length + " images, " + modeNames[s.mode].toLowerCase()} className="h-auto max-h-[70svh] w-auto max-w-full shadow-sm" />
        </div>
        {exportScale < 1 && <p className={subtle + " border-t border-line px-4 py-3"}>The full result would be too large for a browser canvas, so it is saved at {Math.round(exportScale * 100)}% size.</p>}
      </Panel>
      {sprite && <Panel>
        <PanelHeader title="CSS"><CopyButton text={css} /></PanelHeader>
        <pre {...scrollRegion("CSS")} className="max-h-64 overflow-auto p-4 font-mono text-[0.82rem] leading-relaxed">{css}</pre>
      </Panel>}
    </div>
    <div className="grid min-w-0 gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title={items.length + (items.length === 1 ? " image" : " images")}>
          <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Add</button>
          {items.length > 1 && <button type="button" className={linkButton} onClick={() => setItems((current) => [...current].sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })))}><ArrowDownAZ aria-hidden="true" />Sort</button>}
          <button type="button" className={linkButton} onClick={() => setItems([])}><X aria-hidden="true" />Clear</button>
        </PanelHeader>
        <div className="p-3">
          <OrderList label="Image order" disabled={Boolean(busy)} entries={items.map((item, index) => ({ id: item.id, name: item.file.name, detail: item.image.width + " × " + item.image.height + (sprite && sprites[index] ? " · ." + "sprite-" + sprites[index].name : "") }))}
            onMove={(from, to) => setItems((current) => moveItem(current, from, to))} onRemove={remove} />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Layout" />
        <div className="grid gap-4 p-4">
          {preset.modes.length > 1 && <Segmented label="Arrange" value={s.mode} options={preset.modes.map((mode) => [mode, modeNames[mode]] as const)} onChange={(value) => set("mode", value)} />}
          {(s.mode === "row" || s.mode === "column") && <>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.match} onChange={(event) => set("match", event.target.checked)} />Make all the same {s.mode === "row" ? "height" : "width"}</label>
            {!s.match && <Segmented label="Align" value={s.align} options={s.mode === "row" ? [["start", "Top"], ["center", "Middle"], ["end", "Bottom"]] : [["start", "Left"], ["center", "Center"], ["end", "Right"]]} onChange={(value) => set("align", value)} />}
          </>}
          {grid && <div className="grid gap-2">
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.autoColumns} onChange={(event) => set("autoColumns", event.target.checked)} />Choose columns automatically</label>
            {!s.autoColumns && <RangeField label="Columns" value={Math.min(s.columns, Math.max(1, items.length))} min={1} max={Math.max(2, Math.min(12, items.length))} unit="" onChange={(value) => set("columns", value)} />}
          </div>}
          {s.mode === "grid" && <>
            <RangeField label="Cell size" value={s.cell} min={80} max={800} unit=" px" onChange={(value) => set("cell", value)} />
            <Segmented label="Fit" value={s.fit} options={[["cover", "Fill cell (crop)"], ["contain", "Whole image"]]} onChange={(value) => set("fit", value)} />
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.labels} onChange={(event) => set("labels", event.target.checked)} />Show file names</label>
            <Field label="Title (optional)"><input type="text" value={s.title} onChange={(event) => set("title", event.target.value)} placeholder="No title" /></Field>
          </>}
          <RangeField label={sprite ? "Space between sprites" : "Gap"} value={s.gap} min={0} max={sprite ? 16 : 120} unit=" px" onChange={(value) => set("gap", value)} />
          {!sprite && <RangeField label="Outer padding" value={s.padding} min={0} max={160} unit=" px" onChange={(value) => set("padding", value)} />}
          {!sprite && <RangeField label="Corner rounding" value={s.radius} min={0} max={50} unit="%" onChange={(value) => set("radius", value)} />}
          {!sprite && <div className="grid gap-2">
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.transparent} onChange={(event) => setS({ ...s, transparent: event.target.checked, format: event.target.checked && s.format === "image/jpeg" ? "image/png" : s.format })} />Transparent background</label>
            {!s.transparent && <ColorField label="Background" value={s.background} onChange={(value) => set("background", value)} />}
          </div>}
          {!sprite && <Segmented label="Save as" value={s.format} options={[["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]]} onChange={(value) => setS({ ...s, format: value, transparent: value === "image/jpeg" ? false : s.transparent })} />}
          <div className="grid gap-2">
            <button type="button" className={button("primary")} disabled={Boolean(busy)} onClick={() => { void save(false); }}>{busy === "saving" ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download {sprite ? "PNG" : extension(s.format).toUpperCase()}</button>
            {sprite && <button type="button" className={button("secondary")} disabled={Boolean(busy)} onClick={() => { void save(true); }}><FileArchive aria-hidden="true" />PNG, CSS, and JSON (ZIP)</button>}
          </div>
          {error && <Alert>{error}</Alert>}
        </div>
      </Panel>
    </div>
  </div>;
}
