"use client";

import { useEffect, useRef, useState } from "react";
import { Crosshair, Download, FileUp } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { containRect, coverCrop, sizes, type Size } from "@/lib/social/image";
import { Alert, button, ColorField, cx, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadZip } from "./workspace-panels";

type Fit = "crop" | "fit-blur" | "fit-color";

/** Draws the photo into one platform size: cropped around the focal point, or fitted whole over a blurred copy or a color. */
function render(canvas: HTMLCanvasElement, photo: ImageBitmap, size: Size, fit: Fit, focus: { x: number; y: number }, color: string, scale = 1) {
  canvas.width = Math.round(size.width * scale); canvas.height = Math.round(size.height * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.imageSmoothingQuality = "high";
  if (fit === "crop") {
    const r = coverCrop(photo.width, photo.height, size.width, size.height, focus.x, focus.y);
    c.drawImage(photo, r.x, r.y, r.width, r.height, 0, 0, size.width, size.height);
    return;
  }
  if (fit === "fit-blur") {
    const r = coverCrop(photo.width, photo.height, size.width, size.height, focus.x, focus.y);
    c.filter = `blur(${Math.round(Math.min(size.width, size.height) / 25)}px) brightness(0.85)`;
    // Draw slightly larger so the blur doesn't leave pale edges.
    c.drawImage(photo, r.x, r.y, r.width, r.height, -size.width * 0.05, -size.height * 0.05, size.width * 1.1, size.height * 1.1);
    c.filter = "none";
  } else { c.fillStyle = /^#[0-9a-f]{6}$/i.test(color) ? color : "#ffffff"; c.fillRect(0, 0, size.width, size.height); }
  const r = containRect(photo.width, photo.height, size.width, size.height);
  c.drawImage(photo, r.x, r.y, r.width, r.height);
}

const toBlob = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("too large")), type, 0.9));

export function SocialResizerTool({ tool }: { tool: Tool }) {
  const [photo, setPhoto] = useState<{ bitmap: ImageBitmap; name: string; url: string } | null>(null);
  const [picked, setPicked] = useState<string[]>(["instagram-post", "instagram-story", "x-post", "linkedin-post", "og", "youtube-thumbnail"]);
  const [fit, setFit] = useState<Fit>("crop");
  const [color, setColor] = useState("#ffffff");
  const [focus, setFocus] = useState({ x: 0.5, y: 0.5 });
  const [format, setFormat] = useState<"image/jpeg" | "image/png" | "image/webp">("image/jpeg");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*", allows: (f) => f.type.startsWith("image/"), onFiles: ([file]) => {
    setError("");
    createImageBitmap(file).then((bitmap) => { setPhoto((old) => { if (old) URL.revokeObjectURL(old.url); return { bitmap, name: file.name.replace(/\.[^.]+$/, ""), url: URL.createObjectURL(file) }; }); setFocus({ x: 0.5, y: 0.5 }); }, () => setError("This image couldn’t be opened. Try a PNG, JPEG, or WebP."));
  } });
  const chosen = sizes.filter((s) => picked.includes(s.id));
  const ext = format === "image/jpeg" ? "jpg" : format.split("/")[1];
  const saveOne = async (size: Size) => {
    if (!photo) return;
    const canvas = document.createElement("canvas");
    render(canvas, photo.bitmap, size, fit, focus, color);
    downloadBlob(await toBlob(canvas, format), `${photo.name}-${size.id}-${size.width}x${size.height}.${ext}`);
  };
  const saveAll = async () => {
    if (!photo) return;
    setBusy(true); setError("");
    try {
      const files = [];
      for (const size of chosen) {
        const canvas = document.createElement("canvas");
        render(canvas, photo.bitmap, size, fit, focus, color);
        files.push({ name: `${photo.name}-${size.id}-${size.width}x${size.height}.${ext}`, data: await toBlob(canvas, format) });
      }
      await downloadZip(files, `${photo.name}-social-sizes.zip`);
    } catch { setError("Some sizes couldn’t be made. Try fewer at once."); }
    finally { setBusy(false); }
  };
  if (!photo) return <FileDrop tool={tool} intake={intake} title="Open a photo" formats="JPEG, PNG, WebP, or AVIF. Get it cropped for every platform at once." action="Choose photo" />;
  const small = photo.bitmap.width < 1080 || photo.bitmap.height < 1080;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start" {...intake.dropTarget}>
    {intake.input}
    <div className="grid gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title="Focal point"><button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Change</button></PanelHeader>
        <div className="p-3">
          <button type="button" aria-label="Set the focal point: click the part of the photo to keep in every crop" className="relative block w-full cursor-crosshair overflow-hidden rounded-lg"
            onClick={(event) => { const r = event.currentTarget.getBoundingClientRect(); setFocus({ x: Math.min(1, Math.max(0, (event.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (event.clientY - r.top) / r.height)) }); }}
            onKeyDown={(event) => { const step = 0.05, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]; if (d) { event.preventDefault(); setFocus((f) => ({ x: Math.min(1, Math.max(0, f.x + d[0])), y: Math.min(1, Math.max(0, f.y + d[1])) })); } }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            <img src={photo.url} alt="" className="block w-full" />
            <Crosshair aria-hidden="true" className="absolute size-8 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-[0_0_2px_black]" style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }} />
          </button>
          <p className={subtle + " mt-2"}>Click, or use the arrow keys, to choose what every crop keeps. {photo.bitmap.width} × {photo.bitmap.height} px.</p>
          {small && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">This photo is under 1080 px on one side, so some sizes will be enlarged and look soft.</p>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Options" />
        <div className="grid gap-3 p-4">
          <Segmented label="Fit" value={fit} options={[["crop", "Crop to fill"], ["fit-blur", "Whole + blur"], ["fit-color", "Whole + color"]]} onChange={setFit} />
          {fit === "fit-color" && <ColorField label="Background" value={color} onChange={setColor} />}
          <Segmented label="Save as" value={format} options={[["image/jpeg", "JPG"], ["image/png", "PNG"], ["image/webp", "WebP"]]} onChange={setFormat} />
          <button type="button" className={button("primary")} disabled={!chosen.length || busy} onClick={() => { void saveAll(); }}><Download aria-hidden="true" />{busy ? "Making…" : `Download ${chosen.length} as ZIP`}</button>
          {error && <Alert>{error}</Alert>}
        </div>
      </Panel>
    </div>
    <Panel>
      <PanelHeader title={`Sizes · ${chosen.length} selected`}>
        <button type="button" className={button("ghost")} onClick={() => setPicked(picked.length === sizes.length ? [] : sizes.map((s) => s.id))}>{picked.length === sizes.length ? "Select none" : "Select all"}</button>
      </PanelHeader>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 p-3">
        {sizes.map((size) => <SizeCard key={size.id} size={size} photo={photo.bitmap} fit={fit} focus={focus} color={color} checked={picked.includes(size.id)}
          onToggle={() => setPicked(picked.includes(size.id) ? picked.filter((p) => p !== size.id) : [...picked, size.id])} onSave={() => { void saveOne(size); }} />)}
      </ul>
    </Panel>
  </div>;
}

function SizeCard({ size, photo, fit, focus, color, checked, onToggle, onSave }: { size: Size; photo: ImageBitmap; fit: Fit; focus: { x: number; y: number }; color: string; checked: boolean; onToggle: () => void; onSave: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (canvas.current) render(canvas.current, photo, size, fit, focus, color, Math.min(1, 420 / Math.max(size.width, size.height))); }, [photo, size, fit, focus, color]);
  return <li className={cx("grid content-start gap-2 rounded-xl border p-2", checked ? "border-brand" : "border-line opacity-80")}>
    <div className="checkerboard flex aspect-square items-center justify-center overflow-hidden rounded-lg p-2">
      {/* Width and height come from the canvas itself, so the crop is never stretched. */}
      <canvas ref={canvas} className="block max-h-full max-w-full object-contain shadow" role="img" aria-label={`${size.name} preview`} />
    </div>
    <div className="flex items-start justify-between gap-2">
      <label className="flex min-h-10 items-start gap-2 text-sm"><input type="checkbox" checked={checked} onChange={onToggle} className="mt-0.5" /><span><span className="font-semibold">{size.name}</span><br /><span className="text-xs text-muted tabular-nums">{size.width} × {size.height}</span></span></label>
      <button type="button" aria-label={`Download ${size.name}`} className={button("ghost")} onClick={onSave}><Download aria-hidden="true" /></button>
    </div>
  </li>;
}


