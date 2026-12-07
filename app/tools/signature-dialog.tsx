"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser, ImageUp, X } from "lucide-react";
import { Alert, button, cx, Segmented, subtle } from "../ui";

export type PlacedImage = { png: Uint8Array; aspect: number };
type Tab = "draw" | "type" | "upload";

const storageKey = "svakit-signature";
const inks = { black: "#111827", blue: "#1d4ed8" } as const;
const typefaces = [
  ["Script", "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive"],
  ["Elegant", "'Lucida Handwriting', 'Apple Chancery', 'URW Chancery L', cursive"],
  ["Plain", "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive"],
] as const;

/** Crops a canvas to its non-transparent pixels, with a little padding, and returns PNG bytes. */
async function trimmed(canvas: HTMLCanvasElement): Promise<PlacedImage | null> {
  const context = canvas.getContext("2d")!;
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 8) {
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  if (right < 0) return null;
  const pad = 8;
  left = Math.max(0, left - pad); top = Math.max(0, top - pad); right = Math.min(width - 1, right + pad); bottom = Math.min(height - 1, bottom + pad);
  const out = document.createElement("canvas");
  out.width = right - left + 1; out.height = bottom - top + 1;
  out.getContext("2d")!.drawImage(canvas, left, top, out.width, out.height, 0, 0, out.width, out.height);
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
  return blob ? { png: new Uint8Array(await blob.arrayBuffer()), aspect: out.width / out.height } : null;
}

const toDataUrl = (image: PlacedImage) => "data:image/png;base64," + btoa(Array.from(image.png, (byte) => String.fromCharCode(byte)).join(""));
function fromDataUrl(value: string): PlacedImage | null {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)\|([\d.]+)$/.exec(value);
  return match ? { png: Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0)), aspect: Number(match[2]) } : null;
}

/** Converts any image file to PNG bytes, optionally making a white background transparent (for scanned signatures). */
export async function imageFileToPng(file: File, clearWhite = false, maxSide = 2000): Promise<PlacedImage> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("This image could not be opened. Try a PNG or JPEG."); });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (clearWhite) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const lightness = Math.min(pixels.data[index], pixels.data[index + 1], pixels.data[index + 2]);
      if (lightness > 200) pixels.data[index + 3] = Math.round(Math.max(0, 255 - (lightness - 200) * 4.6));
    }
    context.putImageData(pixels, 0, 0);
    const cropped = await trimmed(canvas);
    if (cropped) return cropped;
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This image could not be converted.");
  return { png: new Uint8Array(await blob.arrayBuffer()), aspect: canvas.width / canvas.height };
}

export function SignatureDialog({ onDone, onClose }: { onDone: (image: PlacedImage) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pad = useRef<HTMLCanvasElement>(null);
  const [tab, setTab] = useState<Tab>("draw");
  const [ink, setInk] = useState<keyof typeof inks>("black");
  const [name, setName] = useState("");
  const [face, setFace] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const [upload, setUpload] = useState<File | null>(null);
  const [clearWhite, setClearWhite] = useState(true);
  const [remember, setRemember] = useState(false);
  const [saved] = useState<PlacedImage | null>(() => { try { const value = localStorage.getItem(storageKey); return value ? fromDataUrl(value) : null; } catch { return null; } });
  const [error, setError] = useState("");
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // Size the drawing pad to its box at device resolution.
  useEffect(() => {
    const canvas = pad.current;
    if (!canvas || tab !== "draw") return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * ratio); canvas.height = Math.round(canvas.clientHeight * ratio);
    const context = canvas.getContext("2d")!;
    context.scale(ratio, ratio);
    context.lineCap = "round"; context.lineJoin = "round"; context.lineWidth = 2.6;
    setDrawn(false);
  }, [tab]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => { const bounds = event.currentTarget.getBoundingClientRect(); return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }; };
  const finish = async () => {
    setError("");
    try {
      let result: PlacedImage | null = null;
      if (tab === "draw" && pad.current) result = await trimmed(pad.current);
      else if (tab === "type" && name.trim()) {
        const canvas = document.createElement("canvas");
        canvas.width = 1600; canvas.height = 400;
        const context = canvas.getContext("2d")!;
        context.font = "160px " + typefaces[face][1];
        context.fillStyle = inks[ink]; context.textBaseline = "middle";
        context.fillText(name.trim(), 40, 200, 1520);
        result = await trimmed(canvas);
      } else if (tab === "upload" && upload) result = await imageFileToPng(upload, clearWhite, 1200);
      if (!result) { setError(tab === "draw" ? "Draw your signature first." : tab === "type" ? "Type your name first." : "Choose an image first."); return; }
      try { if (remember) localStorage.setItem(storageKey, toDataUrl(result) + "|" + result.aspect); } catch { /* storage full or blocked */ }
      onDone(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The signature could not be created."); }
  };

  return <dialog ref={dialog} onClose={onClose} aria-labelledby="signature-title"
    className="m-auto w-[min(36rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/50">
    <div className="flex items-center justify-between border-b border-line px-4 py-3">
      <h2 id="signature-title" className="font-bold">Create a signature</h2>
      <button type="button" className={button("ghost")} aria-label="Close" onClick={() => dialog.current?.close()}><X aria-hidden="true" /></button>
    </div>
    <div className="grid gap-4 p-4">
      {saved && <button type="button" className="flex items-center gap-3 rounded-xl border border-line p-2 text-left hover:bg-surface-2" onClick={() => onDone(saved)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- saved signature preview */}
        <img src={toDataUrl(saved)} alt="Saved signature" className="h-12 max-w-40 rounded bg-white object-contain p-1" />
        <span className="text-sm"><strong className="block">Use saved signature</strong><span className="text-muted">Stored only in this browser.</span></span>
      </button>}
      <Segmented label="Method" value={tab} options={[["draw", "Draw"], ["type", "Type"], ["upload", "Upload"]]} onChange={setTab} />
      {tab !== "upload" && <Segmented label="Ink" value={ink} options={[["black", "Black"], ["blue", "Blue"]]} onChange={setInk} />}
      {tab === "draw" && <div className="grid gap-2">
        <canvas ref={pad} aria-label="Signature pad. Draw with your mouse, finger, or pen." className="h-44 w-full touch-none rounded-xl border border-line-strong bg-white"
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); last.current = point(event); const context = event.currentTarget.getContext("2d")!; context.strokeStyle = inks[ink]; context.beginPath(); context.arc(last.current.x, last.current.y, 1.2, 0, Math.PI * 2); context.fillStyle = inks[ink]; context.fill(); setDrawn(true); }}
          onPointerMove={(event) => {
            if (!last.current) return;
            const next = point(event), context = event.currentTarget.getContext("2d")!;
            context.strokeStyle = inks[ink]; context.beginPath(); context.moveTo(last.current.x, last.current.y); context.lineTo(next.x, next.y); context.stroke();
            last.current = next;
          }}
          onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} />
        <div className="flex items-center justify-between text-sm"><span className="text-muted">{drawn ? "Looks good? Choose Use signature." : "Sign inside the box."}</span>
          <button type="button" className={button("ghost")} disabled={!drawn} onClick={() => { const canvas = pad.current; if (canvas) { canvas.getContext("2d")!.clearRect(0, 0, canvas.width, canvas.height); setDrawn(false); } }}><Eraser aria-hidden="true" />Clear</button>
        </div>
      </div>}
      {tab === "type" && <div className="grid gap-2">
        <label className="grid gap-1.5 text-sm font-semibold">Your name<input type="text" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
        <div className="grid gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label="Style">
          {typefaces.map(([label, family], index) => <button key={label} type="button" role="radio" aria-checked={face === index} onClick={() => setFace(index)}
            className={cx("min-h-16 truncate rounded-xl border bg-white px-3 text-2xl", face === index ? "border-brand ring-2 ring-brand/40" : "border-line")} style={{ fontFamily: family, color: inks[ink] }}>
            {name.trim() || label}
          </button>)}
        </div>
      </div>}
      {tab === "upload" && <div className="grid gap-2">
        <label className={button("secondary", "w-fit")}><ImageUp aria-hidden="true" />{upload ? upload.name : "Choose an image"}<input type="file" accept="image/*" className="sr-only" onChange={(event) => setUpload(event.target.files?.[0] ?? null)} /></label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={clearWhite} onChange={(event) => setClearWhite(event.target.checked)} />Remove the white background</label>
      </div>}
      <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />Remember on this device</label>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={button("ghost")} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className={button("primary")} onClick={() => { void finish(); }}>Use signature</button>
      </div>
      <p className={subtle}>Your signature stays on this device. Remembered signatures are kept only in this browser.</p>
    </div>
  </dialog>;
}
