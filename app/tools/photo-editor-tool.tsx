"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, FileUp, FlipHorizontal2, FlipVertical2, LoaderCircle, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { centeredCrop, drawEdit, encodeImage, imageTypes, isImageFile, openBitmap } from "@/lib/image-edits";
import type { ImageType, Orientation } from "@/lib/image-edits";
import { looks } from "@/lib/image-effects";
import type { Look, Pixels } from "@/lib/image-effects";
import { histogram, neutral } from "@/lib/photo-adjust";
import { developPipeline } from "@/lib/pixel-jobs";
import { runInWorker } from "@/lib/work";
import type { Adjustments } from "@/lib/photo-adjust";
import { Alert, button, cx, ImageFormatOptions, linkButton, Panel, PanelHeader, RangeField, subtle } from "../ui";
import { useTabs } from "./tabs";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Edit = { orientation: Orientation; ratio: number | null; adjust: Adjustments; look: Look | null; lookStrength: number; vignette: number; sharpen: number };
const initial: Edit = { orientation: { turns: 0, straighten: 0, horizontal: false, vertical: false }, ratio: null, adjust: neutral, look: null, lookStrength: 100, vignette: 0, sharpen: 0 };
const ratios: [string, number | null][] = [["Original", null], ["1:1", 1], ["4:5", 4 / 5], ["3:2", 3 / 2], ["4:3", 4 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16]];
const sliders: [keyof Adjustments, string, string, string][] = [
  ["exposure", "Exposure", "Darker", "Brighter"], ["contrast", "Contrast", "Flatter", "Punchier"], ["highlights", "Highlights", "Recover", "Brighten"], ["shadows", "Shadows", "Deepen", "Lift"],
  ["saturation", "Saturation", "Muted", "Vivid"], ["vibrance", "Vibrance", "Less", "More"], ["temperature", "Temperature", "Cooler", "Warmer"], ["tint", "Tint", "Green", "Magenta"],
];
const PREVIEW = 1200;

/** The geometry step: rotate, flip, and straighten, then crop to the chosen ratio from the center. */
function geometry(image: ImageBitmap, orientation: Orientation, ratio: number | null, maxSide?: number): Pixels {
  const rotated = document.createElement("canvas");
  drawEdit(rotated, image, orientation, null, { maxSide });
  const crop = centeredCrop({ width: rotated.width, height: rotated.height }, ratio);
  // Straightening leaves empty corners; zoom in just enough to hide them.
  const angle = Math.abs(orientation.straighten) * Math.PI / 180, zoom = angle ? Math.cos(angle) + Math.sin(angle) * Math.max(crop.width / crop.height, crop.height / crop.width) : 1;
  const w = crop.width / zoom, h = crop.height / zoom;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(crop.width)); out.height = Math.max(1, Math.round(crop.height));
  const c = out.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(rotated, crop.x + (crop.width - w) / 2, crop.y + (crop.height - h) / 2, w, h, 0, 0, out.width, out.height);
  const { data, width, height } = c.getImageData(0, 0, out.width, out.height);
  return { data, width, height };
}

export function PhotoEditorTool({ tool }: { tool: Tool }) {
  const [source, setSource] = useState<{ file: File; image: ImageBitmap } | null>(null);
  const [edit, setEdit] = useState<Edit>(initial);
  const [history, setHistory] = useState<Edit[]>([]);
  const [tab, setTab] = useState<"adjust" | "filters" | "crop">("adjust");
  const tabs = useTabs(["adjust", "filters", "crop"] as const, tab, setTab);
  const [compare, setCompare] = useState(false);
  const [type, setType] = useState<ImageType>("image/jpeg");
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openBitmap(file).then((image) => { setSource({ file, image }); setEdit(initial); setHistory([]); }).catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });
  // Geometry is redone only when the crop or rotation changes; color edits reuse it.
  const { orientation, ratio } = edit;
  const base = useMemo(() => source ? geometry(source.image, orientation, ratio, PREVIEW) : null, [source, orientation, ratio]);
  const scale = source && base ? base.width / fullWidth(source.image, edit) : 1;
  const developed = useMemo(() => base ? developPipeline(base, edit, scale) : null, [base, edit, scale]);
  const bins = useMemo(() => developed ? histogram(developed) : [], [developed]);

  useEffect(() => {
    if (!canvas.current || !base || !developed) return;
    const shown = compare ? base : developed;
    canvas.current.width = shown.width; canvas.current.height = shown.height;
    canvas.current.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(shown.data), shown.width, shown.height), 0, 0);
  }, [base, developed, compare]);

  if (!source || !developed) return <>
    <FileDrop tool={tool} intake={intake} action="Choose photo" title="Drop a photo to edit" formats="Exposure, contrast, highlights and shadows, white balance, filters, crop, and rotate, all in your browser." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  /** Records the current state for Undo when a change starts, not on every slider step. */
  const change = (next: Partial<Edit>, record = true) => { if (record) setHistory((list) => [...list.slice(-40), edit]); setEdit({ ...edit, ...next }); };
  const slide = (key: keyof Adjustments, value: number) => setEdit((current) => ({ ...current, adjust: { ...current.adjust, [key]: value } }));
  const turn = (by: number) => change({ orientation: { ...edit.orientation, turns: (edit.orientation.turns + by + 4) % 4 } });
  const save = async () => {
    setBusy(true); setError("");
    try {
      const pixels = geometry(source.image, edit.orientation, edit.ratio);
      const full = await runInWorker("develop", [pixels, edit, 1], { transfer: [pixels.data.buffer] });
      const out = document.createElement("canvas");
      out.width = full.width; out.height = full.height;
      const c = out.getContext("2d")!;
      if (type === "image/jpeg") { c.fillStyle = "#fff"; c.fillRect(0, 0, out.width, out.height); }
      const layer = document.createElement("canvas"); layer.width = full.width; layer.height = full.height;
      layer.getContext("2d")!.putImageData(new ImageData(full.data, full.width, full.height), 0, 0);
      c.drawImage(layer, 0, 0);
      downloadBlob(await encodeImage(out, type, quality / 100), (source.file.name.replace(/\.[^.]+$/, "") || "photo") + "-edited." + imageTypes[type]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The photo could not be saved."); }
    finally { setBusy(false); }
  };
  const edited = JSON.stringify(edit) !== JSON.stringify(initial);

  return <div {...intake.dropTarget} className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel className="sticky top-14 z-10 lg:top-4">
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{source.file.name}</span>}>
        <button type="button" className={linkButton} aria-pressed={compare} onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)}
          onKeyDown={(event) => { if (event.key === " " || event.key === "Enter") setCompare(true); }} onKeyUp={() => setCompare(false)}><Eye aria-hidden="true" />Hold to compare</button>
        <button type="button" className={linkButton} disabled={!history.length} onClick={() => { setEdit(history[history.length - 1]); setHistory((list) => list.slice(0, -1)); }}><Undo2 aria-hidden="true" />Undo</button>
        <button type="button" className={linkButton} disabled={!edited} onClick={() => change(initial)}>Reset</button>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className="grid min-h-64 place-items-center bg-stage p-4">
        <canvas ref={canvas} role="img" aria-label={compare ? "Original photo" : "Edited photo"} className="h-auto max-h-[34svh] w-auto max-w-full shadow-md lg:max-h-[70svh]" />
      </div>
      <div className="flex h-12 items-end gap-px border-t border-line px-4 py-2" aria-hidden="true" title="Brightness histogram">
        {bins.map((value, index) => <span key={index} className="flex-1 rounded-t-sm bg-muted/50" style={{ height: Math.max(1, value * 100) + "%" }} />)}
      </div>
    </Panel>
    <Panel>
      <div {...tabs.list} aria-label="Editing tools" className="flex gap-1 border-b border-line p-1.5">
        {([["adjust", "Adjust"], ["filters", "Filters"], ["crop", "Crop & rotate"]] as const).map(([id, name]) => <button key={id} {...tabs.tab(id)}
          className={cx("min-h-10 flex-1 rounded-lg text-sm font-semibold", tab === id ? "bg-surface-2 text-ink" : "text-muted hover:text-ink")}>{name}</button>)}
      </div>
      <div {...tabs.panel} className="grid gap-3 p-4">
        {tab === "adjust" && <>
          {sliders.map(([key, name, low, high]) => <div key={key} onPointerDown={() => setHistory((list) => [...list.slice(-40), edit])} onDoubleClick={() => change({ adjust: { ...edit.adjust, [key]: 0 } })}>
            <RangeField label={name} value={edit.adjust[key]} min={-100} max={100} unit="" onChange={(value) => slide(key, value)} scale={[low, high]} />
          </div>)}
          <RangeField label="Vignette" value={edit.vignette} min={0} max={100} unit="" onChange={(vignette) => setEdit((current) => ({ ...current, vignette }))} />
          <RangeField label="Sharpen" value={edit.sharpen} min={0} max={100} unit="" onChange={(sharpen) => setEdit((current) => ({ ...current, sharpen }))} />
          <p className={subtle}>Double-click a slider to reset it.</p>
        </>}
        {tab === "filters" && <>
          <div className="grid grid-cols-3 gap-2">
            {([null, ...Object.keys(looks)] as (Look | null)[]).map((look) => <button key={look ?? "none"} type="button" aria-pressed={edit.look === look} onClick={() => change({ look })}
              className={cx("min-h-11 rounded-lg border px-2 text-sm font-semibold", edit.look === look ? "border-brand bg-brand text-brand-ink" : "border-line hover:bg-surface-2")}>{look ? looks[look] : "None"}</button>)}
          </div>
          {edit.look && <RangeField label="Filter strength" value={edit.lookStrength} min={0} max={100} unit="%" onChange={(lookStrength) => setEdit((current) => ({ ...current, lookStrength }))} />}
        </>}
        {tab === "crop" && <>
          <div className="grid gap-1.5 text-sm font-semibold">Aspect ratio
            <div className="flex flex-wrap gap-1.5">{ratios.map(([name, value]) => <button key={name} type="button" aria-pressed={edit.ratio === value} onClick={() => change({ ratio: value })}
              className={button(edit.ratio === value ? "primary" : "secondary")}>{name}</button>)}</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={button("secondary")} onClick={() => turn(-1)}><RotateCcw aria-hidden="true" />Left</button>
            <button type="button" className={button("secondary")} onClick={() => turn(1)}><RotateCw aria-hidden="true" />Right</button>
            <button type="button" className={button("secondary")} aria-pressed={edit.orientation.horizontal} onClick={() => change({ orientation: { ...edit.orientation, horizontal: !edit.orientation.horizontal } })}><FlipHorizontal2 aria-hidden="true" />Flip</button>
            <button type="button" className={button("secondary")} aria-pressed={edit.orientation.vertical} onClick={() => change({ orientation: { ...edit.orientation, vertical: !edit.orientation.vertical } })}><FlipVertical2 aria-hidden="true" />Flip vertical</button>
          </div>
          <div onPointerDown={() => setHistory((list) => [...list.slice(-40), edit])}>
            <RangeField label="Straighten" value={edit.orientation.straighten} min={-15} max={15} unit="°" onChange={(straighten) => setEdit((current) => ({ ...current, orientation: { ...current.orientation, straighten } }))} />
          </div>
          <p className={subtle}>Crops are centered. For a free crop with handles, use the Image Cropper.</p>
        </>}
        <div className="grid gap-3 border-t border-line pt-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-sm font-semibold">Format<select value={type} onChange={(event) => setType(event.target.value as ImageType)} className="font-normal"><ImageFormatOptions /></select></label>
            {type !== "image/png" && <label className="grid gap-1.5 text-sm font-semibold">Quality<select value={quality} onChange={(event) => setQuality(Number(event.target.value))} className="font-normal">{[100, 95, 90, 80, 70].map((value) => <option key={value} value={value}>{value}%</option>)}</select></label>}
          </div>
          <button type="button" className={button("primary")} disabled={busy} onClick={() => { void save(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download full size</button>
          {error && <Alert>{error}</Alert>}
        </div>
      </div>
    </Panel>
  </div>;
}

/** Full-size width after rotation and crop, used to scale size-based effects in the preview. */
function fullWidth(image: ImageBitmap, edit: Edit) {
  const turned = edit.orientation.turns % 2 === 1, width = turned ? image.height : image.width, height = turned ? image.width : image.height;
  return centeredCrop({ width, height }, edit.ratio).width;
}
