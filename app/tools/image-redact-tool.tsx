"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { Download, FileUp, LoaderCircle, Plus, Trash2, Undo2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { applyEffect, defaultParams } from "@/lib/image-effects";
import type { Pixels } from "@/lib/image-effects";
import { dragRect } from "@/lib/pdf-view";
import type { Rect } from "@/lib/pdf-view";
import { Alert, button, ColorField, cx, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Style = "pixelate" | "blur" | "solid";
const PREVIEW = 1400;

/** Draws the image with every box covered. Boxes are in image pixels; `scale` maps them to the canvas. */
function render(canvas: HTMLCanvasElement, image: ImageBitmap, boxes: Rect[], style: Style, strength: number, color: string, scale: number) {
  canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const box of boxes) {
    const x = Math.max(0, Math.floor(box.x * scale)), y = Math.max(0, Math.floor(box.y * scale));
    const w = Math.min(canvas.width - x, Math.ceil(box.width * scale)), h = Math.min(canvas.height - y, Math.ceil(box.height * scale));
    if (w < 1 || h < 1) continue;
    if (style === "solid") { c.fillStyle = color; c.fillRect(x, y, w, h); continue; }
    const side = Math.min(w, h);
    if (style === "pixelate") {
      // Blocks scale with the box so even small text becomes unreadable.
      const block = Math.max(4, Math.round((side * (8 + strength * 0.4)) / 100));
      const { data } = c.getImageData(x, y, w, h);
      const out = applyEffect({ data, width: w, height: h } as Pixels, "pixelate", { ...defaultParams, size: block });
      c.putImageData(new ImageData(new Uint8ClampedArray(out.data), w, h), x, y);
    } else {
      // Blur samples a margin around the box so the edges don't pull in unblurred pixels, then crops back.
      const radius = Math.max(4, Math.round((side * (6 + strength * 0.3)) / 100)), m = radius * 2;
      const sx = Math.max(0, x - m), sy = Math.max(0, y - m), sw = Math.min(canvas.width - sx, w + 2 * m), sh = Math.min(canvas.height - sy, h + 2 * m);
      const { data } = c.getImageData(sx, sy, sw, sh);
      const out = applyEffect({ data, width: sw, height: sh } as Pixels, "blur", { ...defaultParams, radius });
      const full = new ImageData(new Uint8ClampedArray(out.data), sw, sh);
      c.putImageData(full, sx, sy, x - sx, y - sy, w, h);
    }
  }
}

export function ImageRedactTool({ tool }: { tool: Tool }) {
  const [source, setSource] = useState<{ file: File; image: ImageBitmap } | null>(null);
  const [boxes, setBoxes] = useState<Rect[]>([]);
  const [history, setHistory] = useState<Rect[][]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [style, setStyle] = useState<Style>("pixelate");
  const [strength, setStrength] = useState(50);
  const [color, setColor] = useState("#000000");
  const [draft, setDraft] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<{ mode: "draw" | "move"; start: { x: number; y: number }; origin?: Rect; index?: number } | null>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openBitmap(file).then((image) => { setSource({ file, image }); setBoxes([]); setHistory([]); setSelected(null); }).catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });
  const scale = source ? Math.min(1, PREVIEW / Math.max(source.image.width, source.image.height)) : 1;

  useEffect(() => {
    if (!source || !canvas.current) return;
    const frame = requestAnimationFrame(() => { if (canvas.current) render(canvas.current, source.image, boxes, style, strength, color, scale); });
    return () => cancelAnimationFrame(frame);
  }, [source, boxes, style, strength, color, scale]);

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title="Drop an image to blur or redact" formats="Hide faces, license plates, names, and numbers with pixelation, blur, or solid boxes before sharing." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const size = { width: source.image.width, height: source.image.height };
  const commit = (next: Rect[]) => { setHistory((list) => [...list.slice(-30), boxes]); setBoxes(next); };
  const point = (event: ReactPointerEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(size.width, ((event.clientX - rect.left) / rect.width) * size.width)), y: Math.max(0, Math.min(size.height, ((event.clientY - rect.top) / rect.height) * size.height)) };
  };
  const hit = (p: { x: number; y: number }) => { for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return i; } return -1; };
  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic */ }
    const p = point(event), index = hit(p);
    if (index >= 0) { setSelected(index); gesture.current = { mode: "move", start: p, origin: boxes[index], index }; }
    else { setSelected(null); gesture.current = { mode: "draw", start: p }; }
  };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const p = point(event);
    if (g.mode === "draw") setDraft(dragRect(g.start, p, size));
    else if (g.origin && g.index !== undefined) {
      const o = g.origin, x = Math.max(0, Math.min(size.width - o.width, o.x + p.x - g.start.x)), y = Math.max(0, Math.min(size.height - o.height, o.y + p.y - g.start.y));
      setBoxes((list) => list.map((box, at) => at === g.index ? { ...box, x, y } : box));
    }
  };
  const onUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.mode === "draw" && draft && draft.width > 4 && draft.height > 4) { commit([...boxes, draft]); setSelected(boxes.length); }
    else if (g?.mode === "move" && g.origin) setHistory((list) => [...list.slice(-30), boxes.map((box, at) => at === g.index ? g.origin! : box)]);
    setDraft(null);
  };
  const addBox = () => {
    const w = Math.round(size.width / 4), h = Math.round(size.height / 6);
    commit([...boxes, { x: Math.round((size.width - w) / 2), y: Math.round((size.height - h) / 2), width: w, height: h }]);
    setSelected(boxes.length);
  };
  const onKey = (event: ReactKeyboardEvent) => {
    if (selected === null) return;
    const step = (event.shiftKey ? 10 : 1) * Math.max(1, Math.round(1 / scale));
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); commit(boxes.filter((_, at) => at !== selected)); setSelected(null); return; }
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setBoxes((list) => list.map((box, at) => {
      if (at !== selected) return box;
      // Alt + arrows resize; arrows alone move.
      if (event.altKey) return { ...box, width: Math.max(8, Math.min(size.width - box.x, box.width + move[0])), height: Math.max(8, Math.min(size.height - box.y, box.height + move[1])) };
      return { ...box, x: Math.max(0, Math.min(size.width - box.width, box.x + move[0])), y: Math.max(0, Math.min(size.height - box.height, box.y + move[1])) };
    }));
  };
  const save = async () => {
    setBusy(true); setError("");
    try {
      const out = document.createElement("canvas");
      render(out, source.image, boxes, style, strength, color, 1);
      const type = source.file.type === "image/jpeg" || source.file.type === "image/webp" ? source.file.type : "image/png";
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, type, 0.92));
      if (!blob) throw new Error("The image could not be saved.");
      // The saved file is a new image of the pixels, so the original's metadata is not carried over.
      downloadBlob(blob, (source.file.name.replace(/\.[^.]+$/, "") || "image") + "-redacted." + (type === "image/jpeg" ? "jpg" : type.split("/")[1]));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The image could not be saved."); }
    finally { setBusy(false); }
  };
  const pct = (value: number, of: number) => (value / of) * 100 + "%";
  const shown = draft ? [...boxes, draft] : boxes;

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{source.file.name}</span>}>
        <button type="button" className={linkButton} disabled={!history.length} onClick={() => { setBoxes(history[history.length - 1]); setHistory((list) => list.slice(0, -1)); setSelected(null); }}><Undo2 aria-hidden="true" />Undo</button>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <p className={subtle + " border-b border-line px-4 py-2.5"}>Drag over areas to hide. Drag a box to move it. With a box selected, arrow keys move it, Alt + arrows resize, and Delete removes it.</p>
      <div className="grid place-items-center bg-stage p-3">
        <div tabIndex={0} role="application" aria-label={"Image with " + boxes.length + " redaction boxes"} onKeyDown={onKey}
          className="relative max-w-full cursor-crosshair touch-none outline-offset-2 select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <canvas ref={canvas} className="block h-auto max-h-[70svh] w-auto max-w-full" />
          {shown.map((box, index) => <span key={index} aria-hidden="true" style={{ left: pct(box.x, size.width), top: pct(box.y, size.height), width: pct(box.width, size.width), height: pct(box.height, size.height) }}
            className={cx("pointer-events-none absolute border-2", index === selected ? "border-brand shadow-[0_0_0_2px_rgb(255_255_255/0.8)]" : draft && index === boxes.length ? "border-dashed border-white mix-blend-difference" : "border-white/70 border-dashed")} />)}
        </div>
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title={boxes.length + (boxes.length === 1 ? " area" : " areas")}>
        <button type="button" className={linkButton} onClick={addBox}><Plus aria-hidden="true" />Add box</button>
        {selected !== null && <button type="button" className={linkButton} onClick={() => { commit(boxes.filter((_, at) => at !== selected)); setSelected(null); }}><Trash2 aria-hidden="true" />Remove</button>}
      </PanelHeader>
      <div className="grid gap-4 p-4">
        <Segmented label="Style" value={style} options={[["pixelate", "Pixelate"], ["blur", "Blur"], ["solid", "Solid box"]]} onChange={setStyle} />
        {style === "solid" ? <ColorField label="Box color" value={color} onChange={setColor} /> : <RangeField label="Strength" value={strength} min={0} max={100} unit="%" onChange={setStrength} />}
        {style === "blur" && <p className={subtle}>Light blur on text can sometimes be reversed. For names, numbers, and documents, use Pixelate at high strength or a solid box.</p>}
        <button type="button" className={button("primary")} disabled={busy || !boxes.length} onClick={() => { void save(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Download redacted image</button>
        <p className={subtle}>The download is a new image, so hidden areas can’t be uncovered and the original’s metadata (like GPS) is not included.</p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
