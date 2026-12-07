"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ArrowUpRight, ChevronLeft, ChevronRight, Circle, Eraser, Expand, Shrink, Highlighter, ImagePlus, LayoutGrid, Minus, MousePointer2, PenLine, Pencil, Signature,
  Square, Strikethrough, Trash2, Type, Underline, Undo2,
} from "lucide-react";
import { lineHeight, moveAnnotation, pageTransform, viewRect } from "@/lib/pdf-annotate";
import type { Annotation, Box, PageTransform, Point, ViewBox } from "@/lib/pdf-annotate";
import type { OrganizedPage } from "@/lib/pdf-organize";
import { normalizeRotation } from "@/lib/pdf-pages";
import { button, ColorField, cx, RangeField, subtle } from "../ui";
import { imageFileToPng, SignatureDialog } from "./signature-dialog";
import type { PlacedImage } from "./signature-dialog";

export type EditorTool = "select" | "text" | Box | "ink" | "line" | "arrow" | "signature" | "image";
type Notes = Record<number, Annotation[]>;
type Draft = { kind: "box" | "line" | "ink" | "place"; start: { x: number; y: number }; end: { x: number; y: number }; points: { x: number; y: number }[] };
type Drag = { id: number; mode: "move" | "resize"; start: { x: number; y: number }; original: Annotation; current: Annotation };

const tools: [EditorTool, string, ReactNode][] = [
  ["select", "Select and move", <MousePointer2 key="i" />], ["text", "Text", <Type key="i" />], ["highlight", "Highlight", <Highlighter key="i" />],
  ["underline", "Underline", <Underline key="i" />], ["strike", "Strikethrough", <Strikethrough key="i" />], ["ink", "Draw", <Pencil key="i" />],
  ["rect", "Rectangle", <Square key="i" />], ["ellipse", "Ellipse", <Circle key="i" />], ["line", "Line", <Minus key="i" />], ["arrow", "Arrow", <ArrowUpRight key="i" />],
  ["whiteout", "White-out (cover content)", <Eraser key="i" />], ["signature", "Signature", <Signature key="i" />], ["image", "Image", <ImagePlus key="i" />],
];
let nextId = 1;

let measurer: CanvasRenderingContext2D | null = null;
/** Width of text in the editor’s font, close to Helvetica used in the PDF. */
export function measureText(text: string, size: number) {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * size * 0.55;
  measurer.font = size + "px Helvetica, Arial, sans-serif";
  return measurer.measureText(text).width;
}
const textBox = (note: Extract<Annotation, { kind: "text" }>) => {
  const lines = note.text.split(/\r?\n/);
  return { width: Math.max(8, ...lines.map((line) => measureText(line, note.size))), height: lines.length * note.size * lineHeight };
};

/** Where each page sits on screen: its crop box and its total rotation. Blank pages use the size of the page before them. */
async function pageGeometry(document: PDFDocumentProxy | null | undefined, pages: readonly OrganizedPage[], index: number): Promise<{ view: ViewBox; rotation: number }> {
  const page = pages[index];
  if (page.source !== null && document) {
    const pdfPage = await document.getPage(page.source + 1);
    return { view: pdfPage.view as ViewBox, rotation: normalizeRotation(pdfPage.rotate + page.rotation) };
  }
  let size = { width: 595.28, height: 841.89 };
  for (let position = index - 1; position >= -1 && document; position--) {
    const previous = position >= 0 ? pages[position].source : 0;
    if (previous === null) continue;
    if (previous < document.numPages) { const [x0, y0, x1, y1] = (await document.getPage(previous + 1)).view; size = { width: x1 - x0, height: y1 - y0 }; }
    break;
  }
  return { view: [0, 0, size.width, size.height], rotation: normalizeRotation(page.rotation) };
}

export function PageEditor({ document, pages, index, notes, onNotes, onIndex, onClose, initialTool = "select", closeLabel = "All pages" }: {
  document: PDFDocumentProxy | null | undefined; pages: readonly OrganizedPage[]; index: number; notes: Notes;
  onNotes: (pageId: number, list: Annotation[]) => void; onIndex: (index: number) => void; onClose: () => void; initialTool?: EditorTool; closeLabel?: string;
}) {
  const page = pages[index];
  const list = useMemo(() => notes[page.id] ?? [], [notes, page.id]);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<EditorTool>(initialTool);
  const [color, setColor] = useState("#dc2626");
  const [width, setWidth] = useState(2);
  const [opacity, setOpacity] = useState(100);
  const [size, setSize] = useState(14);
  const [selected, setSelected] = useState<number | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [fitWidth, setFitWidth] = useState(false);
  const [geometry, setGeometry] = useState<{ id: number; transform: PageTransform } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editing, setEditing] = useState<{ id: number | null; at: Point; text: string; size: number; color: string; rotation: number } | null>(null);
  const [pending, setPending] = useState<PlacedImage | null>(null);
  const [signing, setSigning] = useState(initialTool === "signature");
  const [history, setHistory] = useState<[number, Annotation[]][]>([]);
  const [message, setMessage] = useState("");

  const commit = useCallback((next: Annotation[]) => {
    setHistory((past) => [...past.slice(-99), [page.id, notes[page.id] ?? []]]);
    onNotes(page.id, next);
  }, [notes, onNotes, page.id]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setFrameWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Render the page and work out its screen geometry.
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !frameWidth) return;
    let active = true;
    let task: RenderTask | undefined;
    void (async () => {
      const { view, rotation } = await pageGeometry(document, pages, index);
      const natural = pageTransform(view, rotation, 1);
      // Desktop shows the whole page; phones (or Fit width) use the full width.
      const byWidth = (frameWidth - 24) / natural.width, byHeight = Math.max(420, window.innerHeight - 190) / natural.height;
      const scale = Math.min(2.5, Math.max(0.3, fitWidth || frameWidth < 640 ? byWidth : Math.min(byWidth, byHeight)));
      const transform = pageTransform(view, rotation, scale);
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      surface.width = Math.floor(transform.width * ratio); surface.height = Math.floor(transform.height * ratio);
      surface.style.width = Math.floor(transform.width) + "px"; surface.style.height = Math.floor(transform.height) + "px";
      const context = surface.getContext("2d")!;
      context.fillStyle = "#fff"; context.fillRect(0, 0, surface.width, surface.height);
      if (page.source !== null && document) {
        const pdfPage = await document.getPage(page.source + 1);
        if (!active) return;
        task = pdfPage.render({ canvas: surface, viewport: pdfPage.getViewport({ scale: scale * ratio, rotation }) });
        await task.promise;
      }
      if (active) setGeometry({ id: page.id, transform });
    })().catch(() => {});
    return () => { active = false; task?.cancel(); };
  }, [document, pages, index, page, frameWidth, fitWidth]);

  const transform = geometry?.id === page.id ? geometry.transform : null;

  // On touch screens, a finger scrolls the page in Select mode unless it lands on an annotation;
  // with a drawing tool it draws. touch-action can't change mid-gesture, so decide on touchstart.
  const hasOverlay = Boolean(transform);
  useEffect(() => {
    const element = overlay.current;
    if (!element) return;
    const start = (event: TouchEvent) => {
      if (tool !== "select" || (event.target as Element).closest("[data-note]")) event.preventDefault();
    };
    element.addEventListener("touchstart", start, { passive: false });
    return () => element.removeEventListener("touchstart", start);
  }, [tool, hasOverlay]);

  // Keep the chosen tool visible in the scrolling tool row on phones.
  useEffect(() => {
    const row = rail.current, active = row?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (row && active && row.scrollWidth > row.clientWidth) row.scrollLeft = active.offsetLeft - row.clientWidth / 2 + active.offsetWidth / 2;
  }, [tool]);
  const selectedNote = list.find((note) => note.id === selected) ?? null;

  const remove = useCallback((id: number) => { commit(list.filter((note) => note.id !== id)); setSelected(null); setMessage("Annotation deleted."); }, [commit, list]);
  const undo = useCallback(() => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(history.slice(0, -1));
    onNotes(last[0], last[1]);
    setSelected(null);
    setMessage("Undid the last change.");
  }, [history, onNotes]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.target instanceof Element && event.target.closest("input, textarea, select, dialog"))) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selected !== null) { event.preventDefault(); remove(selected); }
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); undo(); }
      else if (event.key === "Escape") { setSelected(null); setDraft(null); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [remove, selected, undo]);

  const style = { color: tool === "highlight" ? "#facc15" : color, opacity: tool === "highlight" ? 0.4 : opacity / 100 };
  const update = (patch: Partial<{ color: string; width: number; opacity: number; size: number }>) => {
    if (patch.color !== undefined) setColor(patch.color);
    if (patch.width !== undefined) setWidth(patch.width);
    if (patch.opacity !== undefined) setOpacity(patch.opacity);
    if (patch.size !== undefined) setSize(patch.size);
    if (selectedNote) {
      const next = { ...selectedNote } as Annotation & { width?: number; size?: number };
      if (patch.color !== undefined && next.kind !== "whiteout" && next.kind !== "image") next.color = patch.color;
      if (patch.opacity !== undefined) next.opacity = patch.opacity / 100;
      if (patch.width !== undefined && "width" in next && next.kind !== "text" && next.kind !== "image") next.width = patch.width;
      if (patch.size !== undefined && next.kind === "text") next.size = patch.size;
      commit(list.map((note) => note.id === next.id ? next as Annotation : note));
    }
  };

  const local = (event: React.PointerEvent) => { const bounds = (event.currentTarget as Element).getBoundingClientRect(); return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }; };
  const finishText = () => {
    if (!editing || !transform) { setEditing(null); return; }
    const text = editing.text.replace(/\s+$/, "");
    if (!text) { if (editing.id !== null) commit(list.filter((note) => note.id !== editing.id)); }
    else if (editing.id !== null) commit(list.map((note) => note.id === editing.id && note.kind === "text" ? { ...note, text, size: editing.size, color: editing.color, images: undefined } : note));
    else commit([...list, { id: nextId++, kind: "text", at: editing.at, text, size: editing.size, color: editing.color, opacity: opacity / 100, rotation: transform.rotation }]);
    setEditing(null);
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!transform || editing) { if (editing) finishText(); return; }
    const point = local(event);
    const target = (event.target as Element).closest("[data-note]");
    const handle = (event.target as Element).closest("[data-handle]");
    if (tool === "select" || (target && tool !== "ink")) {
      if (!target) { setSelected(null); return; }
      const id = Number(target.getAttribute("data-note"));
      const note = list.find((item) => item.id === id);
      if (!note) return;
      if (tool !== "select") setTool("select");
      setSelected(id);
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* optional */ }
      setDrag({ id, mode: handle ? "resize" : "move", start: point, original: note, current: note });
      return;
    }
    setSelected(null);
    if (tool === "text") {
      setEditing({ id: null, at: transform.toUser(point.x, point.y - size * transform.scale * 0.15), text: "", size, color, rotation: transform.rotation });
      return;
    }
    if (tool === "signature" || tool === "image") {
      if (!pending) { if (tool === "signature") setSigning(true); else picker.current?.click(); return; }
    }
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* optional */ }
    const kind: Draft["kind"] = tool === "ink" ? "ink" : tool === "line" || tool === "arrow" ? "line" : tool === "signature" || tool === "image" ? "place" : "box";
    setDraft({ kind, start: point, end: point, points: [point] });
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!transform) return;
    const point = local(event);
    if (drag) {
      const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
      let current: Annotation = drag.original;
      if (drag.mode === "move") current = moveAnnotation(drag.original, transform, dx, dy);
      else if ("b" in drag.original && "a" in drag.original) {
        // Resize by moving the corner that is bottom-right on screen; images keep their shape.
        const area = viewRect(transform, drag.original.a, drag.original.b);
        let right = Math.max(area.left + 6, area.left + area.width + dx), bottom = Math.max(area.top + 6, area.top + area.height + dy);
        if (drag.original.kind === "image") bottom = area.top + (right - area.left) / (area.width / Math.max(1, area.height));
        if (drag.original.kind === "line" || drag.original.kind === "arrow") { right = transform.toView(drag.original.b).x + dx; bottom = transform.toView(drag.original.b).y + dy; current = { ...drag.original, b: transform.toUser(right, bottom) }; }
        else current = { ...drag.original, a: transform.toUser(area.left, area.top), b: transform.toUser(right, bottom) };
      }
      setDrag({ ...drag, current });
      return;
    }
    if (!draft) return;
    if (draft.kind === "ink") {
      const last = draft.points[draft.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) > 1.5) setDraft({ ...draft, end: point, points: [...draft.points, point] });
    } else setDraft({ ...draft, end: point });
  };

  const onPointerUp = () => {
    if (!transform) return;
    if (drag) {
      if (drag.current !== drag.original) commit(list.map((note) => note.id === drag.id ? drag.current : note));
      setDrag(null);
      return;
    }
    if (!draft) return;
    const { start, end } = draft;
    const far = Math.abs(end.x - start.x) > 3 || Math.abs(end.y - start.y) > 3;
    const toUser = (p: { x: number; y: number }) => transform.toUser(p.x, p.y);
    const base = { id: nextId++, ...style };
    let note: Annotation | null = null;
    if (draft.kind === "ink" && draft.points.length > 1) note = { ...base, kind: "ink", points: draft.points.map(toUser), width };
    else if (draft.kind === "line" && far) note = { ...base, kind: tool as "line" | "arrow", a: toUser(start), b: toUser(end), width };
    else if (draft.kind === "box" && far) note = { ...base, kind: tool as Box, a: toUser({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) }), b: toUser({ x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) }), width: tool === "underline" || tool === "strike" ? Math.max(1, width) : width, rotation: transform.rotation };
    else if (draft.kind === "place" && pending) {
      // A click places the image at a third of the page width; a drag sets its width.
      const placedWidth = far ? Math.abs(end.x - start.x) : transform.width / 3;
      const left = far ? Math.min(start.x, end.x) : start.x - placedWidth / 2;
      const top = far ? Math.min(start.y, end.y) : start.y - placedWidth / pending.aspect / 2;
      note = { id: base.id, kind: "image", color: "#000000", opacity: 1, png: pending.png, rotation: transform.rotation, a: toUser({ x: left, y: top }), b: toUser({ x: left + placedWidth, y: top + placedWidth / pending.aspect }) };
    }
    setDraft(null);
    if (note) {
      commit([...list, note]);
      if (note.kind === "image") { setTool("select"); setSelected(note.id); setMessage("Placed. Drag to move it, or use the corner to resize."); }
    }
  };

  const renderNote = (note: Annotation, live = false) => {
    if (!transform) return null;
    const s = transform.scale;
    const common = { "data-note": note.id, opacity: note.opacity, className: cx(tool === "select" && "cursor-move", live && "pointer-events-none") };
    const isSelected = selected === note.id && !live;
    const outline = (left: number, top: number, w: number, h: number, resizable: boolean) => isSelected && <g className="pointer-events-none">
      <rect x={left - 3} y={top - 3} width={w + 6} height={h + 6} fill="none" stroke="#2563eb" strokeDasharray="4 3" strokeWidth={1.5} />
      {resizable && <rect data-handle="true" data-note={note.id} x={left + w - 2} y={top + h - 2} width={12} height={12} rx={2} fill="#2563eb" className="pointer-events-auto cursor-nwse-resize" />}
    </g>;
    switch (note.kind) {
      case "text": {
        const start = transform.toView(note.at), box = textBox(note);
        return <g key={note.id}>
          <text {...common} x={start.x} y={start.y} transform={transform.rotation !== note.rotation ? "rotate(" + normalizeRotation(transform.rotation - note.rotation) + " " + start.x + " " + start.y + ")" : undefined} fill={note.color} fontSize={note.size * s} fontFamily="Helvetica, Arial, sans-serif" dominantBaseline="text-before-edge" style={{ whiteSpace: "pre" }}
            onDoubleClick={() => setEditing({ id: note.id, at: note.at, text: note.text, size: note.size, color: note.color, rotation: note.rotation })}>
            {note.text.split(/\r?\n/).map((line, index) => <tspan key={index} x={start.x} dy={index ? note.size * s * lineHeight : 0}>{line || " "}</tspan>)}
          </text>
          <rect data-note={note.id} x={start.x} y={start.y} width={box.width * s} height={box.height * s} fill="transparent" className={common.className}
            onDoubleClick={() => setEditing({ id: note.id, at: note.at, text: note.text, size: note.size, color: note.color, rotation: note.rotation })} />
          {outline(start.x, start.y, box.width * s, box.height * s, false)}
        </g>;
      }
      case "image": {
        const area = viewRect(transform, note.a, note.b);
        const url = imageUrl(note.png);
        return <g key={note.id}><image {...common} href={url} x={area.left} y={area.top} width={area.width} height={area.height} preserveAspectRatio="none" />{outline(area.left, area.top, area.width, area.height, true)}</g>;
      }
      case "ink": {
        const points = note.points.map((point) => transform.toView(point)).map((point) => point.x + "," + point.y).join(" ");
        const xs = note.points.map((point) => transform.toView(point));
        const left = Math.min(...xs.map((p) => p.x)), top = Math.min(...xs.map((p) => p.y));
        return <g key={note.id}><polyline {...common} points={points} fill="none" stroke={note.color} strokeWidth={Math.max(1, note.width * s)} strokeLinecap="round" strokeLinejoin="round" />
          {!live && <polyline data-note={note.id} points={points} fill="none" stroke="transparent" strokeWidth={Math.max(12, note.width * s + 8)} className={common.className} />}
          {outline(left, top, Math.max(...xs.map((p) => p.x)) - left, Math.max(...xs.map((p) => p.y)) - top, false)}</g>;
      }
      case "line": case "arrow": {
        const a = transform.toView(note.a), b = transform.toView(note.b);
        const angle = Math.atan2(b.y - a.y, b.x - a.x), length = Math.max(8, note.width * 4) * s;
        const head = note.kind === "arrow" ? [-1, 1].map((side) => <line key={side} x1={b.x} y1={b.y} x2={b.x - length * Math.cos(angle + side * 0.45)} y2={b.y - length * Math.sin(angle + side * 0.45)} />) : null;
        return <g key={note.id} {...common} stroke={note.color} strokeWidth={Math.max(1, note.width * s)} strokeLinecap="round">
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />{head}
          {!live && <line data-note={note.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={Math.max(12, note.width * s + 8)} />}
          {isSelected && <circle data-handle="true" data-note={note.id} cx={b.x} cy={b.y} r={7} fill="#2563eb" stroke="none" className="cursor-crosshair" />}
        </g>;
      }
      default: {
        const area = viewRect(transform, note.a, note.b);
        const shape = note.kind === "highlight" ? <rect {...common} x={area.left} y={area.top} width={area.width} height={area.height} fill={note.color} style={{ mixBlendMode: "multiply" }} />
          : note.kind === "whiteout" ? <rect {...common} x={area.left} y={area.top} width={area.width} height={area.height} fill="#fff" stroke={isSelected ? undefined : "#cbd5e1"} strokeDasharray="3 3" strokeWidth={0.75} />
          : note.kind === "rect" ? <rect {...common} x={area.left} y={area.top} width={area.width} height={area.height} fill="transparent" stroke={note.color} strokeWidth={Math.max(1, note.width * s)} />
          : note.kind === "ellipse" ? <ellipse {...common} cx={area.left + area.width / 2} cy={area.top + area.height / 2} rx={area.width / 2} ry={area.height / 2} fill="transparent" stroke={note.color} strokeWidth={Math.max(1, note.width * s)} />
          : <g {...common}><rect x={area.left} y={area.top} width={area.width} height={area.height} fill="transparent" />
            <line x1={area.left} x2={area.left + area.width} y1={note.kind === "underline" ? area.top + area.height - (note.width * s) / 2 : area.top + area.height / 2} y2={note.kind === "underline" ? area.top + area.height - (note.width * s) / 2 : area.top + area.height / 2} stroke={note.color} strokeWidth={Math.max(1, note.width * s)} /></g>;
        return <g key={note.id}>{shape}{outline(area.left, area.top, area.width, area.height, true)}</g>;
      }
    }
  };

  const preview = (() => {
    if (!draft || !transform) return null;
    const toUser = (p: { x: number; y: number }) => transform.toUser(p.x, p.y);
    const base = { id: -1, ...style };
    if (draft.kind === "ink") return renderNote({ ...base, kind: "ink", points: draft.points.map(toUser), width }, true);
    if (draft.kind === "line") return renderNote({ ...base, kind: tool as "line" | "arrow", a: toUser(draft.start), b: toUser(draft.end), width }, true);
    if (draft.kind === "box") return renderNote({ ...base, kind: tool as Box, a: toUser({ x: Math.min(draft.start.x, draft.end.x), y: Math.min(draft.start.y, draft.end.y) }), b: toUser({ x: Math.max(draft.start.x, draft.end.x), y: Math.max(draft.start.y, draft.end.y) }), width, rotation: transform.rotation }, true);
    return <rect x={Math.min(draft.start.x, draft.end.x)} y={Math.min(draft.start.y, draft.end.y)} width={Math.abs(draft.end.x - draft.start.x)} height={Math.abs(draft.end.y - draft.start.y)} fill="rgb(37 99 235 / 0.08)" stroke="#2563eb" strokeDasharray="4 3" />;
  })();
  const shownNotes = list.map((note) => drag?.id === note.id ? drag.current : note);
  const showsWidth = selectedNote ? !["text", "image", "highlight", "whiteout"].includes(selectedNote.kind) : !["select", "text", "highlight", "whiteout", "signature", "image"].includes(tool);
  const showsColor = selectedNote ? !["image", "whiteout", "highlight"].includes(selectedNote.kind) : !["select", "whiteout", "highlight", "signature", "image"].includes(tool);
  const toolLabel = tools.find(([id]) => id === tool)?.[1] ?? "";
  const hint = tool === "select" ? "Click an annotation to select it. Drag to move; use the blue corner to resize. Double-click text to edit."
    : tool === "text" ? "Click where the text should start, then type."
    : tool === "signature" || tool === "image" ? (pending ? "Click to place it, or drag to set its size." : tool === "signature" ? "Create your signature first." : "Choose an image first.")
    : tool === "ink" ? "Draw freely on the page." : "Drag on the page.";

  return <div className="grid gap-0">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-2 py-1.5">
      <div className="flex items-center gap-1">
        <button type="button" className={button("ghost")} onClick={onClose}><LayoutGrid aria-hidden="true" />{closeLabel}</button>
        <button type="button" className="grid size-10 place-items-center rounded-lg hover:enabled:bg-surface-2 disabled:opacity-40 [&_svg]:size-5" aria-label="Previous page" disabled={index === 0} onClick={() => { finishText(); setSelected(null); onIndex(index - 1); }}><ChevronLeft /></button>
        <span className="min-w-20 text-center text-sm tabular-nums">Page {index + 1} of {pages.length}</span>
        <button type="button" className="grid size-10 place-items-center rounded-lg hover:enabled:bg-surface-2 disabled:opacity-40 [&_svg]:size-5" aria-label="Next page" disabled={index + 1 >= pages.length} onClick={() => { finishText(); setSelected(null); onIndex(index + 1); }}><ChevronRight /></button>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" className={button("ghost", "max-sm:hidden")} aria-pressed={fitWidth} onClick={() => setFitWidth(!fitWidth)}>{fitWidth ? <Shrink aria-hidden="true" /> : <Expand aria-hidden="true" />}{fitWidth ? "Fit page" : "Fit width"}</button>
        <button type="button" className={button("ghost")} disabled={!history.length} onClick={undo}><Undo2 aria-hidden="true" />Undo</button>
      </div>
    </div>
    <div className="grid lg:grid-cols-[3.5rem_minmax(0,1fr)_16rem]">
      <div ref={rail} role="toolbar" aria-label="Annotation tools" className="relative flex gap-1 overflow-x-auto border-b border-line p-1.5 [scrollbar-width:none] lg:sticky lg:top-0 lg:flex-col lg:self-start lg:border-r lg:border-b-0">
        {tools.map(([id, label, icon]) => <button key={id} type="button" aria-label={label} title={label} aria-pressed={tool === id}
          className={cx("grid size-11 shrink-0 place-items-center rounded-lg [&_svg]:size-5", tool === id ? "bg-brand text-brand-ink" : "text-ink hover:bg-surface-2")}
          onClick={() => {
            finishText(); setSelected(null); setTool(id);
            if (id === "signature") { setPending(null); setSigning(true); }
            if (id === "image") { setPending(null); picker.current?.click(); }
          }}>{icon}</button>)}
      </div>
      <div ref={frame} className="grid min-h-80 place-items-center overflow-auto bg-stage p-3">
        <div className="relative bg-white shadow-md">
          <canvas ref={canvas} role="img" aria-label={"Page " + (index + 1)} className="block" />
          {transform && <svg ref={overlay} width={transform.width} height={transform.height} className={cx("absolute inset-0 select-none", tool !== "select" && "touch-none", tool === "text" ? "cursor-text" : tool === "select" ? "cursor-default" : "cursor-crosshair")}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { setDraft(null); setDrag(null); }}>
            {shownNotes.map((note) => renderNote(note))}
            {preview}
          </svg>}
          {editing && transform && (() => {
            const start = transform.toView(editing.at);
            return <textarea autoFocus aria-label="Annotation text" value={editing.text} spellCheck
              onChange={(event) => setEditing({ ...editing, text: event.target.value })} onBlur={finishText}
              onKeyDown={(event) => { if (event.key === "Escape") setEditing(null); if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) finishText(); }}
              className="absolute min-w-40 resize border-0 bg-white/90 p-0 leading-[1.25] outline-2 outline-brand"
              style={{ left: start.x, top: start.y, fontSize: editing.size * transform.scale, color: editing.color, fontFamily: "Helvetica, Arial, sans-serif", minHeight: editing.size * transform.scale * lineHeight + 4,
                width: Math.max(160, (Math.max(...editing.text.split("\n").map((line) => measureText(line, editing.size))) + 20) * transform.scale) }} />;
          })()}
        </div>
      </div>
      <div className="grid content-start gap-3 self-start border-t border-line p-4 lg:sticky lg:top-0 lg:border-t-0 lg:border-l">
        <p className="text-sm"><strong>{selectedNote ? "Selected " + selectedNote.kind.replace("ink", "drawing").replace("whiteout", "white-out") : toolLabel}</strong><span className="block text-muted">{hint}</span></p>
        {(tool === "signature" || tool === "image") && <div className="flex flex-wrap gap-2">
          <button type="button" className={button("secondary")} onClick={() => tool === "signature" ? setSigning(true) : picker.current?.click()}>{tool === "signature" ? <PenLine aria-hidden="true" /> : <ImagePlus aria-hidden="true" />}{pending ? "Change" : tool === "signature" ? "Create signature" : "Choose image"}</button>
        </div>}
        {showsColor && <ColorField label="Color" value={selectedNote?.color ?? color} onChange={(value) => update({ color: value })} />}
        {(tool === "text" || selectedNote?.kind === "text") && <RangeField label="Text size" value={selectedNote?.kind === "text" ? selectedNote.size : size} min={6} max={72} unit=" pt" onChange={(value) => update({ size: value })} />}
        {showsWidth && <RangeField label="Line width" value={selectedNote && "width" in selectedNote ? selectedNote.width : width} min={1} max={12} unit=" pt" onChange={(value) => update({ width: value })} />}
        {selectedNote?.kind !== "whiteout" && tool !== "highlight" && <RangeField label="Opacity" value={selectedNote ? Math.round(selectedNote.opacity * 100) : opacity} min={10} max={100} unit="%" onChange={(value) => update({ opacity: value })} />}
        {selectedNote && <button type="button" className={button("danger")} onClick={() => remove(selectedNote.id)}><Trash2 aria-hidden="true" />Delete</button>}
        <p className="text-sm text-muted">{list.length ? list.length + (list.length === 1 ? " annotation" : " annotations") + " on this page." : "No annotations on this page yet."}</p>
        <p role="status" className="sr-only">{message}</p>
        <p className={subtle}>Annotations are drawn into the page when you download. White-out covers content visually; use Redact PDF to remove text for good.</p>
      </div>
    </div>
    <input ref={picker} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      void imageFileToPng(file).then((image) => { setPending(image); setTool("image"); setMessage("Image ready. Click the page to place it."); }).catch((cause) => setMessage(cause instanceof Error ? cause.message : "The image could not be opened."));
    }} />
    {signing && <SignatureDialog onClose={() => setSigning(false)} onDone={(image) => { setPending(image); setTool("signature"); setSigning(false); setMessage("Signature ready. Click the page to place it."); }} />}
  </div>;
}

const urls = new WeakMap<Uint8Array, string>();
function imageUrl(png: Uint8Array) {
  let url = urls.get(png);
  if (!url) { url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: "image/png" })); urls.set(png, url); }
  return url;
}
