"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, FlipHorizontal2, Maximize, Minus, Plus, RotateCw, Shrink, ImagePlus, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { Alert, cx, linkButton, Panel, PanelHeader } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";

type Item = { id: number; file: File; url: string; width: number; height: number };
type Backdrop = "checker" | "dark" | "light";
const formatBytes = (bytes: number) => bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
const steps = [0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 32];
let nextId = 1;

export function ImageViewerTool({ tool }: { tool: Tool }) {
  const [items, setItems] = useState<Item[]>([]);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null); // null = fit to screen
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [stage, setStage] = useState({ width: 1, height: 1 });
  const [error, setError] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const urls = useRef(new Set<string>());
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  // Active touch points, for pinch zoom with two fingers.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, multiple: true, onFiles: (files) => {
    setError("");
    void Promise.allSettled(files.map(async (file) => {
      const bitmap = await openBitmap(file);
      const url = URL.createObjectURL(file); urls.current.add(url);
      const item = { id: nextId++, file, url, width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return item;
    })).then((results) => {
      const added = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      if (added.length < results.length) setError("Some files could not be opened.");
      if (added.length) { setIndex(items.length); setItems((current) => [...current, ...added]); reset(); }
    });
  } });
  useEffect(() => { const owned = urls.current; return () => { for (const url of owned) URL.revokeObjectURL(url); }; }, []);
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setStage({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length]);

  const item = items[Math.min(index, items.length - 1)];
  const turned = rotation % 180 !== 0;
  const fit = item ? Math.min(1, (stage.width - 32) / (turned ? item.height : item.width), (stage.height - 32) / (turned ? item.width : item.height)) : 1;
  const scale = zoom ?? fit;
  function reset() { setZoom(null); setOffset({ x: 0, y: 0 }); setRotation(0); setFlipped(false); }
  const go = (step: number) => { if (items.length > 1) { setIndex((current) => (current + step + items.length) % items.length); reset(); } };
  /** Zooms to `next`, keeping the point under the cursor (relative to the stage center) in place. */
  const zoomTo = (next: number, at = { x: 0, y: 0 }) => {
    const clamped = Math.min(32, Math.max(0.02, next));
    setOffset((current) => ({ x: at.x - ((at.x - current.x) * clamped) / scale, y: at.y - ((at.y - current.y) * clamped) / scale }));
    setZoom(clamped);
  };
  // Wheel zoom needs a non-passive listener so the page doesn't scroll at the same time.
  const wheel = useRef<(event: WheelEvent) => void>(() => {});
  useEffect(() => {
    wheel.current = (event) => {
      event.preventDefault();
      const rect = stageRef.current!.getBoundingClientRect();
      zoomTo(scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 });
    };
  });
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const listener = (event: WheelEvent) => wheel.current(event);
    element.addEventListener("wheel", listener, { passive: false });
    return () => element.removeEventListener("wheel", listener);
  }, [items.length]);
  function fullscreen() { void stageRef.current?.requestFullscreen?.(); }
  const stepZoom = (direction: 1 | -1) => zoomTo(direction > 0 ? steps.find((value) => value > scale * 1.01) ?? 32 : [...steps].reverse().find((value) => value < scale * 0.99) ?? 0.02);

  if (!item) return <>
    <FileDrop tool={tool} intake={intake} action="Choose images" title="Drop images to view" formats="Zoom, pan, rotate, and flip through photos, with true pixel size and a transparency checkerboard. Nothing is uploaded." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const onKey = (event: ReactKeyboardEvent) => {
    const keys: Record<string, () => void> = { ArrowLeft: () => go(-1), ArrowRight: () => go(1), "+": () => stepZoom(1), "=": () => stepZoom(1), "-": () => stepZoom(-1), "0": reset, "1": () => zoomTo(1), r: () => setRotation((value) => (value + 90) % 360), f: fullscreen };
    const action = keys[event.key];
    if (action && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); action(); }
  };

  return <div {...intake.dropTarget}>
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{item.file.name} <span className="font-normal text-muted">· {item.width} × {item.height} · {formatBytes(item.file.size)}</span></span>}>
        <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Add</button>
        <button type="button" className={linkButton} onClick={() => { setItems([]); setIndex(0); }}><X aria-hidden="true" />Close all</button>
      </PanelHeader>
      <div role="toolbar" aria-label="View controls" className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5">
        {items.length > 1 && <><Control label="Previous image (←)" onClick={() => go(-1)}><ChevronLeft /></Control><span className="px-1 text-sm tabular-nums text-muted">{index + 1} / {items.length}</span><Control label="Next image (→)" onClick={() => go(1)}><ChevronRight /></Control><span className="mx-1 h-6 w-px bg-line" aria-hidden="true" /></>}
        <Control label="Zoom out (−)" onClick={() => stepZoom(-1)}><Minus /></Control>
        <button type="button" title="Actual size (1)" onClick={() => zoomTo(1)} className="min-h-10 min-w-16 rounded-lg px-2 text-sm font-semibold tabular-nums hover:bg-surface-2">{Math.round(scale * 100)}%</button>
        <Control label="Zoom in (+)" onClick={() => stepZoom(1)}><Plus /></Control>
        <Control label="Fit to screen (0)" onClick={reset} pressed={zoom === null}><Shrink /></Control>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
        <Control label="Rotate (R)" onClick={() => setRotation((value) => (value + 90) % 360)}><RotateCw /></Control>
        <Control label="Flip" onClick={() => setFlipped((value) => !value)} pressed={flipped}><FlipHorizontal2 /></Control>
        <Control label="Full screen (F)" onClick={fullscreen}><Maximize /></Control>
        <span className="ml-auto flex items-center gap-1 text-sm text-muted">Background
          {(["checker", "dark", "light"] as const).map((value) => <button key={value} type="button" aria-label={value + " background"} aria-pressed={backdrop === value} onClick={() => setBackdrop(value)}
            className={cx("size-7 rounded-md border-2", backdrop === value ? "border-brand" : "border-line-strong", value === "checker" ? "checkerboard" : value === "dark" ? "bg-zinc-900" : "bg-white")} />)}
        </span>
      </div>
      <div ref={stageRef} tabIndex={0} role="region" aria-label={"Image viewer: " + item.file.name + ". Arrow keys change image, plus and minus zoom, R rotates."} onKeyDown={onKey}
        className={cx("relative h-[min(75svh,48rem)] touch-none overflow-hidden outline-offset-[-3px] select-none", backdrop === "checker" ? "checkerboard" : backdrop === "dark" ? "bg-zinc-900" : "bg-white", scale > fit ? "cursor-grab active:cursor-grabbing" : "")}
        onPointerDown={(event) => {
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* not an active pointer */ }
          touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (touches.current.size === 2) {
            const [a, b] = [...touches.current.values()];
            pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale };
            drag.current = null;
          } else drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
        }}
        onPointerMove={(event) => {
          if (!touches.current.has(event.pointerId)) return;
          touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pinch.current && touches.current.size === 2) {
            const [a, b] = [...touches.current.values()], rect = event.currentTarget.getBoundingClientRect();
            zoomTo(pinch.current.scale * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.current.distance), { x: (a.x + b.x) / 2 - rect.left - rect.width / 2, y: (a.y + b.y) / 2 - rect.top - rect.height / 2 });
          } else if (drag.current) setOffset({ x: drag.current.ox + event.clientX - drag.current.x, y: drag.current.oy + event.clientY - drag.current.y });
        }}
        onPointerUp={(event) => { touches.current.delete(event.pointerId); if (touches.current.size < 2) pinch.current = null; drag.current = null; }}
        onPointerCancel={(event) => { touches.current.delete(event.pointerId); pinch.current = null; drag.current = null; }} onDoubleClick={(event) => { if (zoom === null) { const rect = event.currentTarget.getBoundingClientRect(); zoomTo(1, { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }); } else reset(); }}>
        {/* A plain img: next/image would resample, and this view needs exact pixels. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.url} alt={item.file.name} draggable={false} width={item.width} height={item.height}
          className={cx("absolute top-1/2 left-1/2 max-w-none", scale >= 2 && "[image-rendering:pixelated]")}
          style={{ width: item.width, height: item.height, transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${flipped ? -scale : scale}, ${scale})` }} />
      </div>
      {items.length > 1 && <ol aria-label="Images" className="flex gap-2 overflow-x-auto border-t border-line p-2">
        {items.map((entry, at) => <li key={entry.id} className="shrink-0"><button type="button" aria-current={at === index} aria-label={entry.file.name} onClick={() => { setIndex(at); reset(); }}
          className={cx("checkerboard block size-16 overflow-hidden rounded-lg border-2", at === index ? "border-brand" : "border-transparent opacity-75 hover:opacity-100")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={entry.url} alt="" className="size-full object-cover" />
        </button></li>)}
      </ol>}
    </Panel>
  </div>;
}

function Control({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}
    className={cx("grid size-10 place-items-center rounded-lg text-ink hover:bg-surface-2 [&_svg]:size-[1.1rem]", pressed && "bg-surface-2")}>{children}</button>;
}
