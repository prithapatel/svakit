"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Clipboard, Download } from "lucide-react";
import { backdropCss, backgrounds, highlight, languages, themes, tokenColor, tokenStyle, type Backdrop, type Theme, type Token } from "@/lib/design/code-image";
import { Alert, button, cx, Field, Panel, PanelHeader, RangeField, subtle } from "../ui";
import { editorClasses } from "./common";
import { downloadBlob } from "./workspace-panels";

const starter = `export async function compress(file: File, quality = 0.8) {
  const bitmap = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  // Everything happens on your device.
  return canvas.convertToBlob({ type: "image/webp", quality });
}`;
const mono = `ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;

/** A file name in the window title settles auto-detection (compress.ts is TypeScript, not JavaScript). */
const extensions: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", py: "python", css: "css",
  html: "xml", htm: "xml", xml: "xml", svg: "xml", json: "json", sh: "bash", bash: "bash", zsh: "bash", go: "go", rs: "rust", java: "java", cs: "csharp",
  c: "cpp", h: "cpp", cpp: "cpp", cc: "cpp", hpp: "cpp", sql: "sql", php: "php", rb: "ruby", yml: "yaml", yaml: "yaml", kt: "kotlin", swift: "swift",
};

type Options = { theme: Theme; backdrop: Backdrop; title: string; controls: boolean; numbers: boolean; fontSize: number; padding: number; wrap: number };

/** Breaks lines longer than `limit` characters, splitting tokens where needed. */
function wrapLines(lines: Token[][], limit: number) {
  if (!limit) return lines.map((tokens, i) => ({ tokens, number: i + 1 }));
  const out: { tokens: Token[]; number: number | null }[] = [];
  lines.forEach((line, i) => {
    let current: Token[] = [], used = 0, first = true;
    const flush = () => { out.push({ tokens: current, number: first ? i + 1 : null }); current = []; used = 0; first = false; };
    for (const token of line) {
      let text = token.text;
      while (used + text.length > limit) { const room = limit - used; current.push({ ...token, text: text.slice(0, room) }); text = text.slice(room); flush(); }
      if (text) { current.push({ ...token, text }); used += text.length; }
    }
    if (current.length || first) flush();
  });
  return out;
}

/** Paints the whole image. The preview and the download use this same function. */
function paint(canvas: HTMLCanvasElement, lines: Token[][], o: Options, scale: number) {
  const c = canvas.getContext("2d")!;
  const font = (style: string) => `${style === "italic" ? "italic " : style === "bold" ? "600 " : ""}${o.fontSize}px ${mono}`;
  c.font = font("normal");
  const charW = c.measureText("M").width, lineH = Math.round(o.fontSize * 1.6);
  const rows = wrapLines(lines.length ? lines : [[]], o.wrap);
  const width = (tokens: Token[]) => tokens.reduce((sum, t) => { c.font = font(tokenStyle(t.scope)); return sum + c.measureText(t.text).width; }, 0);
  const digits = String(lines.length).length, gutter = o.numbers ? (digits + 2) * charW : 0;
  const bar = o.controls || o.title ? 44 : 0, innerX = 22, innerY = bar ? 6 : 20;
  c.font = `500 ${Math.round(o.fontSize * 0.85)}px system-ui, sans-serif`;
  const titleW = o.title ? c.measureText(o.title).width + 140 : 0;
  const contentW = Math.max(...rows.map((r) => width(r.tokens)), 10 * charW);
  const winW = Math.ceil(Math.max(contentW + gutter + innerX * 2, titleW, 320)), winH = Math.ceil(bar + innerY * 2 + rows.length * lineH + 4);
  const pad = o.backdrop.stops.length ? o.padding : Math.min(o.padding, 24);
  const W = winW + pad * 2, H = winH + pad * 2;
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  // Backdrop: a 135° gradient whose line reaches the corners, as in CSS.
  if (o.backdrop.stops.length === 1) { c.fillStyle = o.backdrop.stops[0][0]; c.fillRect(0, 0, W, H); }
  else if (o.backdrop.stops.length) {
    const a = 135 * Math.PI / 180, len = Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a)), dx = Math.sin(a) * len / 2, dy = -Math.cos(a) * len / 2;
    const g = c.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
    for (const [color, at] of o.backdrop.stops) g.addColorStop(at / 100, color);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  // Window with a soft shadow.
  c.save();
  c.shadowColor = "rgba(0,0,0,0.35)"; c.shadowBlur = o.backdrop.stops.length ? 40 : 14; c.shadowOffsetY = o.backdrop.stops.length ? 18 : 4;
  c.beginPath(); c.roundRect(pad, pad, winW, winH, 12); c.fillStyle = o.theme.background; c.fill();
  c.restore();
  c.save(); c.beginPath(); c.roundRect(pad, pad, winW, winH, 12); c.clip();
  if (!o.theme.dark) { c.strokeStyle = "rgba(0,0,0,0.08)"; c.lineWidth = 2; c.stroke(); }
  if (bar) {
    if (o.controls) ["#ff5f57", "#febc2e", "#28c840"].forEach((color, i) => { c.beginPath(); c.arc(pad + 22 + i * 20, pad + 22, 6, 0, Math.PI * 2); c.fillStyle = color; c.fill(); });
    if (o.title) { c.fillStyle = o.theme.muted; c.font = `500 ${Math.round(o.fontSize * 0.85)}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(o.title, pad + winW / 2, pad + 22); c.textAlign = "start"; }
  }
  c.textBaseline = "alphabetic";
  rows.forEach((row, i) => {
    const y = pad + bar + innerY + i * lineH + lineH * 0.72;
    let x = pad + innerX;
    if (o.numbers && row.number !== null) { c.font = font("normal"); c.fillStyle = o.theme.muted; c.textAlign = "right"; c.fillText(String(row.number), x + gutter - charW * 1.5, y); c.textAlign = "start"; }
    x += gutter;
    for (const t of row.tokens) { c.font = font(tokenStyle(t.scope)); c.fillStyle = tokenColor(o.theme, t.scope); c.fillText(t.text, x, y); x += c.measureText(t.text).width; }
  });
  c.restore();
  return { width: W, height: H };
}

export function CodeImageTool() {
  const [code, setCode] = useState(starter);
  const [language, setLanguage] = useState("auto");
  const [detected, setDetected] = useState("");
  // Plain text until highlight.js has loaded, so the image never starts out empty.
  const [lines, setLines] = useState<Token[][]>(() => starter.split("\n").map((text) => text ? [{ text, scope: "" }] : []));
  const [o, setO] = useState<Options>({ theme: themes[0], backdrop: backgrounds[0], title: "compress.ts", controls: true, numbers: false, fontSize: 15, padding: 56, wrap: 100 });
  const [scale, setScale] = useState(2);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [status, setStatus] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const fromTitle = extensions[/\.(\w+)$/.exec(o.title.trim())?.[1].toLowerCase() ?? ""];
    void highlight(code, language === "auto" && fromTitle ? fromTitle : language).then((result) => { if (live) { setLines(result.lines); setDetected(result.language); } });
    return () => { live = false; };
  }, [code, language, o.title]);
  useEffect(() => {
    if (!preview.current) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    setSize(paint(preview.current, lines, o, dpr));
  }, [lines, o]);
  useEffect(() => { if (status?.tone !== "success") return; const t = setTimeout(() => setStatus(null), 2000); return () => clearTimeout(t); }, [status]);
  const render = () => new Promise<Blob>((resolve, reject) => {
    const canvas = document.createElement("canvas");
    paint(canvas, lines, o, scale);
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The image is too large. Lower the export scale.")), "image/png");
  });
  const fileName = (o.title.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-") || "code") + ".png";
  const copy = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": render() })]); setStatus({ tone: "success", text: "Image copied to the clipboard." }); }
    catch { setStatus({ tone: "danger", text: "This browser can’t copy images. Download the PNG instead." }); }
  };
  const set = (change: Partial<Options>) => setO({ ...o, ...change });
  const langName = languages.find(([id]) => id === detected)?.[1] ?? detected;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Image">
          <button type="button" className={button("ghost")} onClick={() => { void copy(); }}>{status?.tone === "success" ? <Check className="text-success" aria-hidden="true" /> : <Clipboard aria-hidden="true" />}Copy image</button>
          <button type="button" className={button("primary")} onClick={() => { void render().then((blob) => downloadBlob(blob, fileName), (cause: unknown) => setStatus({ tone: "danger", text: cause instanceof Error ? cause.message : "Couldn’t save the image." })); }}><Download aria-hidden="true" />Download PNG</button>
        </PanelHeader>
        <div className="checkerboard grid place-items-center overflow-auto p-3">
          <canvas ref={preview} role="img" aria-label={`Code image preview, ${lines.length} lines of ${langName || "code"}`} className="h-auto max-w-full" style={size.width ? { width: size.width } : undefined} />
        </div>
        <p className={subtle + " border-t border-line px-4 py-2"}>{langName}{language === "auto" && langName ? (extensions[/\.(\w+)$/.exec(o.title.trim())?.[1].toLowerCase() ?? ""] ? " (from the file name)" : " (detected)") : ""} · {lines.length} {lines.length === 1 ? "line" : "lines"} · saves at {Math.round(size.width * scale)} × {Math.round(size.height * scale)} px<span role="status" className="sr-only">{status?.tone === "success" ? status.text : ""}</span></p>
      </Panel>
      {status?.tone === "danger" && <Alert>{status.text}</Alert>}
      <Panel>
        <PanelHeader as="div" title={<label htmlFor="code-input">Code</label>} />
        <textarea id="code-input" className={cx(editorClasses({ height: "h-[clamp(12rem,32svh,24rem)]" }), "whitespace-pre")} spellCheck={false} value={code} onChange={(event) => setCode(event.target.value)} />
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Style" />
      <div className="grid gap-3 p-4">
        <Field label="Language"><select value={language} onChange={(event) => setLanguage(event.target.value)}>{languages.map(([id, name]) => <option key={id} value={id}>{id === "auto" && detected && language === "auto" ? `Auto-detect (${langName})` : name}</option>)}</select></Field>
        <Field label="Window title"><input type="text" value={o.title} maxLength={60} onChange={(event) => set({ title: event.target.value })} /></Field>
        <div className="flex flex-wrap gap-x-4">
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={o.controls} onChange={(event) => set({ controls: event.target.checked })} />Window buttons</label>
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={o.numbers} onChange={(event) => set({ numbers: event.target.checked })} />Line numbers</label>
        </div>
        <fieldset><legend className="mb-1.5 text-sm font-semibold">Theme</legend>
          <div className="grid grid-cols-2 gap-1.5">{themes.map((t) => <button key={t.name} type="button" aria-pressed={o.theme === t} onClick={() => set({ theme: t })}
            className={cx("flex min-h-11 items-center gap-2 rounded-lg border px-2.5 text-sm font-semibold", o.theme === t ? "border-brand ring-1 ring-brand" : "border-line")}>
            <span aria-hidden="true" className="flex h-5 w-8 items-center justify-center gap-0.5 rounded" style={{ background: t.background }}>{["keyword", "string", "title.function"].map((s) => <span key={s} className="size-1.5 rounded-full" style={{ background: tokenColor(t, s) }} />)}</span>{t.name}
          </button>)}</div>
        </fieldset>
        <fieldset><legend className="mb-1.5 text-sm font-semibold">Background</legend>
          <div className="flex flex-wrap gap-1.5">{backgrounds.map((b) => <button key={b.name} type="button" title={b.name} aria-label={b.name} aria-pressed={o.backdrop === b} onClick={() => set({ backdrop: b })}
            className={cx("size-10 rounded-lg border ring-offset-2 ring-offset-surface", o.backdrop === b ? "border-transparent ring-2 ring-brand" : "border-line", !b.stops.length && "checkerboard")} style={b.stops.length ? { background: backdropCss(b) } : undefined} />)}</div>
        </fieldset>
        <RangeField label="Font size" value={o.fontSize} min={10} max={28} unit="px" onChange={(fontSize) => set({ fontSize })} />
        <RangeField label="Padding" value={o.padding} min={0} max={128} unit="px" onChange={(padding) => set({ padding })} />
        <Field label="Wrap long lines"><select value={o.wrap} onChange={(event) => set({ wrap: Number(event.target.value) })}><option value={0}>Don’t wrap</option><option value={80}>At 80 characters</option><option value={100}>At 100 characters</option><option value={120}>At 120 characters</option></select></Field>
        <RangeField label="Export scale" value={scale} min={1} max={4} unit="×" onChange={setScale} />
      </div>
    </Panel>
  </div>;
}
