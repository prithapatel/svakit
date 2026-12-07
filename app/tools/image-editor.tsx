"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { ChevronDown, Download, FlipHorizontal, FlipVertical, ImagePlus, LoaderCircle, RotateCcw, RotateCw, X } from "lucide-react";
import { centeredCrop, drawEdit, encodeImage, imageTypes, isImageFile, moveCrop, openBitmap, orientedSize, resizeCrop } from "@/lib/image-edits";
import type { Corner, Crop, ImageType, Orientation } from "@/lib/image-edits";
import type { Tool } from "@/lib/tools";
import { Alert, button, cx, Field, ImageFormatOptions, linkButton, Panel, PanelHeader, RangeField, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

const initialOrientation: Orientation = { turns: 0, straighten: 0, horizontal: false, vertical: false };
const insetCrop = (size: { width: number; height: number }) => {
  const x = Math.round(size.width * 0.08), y = Math.round(size.height * 0.08);
  return { x, y, width: size.width - 2 * x, height: size.height - 2 * y };
};

const cropRatios = {
  Free: null, Original: null, "1:1": 1, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9, "4:5": 4 / 5, "9:16": 9 / 16,
} as const;
type Ratio = keyof typeof cropRatios;
type CropField = keyof Crop;

export function ImageEditor({ tool }: { tool: Extract<Tool, { kind: "image-edit" }> }) {
  const slug = tool.slug;
  const cropping = slug === "image-crop";
  const rotating = slug === "image-rotate";
  const batch = slug === "image-flip";
  const [files, setFiles] = useState<File[]>([]);
  const [selected, setSelected] = useState<File>();
  const [decoded, setDecoded] = useState<{ file: File; bitmap: ImageBitmap | null }>();
  const [ratio, setRatio] = useState<Ratio>("Free");
  const [frame, setFrame] = useState<Crop | null>(null);
  const [orientation, setOrientation] = useState<Orientation>(initialOrientation);
  const [type, setType] = useState<ImageType>("image/png");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const job = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = selected && files.includes(selected) ? selected : files[0];
  const bitmap = decoded?.file === file ? decoded?.bitmap : undefined;
  const crop = cropping && bitmap ? frame ?? insetCrop(bitmap) : null;
  const size = crop ?? (bitmap ? orientedSize(bitmap, orientation) : null);
  const lockedRatio = bitmap && ratio === "Original" ? bitmap.width / bitmap.height : cropRatios[ratio];

  const reset = useCallback(() => {
    setRatio("Free");
    setFrame(null);
    setOrientation(initialOrientation);
    setError("");
    setNotice("");
  }, []);

  const choose = useCallback((incoming: File[]) => {
    if (busy || !incoming.length) return;
    const images = incoming.filter(isImageFile);
    if (!images.length) {
      setError("Choose an image file, such as PNG, JPEG, or WebP.");
      return;
    }
    if (batch) {
      setFiles((current) => [...current, ...images]);
      setSelected(images[0]);
      setNotice("");
    } else {
      reset();
      setFiles([images[0]]);
    }
    setError(images.length === incoming.length ? "" : "Files that weren’t images were skipped.");
    if (images[0]) setType(images[0].type === "image/jpeg" ? "image/jpeg" : images[0].type === "image/webp" ? "image/webp" : "image/png");
  }, [batch, busy, reset]);

  useEffect(() => {
    if (!file) return;
    let active = true;
    let opened: ImageBitmap | undefined;
    void openBitmap(file).then((result) => {
      opened = result;
      if (active) setDecoded({ file, bitmap: result });
      else result.close();
    }).catch(() => { if (active) setDecoded({ file, bitmap: null }); });
    return () => { active = false; opened?.close(); };
  }, [file]);

  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif,.avif", allows: isImageFile, multiple: batch, disabled: busy, onFiles: choose });

  useEffect(() => () => { job.current++; }, []);
  useEffect(() => {
    if (bitmap && canvas.current) {
      drawEdit(canvas.current, bitmap, cropping ? initialOrientation : orientation, null,
        { maxSide: 1152, opaque: type === "image/jpeg" });
    }
  }, [bitmap, cropping, orientation, type]);

  const updateCrop = (next: Crop) => {
    setFrame(next);
    setNotice("");
    setError("");
  };
  const changeRatio = (next: Ratio) => {
    if (!bitmap || !crop) return;
    setRatio(next);
    if (next !== "Free") updateCrop(centeredCrop(bitmap, next === "Original" ? bitmap.width / bitmap.height : cropRatios[next]));
  };
  const setPixel = (field: CropField, value: number) => {
    if (!bitmap || !crop) return;
    if (field === "x" || field === "y") {
      updateCrop(moveCrop(crop, bitmap, field === "x" ? value : crop.x, field === "y" ? value : crop.y));
    } else {
      const width = field === "width" ? value : lockedRatio === null ? crop.width : value * lockedRatio;
      updateCrop(resizeCrop(crop, bitmap, "se", width, field === "height" ? value : crop.height, lockedRatio));
    }
  };
  const changeOrientation = (update: Partial<Orientation>) => {
    setOrientation({ ...orientation, ...update });
    setNotice("");
    setError("");
  };
  const remove = (index: number) => {
    setFiles(files.filter((_, position) => position !== index));
    setError("");
    setNotice("");
  };

  const download = async () => {
    if (!bitmap || busy) return;
    const ticket = ++job.current;
    setBusy(true);
    setNotice("");
    setError("");
    const output = document.createElement("canvas");
    const suffix = cropping ? "cropped" : rotating ? "rotated" : "flipped";
    const entries: Record<string, Uint8Array<ArrayBuffer>> = {};
    let name = "";
    let blob: Blob | undefined;
    try {
      for (const [index, item] of files.entries()) {
        let source: ImageBitmap | undefined;
        try {
          source = item === file ? bitmap : await openBitmap(item);
        } catch {
          throw new Error("“" + item.name + "” could not be opened. Remove it or try another format.");
        }
        try {
          if (job.current !== ticket) return;
          drawEdit(output, source, orientation, crop, { opaque: type === "image/jpeg" });
          blob = await encodeImage(output, type, 0.92);
        } finally {
          if (source !== bitmap) source.close();
        }
        name = (item.name.replace(/\.[^.]+$/, "") || "image") + "-" + suffix + "." + imageTypes[type];
        if (files.length > 1) {
          const prefix = String(index + 1).padStart(String(files.length).length, "0") + "-";
          entries[prefix + name.replace(/[\\/:*?"<>|]/g, "_")] = new Uint8Array(await blob.arrayBuffer());
        }
      }
      if (files.length > 1) {
        const { zipSync } = await import("fflate");
        blob = new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });
        name = "flipped-images.zip";
      }
      if (job.current !== ticket || !blob) return;
      downloadBlob(blob, name);
      setNotice("Download started.");
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The image could not be exported.");
    } finally {
      output.width = output.height = 1;
      if (job.current === ticket) setBusy(false);
    }
  };

  const previewRatio = bitmap && cropping ? bitmap.width / bitmap.height : size ? size.width / size.height : 1;
  if (!file) return <>
    <FileDrop tool={tool} intake={intake} action={batch ? "Choose images" : "Choose image"}
      title={cropping ? "Drop an image to crop" : rotating ? "Drop an image to rotate" : "Drop images to flip"}
      formats={cropping ? "Drag the frame or enter exact pixels. Presets for square, 16:9, and more." : rotating ? "Turn by 90° or straighten by a few degrees." : "Flip one image or a whole batch. Several images download as a ZIP."} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(17rem,0.75fr)_minmax(0,1.25fr)] lg:items-start">
    {intake.input}
    <Panel className="lg:order-2">
      <PanelHeader title={cropping ? "Crop preview" : "Preview"}>
        {size && <span className="text-sm text-muted tabular-nums"><span className="sr-only">Output size </span>{size.width} × {size.height} px</span>}
      </PanelHeader>
      {!bitmap ? <div className="grid min-h-48 place-items-center p-4 text-center text-sm text-muted">
        {bitmap === null
          ? <Alert>“{file.name}” could not be opened. Try another image or a PNG or JPEG copy.</Alert>
          : <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Opening image…</p>}
      </div> : <div className="grid grid-cols-[minmax(0,1fr)] justify-items-center bg-stage p-4">
        <div className="checkerboard relative max-w-full overflow-hidden" style={{ aspectRatio: previewRatio, width: "calc(min(27rem, 50svh) * " + previewRatio + ")" }}>
          <canvas ref={canvas} role="img" aria-label={cropping ? "Original image with crop frame" : "Edited image"} className="absolute inset-0 block size-full" />
          {crop && <CropFrame crop={crop} bitmap={bitmap} ratio={lockedRatio} disabled={busy} onChange={updateCrop} />}
        </div>
      </div>}
      {crop && <p className="border-t border-line px-4 py-2.5 text-[0.82rem] text-muted">Drag the frame to move it, or drag a corner to resize.</p>}
    </Panel>
    <Panel className="lg:order-1">
      <PanelHeader title={cropping ? "Crop" : rotating ? "Rotate" : "Flip"}>
        <button type="button" className={linkButton} disabled={busy} onClick={intake.pick}><ImagePlus aria-hidden="true" />{batch ? "Add images" : "Replace"}</button>
      </PanelHeader>
      <fieldset className="grid grid-cols-[minmax(0,1fr)] min-w-0 gap-4 p-4" disabled={busy || !bitmap} aria-label={cropping ? "Crop settings" : "Image settings"}>
        {batch ? <ul aria-label="Images in batch" className="grid max-h-44 gap-1 overflow-y-auto">
          {files.map((item, index) => <li key={index} className="flex items-center gap-1">
            <button type="button" aria-pressed={file === item} aria-label={"Preview " + item.name} title={item.name} onClick={() => setSelected(item)}
              className={cx("min-h-11 min-w-0 flex-1 truncate rounded-lg px-2.5 text-left text-sm", file === item ? "bg-surface-3 font-semibold" : "hover:bg-surface-2")}>{item.name}</button>
            <button type="button" aria-label={"Remove " + item.name} onClick={() => remove(index)} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger"><X className="size-4" /></button>
          </li>)}
        </ul> : <p className="text-sm font-semibold [overflow-wrap:anywhere]">{file.name}</p>}
        {cropping && crop && bitmap && <>
          <Field label="Aspect ratio"><select value={ratio} onChange={(event) => changeRatio(event.target.value as Ratio)}>
            {Object.keys(cropRatios).map((option) => <option key={option}>{option}</option>)}
          </select></Field>
          <details className="rounded-xl border border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">Exact crop in pixels<ChevronDown className="size-4 text-muted transition-transform [details[open]_&]:rotate-180" aria-hidden="true" /></summary>
            <div className="grid grid-cols-2 gap-3 px-3 pb-3">
              <PixelInput label="Left (X)" value={crop.x} min={0} max={bitmap.width - crop.width} onChange={(value) => setPixel("x", value)} />
              <PixelInput label="Top (Y)" value={crop.y} min={0} max={bitmap.height - crop.height} onChange={(value) => setPixel("y", value)} />
              <PixelInput label="Width" value={crop.width} min={1} max={bitmap.width - crop.x} onChange={(value) => setPixel("width", value)} />
              <PixelInput label="Height" value={crop.height} min={1} max={bitmap.height - crop.y} onChange={(value) => setPixel("height", value)} />
            </div>
          </details>
        </>}
        {rotating && <>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Rotate 90 degrees">
            <button type="button" className={button("secondary")} onClick={() => changeOrientation({ turns: (orientation.turns + 3) % 4 })}><RotateCcw aria-hidden="true" />90° left</button>
            <button type="button" className={button("secondary")} onClick={() => changeOrientation({ turns: (orientation.turns + 1) % 4 })}><RotateCw aria-hidden="true" />90° right</button>
          </div>
          <RangeField label="Straighten" value={orientation.straighten} min={-45} max={45} unit="°" onChange={(straighten) => changeOrientation({ straighten })} scale={["−45°", "45°"]} />
        </>}
        {!cropping && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Flip direction">
          <button type="button" aria-pressed={orientation.horizontal} className={button(orientation.horizontal ? "primary" : "secondary")} onClick={() => changeOrientation({ horizontal: !orientation.horizontal })}><FlipHorizontal aria-hidden="true" />Horizontal</button>
          <button type="button" aria-pressed={orientation.vertical} className={button(orientation.vertical ? "primary" : "secondary")} onClick={() => changeOrientation({ vertical: !orientation.vertical })}><FlipVertical aria-hidden="true" />Vertical</button>
        </div>}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t border-line pt-4">
          <Field label="Output format"><select value={type} onChange={(event) => { setType(event.target.value as ImageType); setError(""); setNotice(""); }}><ImageFormatOptions /></select></Field>
          <button type="button" className={button("primary")} onClick={download}>
            {busy ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />{files.length > 1 ? "Download ZIP" : "Download"}</>}
          </button>
        </div>
        <button type="button" className={linkButton + " justify-self-start"} onClick={reset}>Reset edits</button>
        {files.some((item) => /\.(gif|webp|avif)$/i.test(item.name)) && <p className={subtle}>Animated images are saved as their first frame.</p>}
        {error && <Alert>{error}</Alert>}
        <span className="sr-only" role="status">{busy ? "Preparing download." : notice}</span>
      </fieldset>
    </Panel>
  </div>;
}

function PixelInput({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <Field label={label}><input type="number" min={min} max={max} step={1} value={draft ?? value}
    onBlur={() => setDraft(null)}
    onChange={(event) => {
      const number = event.target.valueAsNumber;
      setDraft(event.target.value);
      if (Number.isSafeInteger(number) && number >= min && number <= max) onChange(number);
    }} /></Field>;
}

function CropFrame({ crop, bitmap, ratio, disabled, onChange }: {
  crop: Crop; bitmap: ImageBitmap; ratio: number | null; disabled: boolean; onChange: (crop: Crop) => void;
}) {
  const drag = useRef<{ id: number; x: number; y: number; scaleX: number; scaleY: number; crop: Crop; corner: Corner | null }>(null);
  const percent = (value: number, axis: number) => (value / axis) * 100 + "%";
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || drag.current) return;
    const corner = (event.target as HTMLElement).dataset.corner as Corner | undefined;
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      scaleX: bitmap.width / bounds.width, scaleY: bitmap.height / bounds.height, crop, corner: corner ?? null,
    };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const pointer = drag.current;
    if (disabled || !pointer || pointer.id !== event.pointerId) return;
    const dx = (event.clientX - pointer.x) * pointer.scaleX;
    const dy = (event.clientY - pointer.y) * pointer.scaleY;
    const startCrop = pointer.crop;
    const { corner } = pointer;
    if (!corner) {
      onChange(moveCrop(startCrop, bitmap, startCrop.x + dx, startCrop.y + dy));
    } else {
      const dw = corner.endsWith("w") ? -dx : dx;
      const dh = corner.startsWith("n") ? -dy : dy;
      const widthDelta = ratio !== null && Math.abs(dh * ratio) > Math.abs(dw) ? dh * ratio : dw;
      onChange(resizeCrop(startCrop, bitmap, corner, startCrop.width + widthDelta, startCrop.height + dh, ratio));
    }
  };
  return <div className="crop-overlay absolute cursor-move touch-none" aria-hidden="true" style={{
    left: percent(crop.x, bitmap.width), top: percent(crop.y, bitmap.height),
    width: percent(crop.width, bitmap.width), height: percent(crop.height, bitmap.height),
  }} onPointerDown={start} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}>
    {(["nw", "ne", "sw", "se"] as const).map((corner) => <span key={corner} data-corner={corner}
      className={cx("crop-handle absolute z-10 size-12 -translate-x-1/2 -translate-y-1/2", corner[0] === "n" ? "top-0" : "top-full", corner[1] === "w" ? "left-0" : "left-full",
        corner === "nw" || corner === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize")} />)}
  </div>;
}
