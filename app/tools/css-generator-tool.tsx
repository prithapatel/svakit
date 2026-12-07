"use client";

import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeftRight, Copy as Duplicate, Dices, Download, Link2, Link2Off, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import {
  blobRadius, boxShadowCss, brutalCss, buttonCss, cssText, escapeHtml, glassCss, gradientCss, gradientValue, neumorphismCss, noiseCss, radiusCss,
  rgbaOf, sampledStops, shadowValue, styleOf, tailwindClass, textShadowPresets, textShadowValue,
  type ButtonStyle, type CssGradient, type Decl, type EllipticalRadius, type Noise, type NeuShape, type Radius, type ShadowLayer, type TextShadowLayer,
} from "@/lib/design/css";
import { isLight, parseColor } from "@/lib/design/color";
import { button, ColorField, cx, dangerLinkButton, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { useTabs } from "./tabs";
import { CopyButton } from "./common";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "css-generator" }>["slug"];
type Output = { label: string; text: string };

/** Only well-formed hex colors reach a stylesheet; anything else falls back. */
const safe = (color: string, fallback: string) => /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
const inkOn = (color: string) => isLight(parseColor(color) ?? { r: 255, g: 255, b: 255, a: 1 }) ? "#111111" : "#ffffff";
const checker = { backgroundColor: "#ffffff", backgroundImage: "conic-gradient(#e5e7eb 25%, transparent 0 50%, #e5e7eb 0 75%, transparent 0)", backgroundSize: "20px 20px" };

export function CssGeneratorTool({ tool }: { tool: Tool & { slug: Slug } }) {
  const [version, setVersion] = useState(0);
  const reset = () => setVersion(version + 1);
  const props = { reset };
  switch (tool.slug) {
    case "gradient-generator": return <GradientGenerator key={version} {...props} />;
    case "css-shadow": return <ShadowGenerator key={version} {...props} />;
    case "border-radius": return <RadiusGenerator key={version} {...props} />;
    case "css-blob-generator": return <BlobGenerator key={version} {...props} />;
    case "css-button-generator": return <ButtonGenerator key={version} {...props} />;
    case "css-noise-generator": return <NoiseGenerator key={version} {...props} />;
    case "glassmorphism-generator": return <GlassGenerator key={version} {...props} />;
    case "neumorphism-generator": return <NeuGenerator key={version} {...props} />;
    case "neo-brutalism-generator": return <BrutalGenerator key={version} {...props} />;
    case "text-shadow-generator": return <TextShadowGenerator key={version} {...props} />;
  }
}

/** Preview on the left, generated code under it, controls on the right (stacked on phones). */
function Layout({ preview, stage, outputs, controls, reset, actions, css }: {
  preview: ReactNode; stage?: CSSProperties; outputs: Output[]; controls: ReactNode; reset: () => void; actions?: ReactNode; css?: string;
}) {
  const [tab, setTab] = useState(0);
  const shown = Math.min(tab, outputs.length - 1), current = outputs[shown];
  const tabs = useTabs(outputs.map((_, index) => index), shown, setTab, { focusablePanel: true });
  const lines = current.text.split("\n").length;
  // Phones: preview, controls, code. Desktop: preview over code, controls in a sticky column.
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start">
      <Panel className="lg:col-start-1 lg:row-start-1">
        <PanelHeader title="Preview">
          {actions}
          <button type="button" className={button("ghost")} onClick={reset}><RotateCcw aria-hidden="true" />Reset</button>
        </PanelHeader>
        {css && <style>{css}</style>}
        <div className="grid min-h-[clamp(16rem,42svh,26rem)] place-items-center overflow-hidden p-6 sm:p-10" style={stage ?? checker}>{preview}</div>
      </Panel>
      <Panel className="max-lg:order-last lg:col-start-1 lg:row-start-2">
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-line px-2 py-1.5 sm:px-3">
          {outputs.length > 1
            ? <div {...tabs.list} aria-label="Code format" className="flex gap-1">{outputs.map((o, i) => <button key={o.label} {...tabs.tab(i)}
              className={cx("min-h-10 rounded-lg px-3 text-sm font-semibold", i === shown ? "bg-surface-2 text-ink" : "text-muted hover:text-ink")}>{o.label}</button>)}</div>
            : <h2 className="px-2 text-[0.95rem] font-bold">{current.label}</h2>}
          <div className="flex items-center gap-2"><span className="text-xs text-muted tabular-nums">{lines} {lines === 1 ? "line" : "lines"}</span><CopyButton text={current.text} label={"Copy " + current.label} /></div>
        </div>
        {/* Scrollable output must be reachable by keyboard: the tab panel, or a labelled region when there is one format. */}
        <pre {...(outputs.length > 1 ? tabs.panel : { tabIndex: 0, role: "region", "aria-label": current.label })} className="max-h-72 overflow-auto bg-surface-2/50 p-4 font-mono text-[0.82rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{current.text}</pre>
      </Panel>
    <Panel className="lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <PanelHeader title="Controls" />
      <div className="grid gap-3 p-4">{controls}</div>
    </Panel>
  </div>;
}

function Presets<T>({ items, onPick, swatch }: { items: [string, T][]; onPick: (value: T) => void; swatch?: (value: T) => CSSProperties }) {
  return <fieldset className="grid gap-1.5"><legend className="mb-1.5 text-sm font-semibold">Presets</legend>
    <div className="flex flex-wrap gap-1.5">{items.map(([name, value]) => <button key={name} type="button" onClick={() => onPick(value)}
      className={button("secondary")}>{swatch && <span aria-hidden="true" className="size-4 rounded" style={swatch(value)} />}{name}</button>)}</div>
  </fieldset>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />{label}
  </label>;
}

// ---------------- Gradient ----------------
const gradientPresets: [string, CssGradient][] = ([
  ["Dusk", "linear", 135, [["#1e1b4b", 0], ["#7c3aed", 55], ["#f472b6", 100]]],
  ["Ocean", "linear", 160, [["#0f2027", 0], ["#2c5364", 50], ["#4ca1af", 100]]],
  ["Ember", "linear", 45, [["#f83600", 0], ["#f9d423", 100]]],
  ["Mint", "linear", 120, [["#d4fc79", 0], ["#96e6a1", 100]]],
  ["Glow", "radial", 0, [["#fde68a", 0], ["#f97316", 45], ["#7c2d12", 100]]],
  ["Spectrum", "conic", 0, [["#ef4444", 0], ["#eab308", 25], ["#22c55e", 50], ["#3b82f6", 75], ["#ef4444", 100]]],
  ["Slate", "linear", 180, [["#0f172a", 0], ["#334155", 100]]],
] as [string, CssGradient["type"], number, [string, number][]][]).map(([name, type, angle, stops]) => [name, { type, angle, x: 50, y: 50, shape: "circle", repeating: false, space: "srgb", stops: stops.map(([color, at]) => ({ color, at })) }]);

const randomHex = () => "#" + Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, "0")).join("");

function paintGradient(canvas: HTMLCanvasElement, g: CssGradient, width: number, height: number) {
  canvas.width = width; canvas.height = height;
  const c = canvas.getContext("2d")!;
  const stops = sampledStops(g, 24);
  const x = g.x / 100 * width, y = g.y / 100 * height;
  let fill: CanvasGradient;
  if (g.type === "linear") {
    // The CSS gradient line: through the center, long enough that the corners get the end colors.
    const a = g.angle * Math.PI / 180, len = Math.abs(width * Math.sin(a)) + Math.abs(height * Math.cos(a));
    const dx = Math.sin(a) * len / 2, dy = -Math.cos(a) * len / 2;
    fill = c.createLinearGradient(width / 2 - dx, height / 2 - dy, width / 2 + dx, height / 2 + dy);
  } else if (g.type === "conic") fill = c.createConicGradient((g.angle - 90) * Math.PI / 180, x, y);
  else {
    const fx = Math.max(x, width - x), fy = Math.max(y, height - y);
    if (g.shape === "circle") fill = c.createRadialGradient(x, y, 0, x, y, Math.hypot(fx, fy));
    else {
      // Ellipse, farthest-corner: the farthest-side ellipse scaled by √2. Drawn as a circle squashed vertically.
      const rx = fx * Math.SQRT2, ry = fy * Math.SQRT2;
      c.setTransform(1, 0, 0, ry / rx, 0, 0);
      fill = c.createRadialGradient(x, y * rx / ry, 0, x, y * rx / ry, rx);
    }
  }
  const first = stops[0].at, last = stops[stops.length - 1].at;
  for (const s of stops) if (s.at >= 0 && s.at <= 100) fill.addColorStop(s.at / 100, s.color);
  // Stops outside 0–100% (from unrolled repeats) are cut; pin the ends so the edges keep their color.
  if (first > 0) fill.addColorStop(0, stops[0].color);
  if (last < 100) fill.addColorStop(1, stops[stops.length - 1].color);
  c.fillStyle = fill;
  c.fillRect(0, 0, width, height * (g.type === "radial" && g.shape === "ellipse" ? 4 : 1));
  c.setTransform(1, 0, 0, 1, 0, 0);
}

function GradientGenerator({ reset }: { reset: () => void }) {
  const [g, setG] = useState<CssGradient>(gradientPresets[0][1]);
  const [size, setSize] = useState({ width: 1920, height: 1080 });
  const set = (change: Partial<CssGradient>) => setG({ ...g, ...change });
  const setStop = (index: number, change: Partial<CssGradient["stops"][number]>) => set({ stops: g.stops.map((s, i) => i === index ? { ...s, ...change } : s) });
  const clean = { ...g, stops: g.stops.map((s) => ({ ...s, color: safe(s.color, "#000000") })) };
  const decls = gradientCss(clean);
  const value = gradientValue(clean);
  const validSize = [size.width, size.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192);
  const save = () => {
    const canvas = document.createElement("canvas");
    paintGradient(canvas, clean, size.width, size.height);
    canvas.toBlob((blob) => blob && downloadBlob(blob, `gradient-${size.width}x${size.height}.png`), "image/png");
  };
  const randomize = () => {
    const count = 2 + Math.floor(Math.random() * 2);
    set({ angle: Math.round(Math.random() * 360), stops: Array.from({ length: count }, (_, i) => ({ color: randomHex(), at: Math.round(i * 100 / (count - 1)) })) });
  };
  return <Layout reset={reset} stage={{ background: "transparent" }}
    actions={<button type="button" className={button("ghost")} onClick={randomize}><Dices aria-hidden="true" />Random</button>}
    preview={<div role="img" aria-label="Gradient preview" className="h-[clamp(14rem,36svh,22rem)] w-full rounded-2xl shadow-sm" style={styleOf(decls.slice(-1))} />}
    outputs={[{ label: "CSS", text: cssText(decls) }, { label: "Tailwind", text: tailwindClass("bg", value) }]}
    controls={<>
      <Presets items={gradientPresets} onPick={setG} swatch={(p) => ({ background: gradientValue(p) })} />
      <Segmented label="Type" value={g.type} options={[["linear", "Linear"], ["radial", "Radial"], ["conic", "Conic"]]} onChange={(type) => set({ type })} />
      {g.type !== "radial" && <RangeField label={g.type === "conic" ? "Start angle" : "Angle"} value={g.angle} min={0} max={360} unit="°" onChange={(angle) => set({ angle })} />}
      {g.type === "radial" && <Segmented label="Shape" value={g.shape} options={[["circle", "Circle"], ["ellipse", "Ellipse"]]} onChange={(shape) => set({ shape })} />}
      {g.type !== "linear" && <div className="grid grid-cols-2 gap-2">
        <RangeField label="Center X" value={g.x} min={0} max={100} unit="%" onChange={(x) => set({ x })} />
        <RangeField label="Center Y" value={g.y} min={0} max={100} unit="%" onChange={(y) => set({ y })} />
      </div>}
      <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-semibold">Color stops</legend>
        {g.stops.map((stop, index) => <div key={index} className="grid grid-cols-[auto_minmax(0,1fr)_3.5rem_auto] items-center gap-2">
          <input type="color" aria-label={`Stop ${index + 1} color`} value={safe(stop.color, "#000000")} onChange={(event) => setStop(index, { color: event.target.value })} className="size-10 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" />
          <input type="range" className="range" aria-label={`Stop ${index + 1} position`} min={0} max={100} value={stop.at} style={{ "--fill": stop.at + "%" } as CSSProperties} onChange={(event) => setStop(index, { at: Number(event.target.value) })} />
          <span className="text-right text-xs tabular-nums text-muted">{stop.at}%</span>
          <button type="button" aria-label={`Remove stop ${index + 1}`} disabled={g.stops.length <= 2} onClick={() => set({ stops: g.stops.filter((_, i) => i !== index) })} className="grid size-10 place-items-center rounded-lg text-muted hover:enabled:text-danger disabled:opacity-30"><Trash2 className="size-4" /></button>
        </div>)}
        <div className="flex flex-wrap gap-x-3">
          {g.stops.length < 8 && <button type="button" className={linkButton} onClick={() => { const sorted = [...g.stops].sort((a, b) => a.at - b.at); const gap = sorted.slice(1).reduce((best, s, i) => s.at - sorted[i].at > best.size ? { at: (s.at + sorted[i].at) / 2, size: s.at - sorted[i].at } : best, { at: 50, size: -1 }); set({ stops: [...g.stops, { color: randomHex(), at: Math.round(gap.at) }] }); }}><Plus aria-hidden="true" />Add stop</button>}
          <button type="button" className={linkButton} onClick={() => set({ stops: g.stops.map((s) => ({ ...s, at: 100 - s.at })) })}><ArrowLeftRight aria-hidden="true" />Reverse</button>
        </div>
      </fieldset>
      <Field label="Blend colors in" hint={g.space === "srgb" ? "sRGB is the classic look; OKLCH avoids the gray middle between opposite colors." : "Older browsers use the sRGB line above it as a fallback."}>
        <select value={g.space} onChange={(event) => set({ space: event.target.value as CssGradient["space"] })}><option value="srgb">sRGB (classic)</option><option value="oklab">OKLab (even, smooth)</option><option value="oklch">OKLCH (vivid)</option></select>
      </Field>
      <Toggle label="Repeating" checked={g.repeating} onChange={(repeating) => set({ repeating })} />
      <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="sr-only">Image export</legend>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Width"><input type="number" min={1} max={8192} value={size.width || ""} onChange={(event) => setSize({ ...size, width: Math.round(event.target.valueAsNumber) || 0 })} /></Field>
          <Field label="Height"><input type="number" min={1} max={8192} value={size.height || ""} onChange={(event) => setSize({ ...size, height: Math.round(event.target.valueAsNumber) || 0 })} /></Field>
        </div>
        {!validSize && <p className="text-sm text-danger">Use 1 to 8,192 pixels.</p>}
        <button type="button" className={button("primary")} disabled={!validSize} onClick={save}><Download aria-hidden="true" />Download PNG</button>
      </fieldset>
    </>} />;
}

// ---------------- Box shadow ----------------
const layer = (x: number, y: number, blur: number, spread: number, alpha: number, inset = false, color = "#000000"): ShadowLayer => ({ x, y, blur, spread, color, alpha, inset });
const shadowPresets: [string, ShadowLayer[]][] = [
  ["Subtle", [layer(0, 1, 3, 0, 0.12), layer(0, 1, 2, -1, 0.1)]],
  ["Medium", [layer(0, 4, 6, -1, 0.12), layer(0, 2, 4, -2, 0.1)]],
  ["Large", [layer(0, 20, 25, -5, 0.15), layer(0, 8, 10, -6, 0.1)]],
  ["Smooth", [1, 2, 4, 8, 16].map((d) => layer(0, d, d * 2, 0, 0.06))],
  ["Floating", [layer(0, 30, 60, -12, 0.25), layer(0, 18, 36, -18, 0.3)]],
  ["Sharp", [layer(6, 6, 0, 0, 1, false, "#111111")]],
  ["Inner", [layer(0, 2, 6, 0, 0.18, true)]],
  ["Ring", [layer(0, 0, 0, 3, 0.9, false, "#6366f1"), layer(0, 4, 12, 0, 0.12)]],
];

function LayerTabs({ count, active, onSelect, onAdd, max = 8 }: { count: number; active: number; onSelect: (index: number) => void; onAdd: () => void; max?: number }) {
  return <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Layers">
    {Array.from({ length: count }, (_, i) => <button key={i} type="button" aria-pressed={i === active} onClick={() => onSelect(i)}
      className={cx("min-h-9 rounded-lg px-2.5 text-xs font-semibold", i === active ? "bg-brand text-brand-ink" : "bg-surface-2 text-muted hover:text-ink")}>Layer {i + 1}</button>)}
    {count < max && <button type="button" className={linkButton} onClick={onAdd}><Plus aria-hidden="true" />Add</button>}
  </div>;
}

function ShadowGenerator({ reset }: { reset: () => void }) {
  const [layers, setLayers] = useState<ShadowLayer[]>(shadowPresets[2][1]);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState({ color: "#ffffff", surface: "#f1f3f6", radius: 16 });
  const index = Math.min(active, layers.length - 1), current = layers[index];
  const update = (change: Partial<ShadowLayer>) => setLayers(layers.map((l, i) => i === index ? { ...l, ...change } : l));
  const clean = layers.map((l) => ({ ...l, color: safe(l.color, "#000000") }));
  const decls: Decl[] = [...boxShadowCss(clean), ...(box.radius ? [["border-radius", `${box.radius}px`] as Decl] : [])];
  return <Layout reset={reset} stage={{ background: safe(box.surface, "#f1f3f6") }}
    preview={<div role="img" aria-label="Shadow preview" className="size-[clamp(9rem,26vw,13rem)]" style={{ ...styleOf(decls), background: safe(box.color, "#ffffff") }} />}
    outputs={[{ label: "CSS", text: cssText(decls) }, { label: "Tailwind", text: [tailwindClass("shadow", shadowValue(clean)), box.radius ? `rounded-[${box.radius}px]` : ""].filter(Boolean).join(" ") }]}
    controls={<>
      <Presets items={shadowPresets} onPick={(p) => { setLayers(p); setActive(0); }} />
      <LayerTabs count={layers.length} active={index} onSelect={setActive} onAdd={() => { setLayers([...layers, layer(0, 4, 12, 0, 0.15)]); setActive(layers.length); }} />
      {current && <div className="grid gap-2">
        <div className="grid grid-cols-2 gap-2">
          <RangeField label="Offset X" value={current.x} min={-100} max={100} unit="px" onChange={(x) => update({ x })} />
          <RangeField label="Offset Y" value={current.y} min={-100} max={100} unit="px" onChange={(y) => update({ y })} />
          <RangeField label="Blur" value={current.blur} min={0} max={150} unit="px" onChange={(blur) => update({ blur })} />
          <RangeField label="Spread" value={current.spread} min={-60} max={60} unit="px" onChange={(spread) => update({ spread })} />
        </div>
        <RangeField label="Opacity" value={Math.round(current.alpha * 100)} min={0} max={100} unit="%" onChange={(alpha) => update({ alpha: alpha / 100 })} />
        <ColorField label="Shadow color" value={current.color} onChange={(color) => update({ color })} />
        <Toggle label="Inset (inner shadow)" checked={current.inset} onChange={(inset) => update({ inset })} />
        <div className="flex flex-wrap gap-x-3">
          <button type="button" className={linkButton} disabled={layers.length >= 8} onClick={() => { setLayers([...layers.slice(0, index + 1), { ...current }, ...layers.slice(index + 1)]); setActive(index + 1); }}><Duplicate aria-hidden="true" />Duplicate layer</button>
          <button type="button" className={dangerLinkButton} disabled={layers.length <= 1} onClick={() => { setLayers(layers.filter((_, i) => i !== index)); setActive(Math.max(0, index - 1)); }}><Trash2 aria-hidden="true" />Delete layer</button>
        </div>
      </div>}
      <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="sr-only">Box</legend>
        <RangeField label="Corner radius" value={box.radius} min={0} max={100} unit="px" onChange={(radius) => setBox({ ...box, radius })} />
        <div className="flex flex-wrap gap-3"><ColorField label="Box" value={box.color} onChange={(color) => setBox({ ...box, color })} /><ColorField label="Surface" value={box.surface} onChange={(surface) => setBox({ ...box, surface })} /></div>
      </fieldset>
    </>} />;
}

// ---------------- Border radius ----------------
const radiusPresets: [string, { r: Radius; e?: EllipticalRadius }][] = [
  ["Rounded", { r: { tl: 16, tr: 16, br: 16, bl: 16, unit: "px" } }],
  ["Pill", { r: { tl: 999, tr: 999, br: 999, bl: 999, unit: "px" } }],
  ["Circle", { r: { tl: 50, tr: 50, br: 50, bl: 50, unit: "%" } }],
  ["Leaf", { r: { tl: 0, tr: 60, br: 0, bl: 60, unit: "px" } }],
  ["Tab", { r: { tl: 16, tr: 16, br: 0, bl: 0, unit: "px" } }],
  ["Bubble", { r: { tl: 24, tr: 24, br: 24, bl: 4, unit: "px" } }],
  ["Drop", { r: { tl: 50, tr: 50, br: 50, bl: 0, unit: "%" } }],
  ["Egg", { r: { tl: 50, tr: 50, br: 50, bl: 50, unit: "%" }, e: { h: [50, 50, 50, 50], v: [60, 60, 40, 40] } }],
];
const corners = [["tl", "Top left"], ["tr", "Top right"], ["br", "Bottom right"], ["bl", "Bottom left"]] as const;

function RadiusGenerator({ reset }: { reset: () => void }) {
  const [r, setR] = useState<Radius>({ tl: 40, tr: 8, br: 40, bl: 8, unit: "px" });
  const [linked, setLinked] = useState(false);
  const [elliptical, setElliptical] = useState<EllipticalRadius | null>(null);
  const [size, setSize] = useState({ w: 260, h: 180 });
  const [fill, setFill] = useState("#6366f1");
  const max = r.unit === "%" ? 50 : Math.round(Math.min(size.w, size.h) / 2) + 40;
  const setCorner = (key: (typeof corners)[number][0], value: number) => setR(linked ? { ...r, tl: value, tr: value, br: value, bl: value } : { ...r, [key]: value });
  const decls = radiusCss(r, elliptical ?? undefined);
  return <Layout reset={reset} stage={{ background: "repeating-linear-gradient(45deg, var(--color-surface-2) 0 10px, transparent 10px 20px)" }}
    preview={<div role="img" aria-label="Border radius preview" className="max-w-full" style={{ ...styleOf(decls), width: size.w, height: size.h, background: safe(fill, "#6366f1") }} />}
    outputs={[{ label: "CSS", text: cssText(decls) }, { label: "Tailwind", text: tailwindClass("rounded", decls[0][1]) }]}
    controls={<>
      <Presets items={radiusPresets} onPick={(p) => { setR(p.r); setElliptical(p.e ?? null); setLinked(false); }} />
      <Segmented label="Mode" value={elliptical ? "organic" : "corners"} options={[["corners", "Corners"], ["organic", "Organic (8 values)"]]} onChange={(mode) => setElliptical(mode === "organic" ? { h: [50, 50, 50, 50], v: [50, 50, 50, 50] } : null)} />
      {!elliptical && <>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1"><Segmented label="Unit" value={r.unit} options={[["px", "px"], ["%", "%"]]} onChange={(unit) => setR(unit === "%" ? { tl: 12, tr: 12, br: 12, bl: 12, unit } : { tl: 24, tr: 24, br: 24, bl: 24, unit })} /></div>
          <button type="button" aria-pressed={linked} className={button(linked ? "primary" : "secondary", undefined, "tall")} onClick={() => { setLinked(!linked); if (!linked) setR({ ...r, tr: r.tl, br: r.tl, bl: r.tl }); }}>{linked ? <Link2 aria-hidden="true" /> : <Link2Off aria-hidden="true" />}{linked ? "Linked" : "Link corners"}</button>
        </div>
        <div className="grid grid-cols-2 gap-2">{corners.map(([key, label]) => <RangeField key={key} label={label} value={Math.min(r[key], max)} min={0} max={max} unit={r.unit} onChange={(value) => setCorner(key, value)} />)}</div>
      </>}
      {elliptical && <>
        <p className={subtle}>Each corner has a horizontal and a vertical radius, as a percentage of the box.</p>
        <div className="grid grid-cols-2 gap-2">{corners.map(([, label], i) => <div key={label} className="contents">
          <RangeField label={label + " ↔"} value={elliptical.h[i]} min={0} max={100} unit="%" onChange={(value) => setElliptical({ ...elliptical, h: elliptical.h.map((v, k) => k === i ? value : v) as EllipticalRadius["h"] })} />
          <RangeField label={label + " ↕"} value={elliptical.v[i]} min={0} max={100} unit="%" onChange={(value) => setElliptical({ ...elliptical, v: elliptical.v.map((v, k) => k === i ? value : v) as EllipticalRadius["v"] })} />
        </div>)}</div>
      </>}
      <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="sr-only">Preview box</legend>
        <div className="grid grid-cols-2 gap-2">
          <RangeField label="Width" value={size.w} min={60} max={480} unit="px" onChange={(w) => setSize({ ...size, w })} />
          <RangeField label="Height" value={size.h} min={60} max={400} unit="px" onChange={(h) => setSize({ ...size, h })} />
        </div>
        <ColorField label="Fill" value={fill} onChange={setFill} />
      </fieldset>
    </>} />;
}

// ---------------- Blob ----------------
function BlobGenerator({ reset }: { reset: () => void }) {
  const [seed, setSeed] = useState(42);
  const [randomness, setRandomness] = useState(60);
  const [fill, setFill] = useState({ a: "#b8f34a", b: "#22d3ee", gradient: false });
  const [outline, setOutline] = useState(true);
  const [animate, setAnimate] = useState(false);
  const [speed, setSpeed] = useState(8);
  const shape = blobRadius(seed, randomness), next = blobRadius(seed + 1, randomness), third = blobRadius(seed + 2, randomness);
  const radius = (e: EllipticalRadius) => radiusCss({ tl: 0, tr: 0, br: 0, bl: 0, unit: "%" }, e)[0][1];
  const a = safe(fill.a, "#b8f34a"), b = safe(fill.b, "#22d3ee");
  const decls: Decl[] = [
    ["width", "300px"], ["aspect-ratio", "1"], ["border-radius", radius(shape)],
    ["background", fill.gradient ? `linear-gradient(135deg, ${a}, ${b})` : a],
    ...(outline ? [["border", "2px solid #111111"] as Decl] : []),
    ...(animate ? [["animation", `blob-morph ${speed}s ease-in-out infinite`] as Decl] : []),
  ];
  const keyframes = animate ? `\n\n@keyframes blob-morph {\n  0%, 100% { border-radius: ${radius(shape)}; }\n  33% { border-radius: ${radius(next)}; }\n  66% { border-radius: ${radius(third)}; }\n}` : "";
  const css = cssText(decls, ".blob") + keyframes;
  const id = useId().replace(/:/g, "");
  return <Layout reset={reset} css={animate ? `.blob-${id}{animation:blob-${id} ${speed}s ease-in-out infinite}@keyframes blob-${id}{0%,100%{border-radius:${radius(shape)}}33%{border-radius:${radius(next)}}66%{border-radius:${radius(third)}}}` : undefined}
    actions={<button type="button" className={button("ghost")} onClick={() => setSeed(Math.floor(Math.random() * 1000))}><Dices aria-hidden="true" />Random</button>}
    preview={<div role="img" aria-label="Blob preview" className={cx("aspect-square w-[min(300px,70vw)]", animate && `blob-${id}`)} style={{ borderRadius: radius(shape), background: decls[3][1], border: outline ? "2px solid #111111" : undefined }} />}
    outputs={[{ label: "CSS", text: css }, { label: "HTML", text: `<div class="blob"></div>` }]}
    controls={<>
      <RangeField label="Shape" value={seed} min={0} max={999} unit="" onChange={setSeed} />
      <RangeField label="Randomness" value={randomness} min={0} max={100} unit="%" onChange={setRandomness} />
      <div className="flex flex-wrap gap-3"><ColorField label={fill.gradient ? "From" : "Fill"} value={fill.a} onChange={(value) => setFill({ ...fill, a: value })} />{fill.gradient && <ColorField label="To" value={fill.b} onChange={(value) => setFill({ ...fill, b: value })} />}</div>
      <Toggle label="Gradient fill" checked={fill.gradient} onChange={(gradient) => setFill({ ...fill, gradient })} />
      <Toggle label="Ink outline" checked={outline} onChange={setOutline} />
      <Toggle label="Morph animation" checked={animate} onChange={setAnimate} />
      {animate && <RangeField label="Loop length" value={speed} min={2} max={30} unit="s" onChange={setSpeed} />}
      {animate && <p className={subtle}>The preview stays still if your device asks for reduced motion; add a prefers-reduced-motion rule if you use it on a site.</p>}
    </>} />;
}

// ---------------- Button ----------------
const buttonBase: ButtonStyle = { text: "Get started", background: "#4f46e5", background2: "#ec4899", gradient: false, color: "#ffffff", fontSize: 16, fontWeight: 600, paddingX: 22, paddingY: 12, radius: 10, borderWidth: 0, borderColor: "#111111", shadow: 0, hover: "darken" };
const buttonPresets: [string, Partial<ButtonStyle>][] = [
  ["Solid", {}],
  ["Pill", { radius: 999, paddingX: 26 }],
  ["Outline", { background: "#ffffff", color: "#4f46e5", borderWidth: 2, borderColor: "#4f46e5", hover: "lift" }],
  ["Gradient", { gradient: true, shadow: 12, hover: "lift" }],
  ["Soft", { background: "#e0e7ff", color: "#3730a3", hover: "darken" }],
  ["Neo-brutal", { background: "#ffd84d", color: "#111111", borderWidth: 2, borderColor: "#111111", radius: 6, hover: "lift" }],
];

function ButtonGenerator({ reset }: { reset: () => void }) {
  const [s, setS] = useState<ButtonStyle>(buttonBase);
  const set = (change: Partial<ButtonStyle>) => setS({ ...s, ...change });
  const clean: ButtonStyle = { ...s, background: safe(s.background, "#4f46e5"), background2: safe(s.background2, "#ec4899"), color: safe(s.color, "#ffffff"), borderColor: safe(s.borderColor, "#111111") };
  const { base, hover, active } = buttonCss(clean);
  const focus: Decl[] = [["outline", `2px solid ${clean.gradient ? clean.background2 : clean.background}`], ["outline-offset", "2px"]];
  const css = [cssText(base, ".button"), hover.length ? cssText(hover, ".button:hover") : "", cssText(active, ".button:active"), cssText(focus, ".button:focus-visible")].filter(Boolean).join("\n\n");
  const id = useId().replace(/:/g, "");
  const scoped = [base, hover, active, focus].map((d, i) => d.length ? `.b-${id}${["", ":hover", ":active", ":focus-visible"][i]}{${d.map(([p, v]) => `${p}:${v}`).join(";")}}` : "").join("");
  const label = s.text.trim() || "Button";
  return <Layout reset={reset} css={scoped} stage={{ background: "var(--color-surface)" }}
    preview={<button type="button" className={`b-${id} max-w-full [overflow-wrap:anywhere]`}>{label}</button>}
    outputs={[{ label: "CSS", text: css }, { label: "HTML", text: `<button class="button" type="button">${escapeHtml(label)}</button>` }]}
    controls={<>
      <Presets items={buttonPresets} onPick={(p) => setS({ ...buttonBase, text: s.text, ...p })} />
      <Field label="Label"><input type="text" value={s.text} maxLength={60} onChange={(event) => set({ text: event.target.value })} /></Field>
      <div className="flex flex-wrap gap-3">
        <ColorField label={s.gradient ? "From" : "Background"} value={s.background} onChange={(background) => set({ background })} />
        {s.gradient && <ColorField label="To" value={s.background2} onChange={(background2) => set({ background2 })} />}
        <ColorField label="Text" value={s.color} onChange={(color) => set({ color })} />
      </div>
      <Toggle label="Gradient background" checked={s.gradient} onChange={(gradient) => set({ gradient })} />
      <div className="grid grid-cols-2 gap-2">
        <RangeField label="Padding X" value={s.paddingX} min={4} max={64} unit="px" onChange={(paddingX) => set({ paddingX })} />
        <RangeField label="Padding Y" value={s.paddingY} min={2} max={32} unit="px" onChange={(paddingY) => set({ paddingY })} />
        <RangeField label="Radius" value={Math.min(s.radius, 40)} min={0} max={40} unit={s.radius > 40 ? "+ px" : "px"} onChange={(radius) => set({ radius })} />
        <RangeField label="Font size" value={s.fontSize} min={10} max={32} unit="px" onChange={(fontSize) => set({ fontSize })} />
        <RangeField label="Border" value={s.borderWidth} min={0} max={8} unit="px" onChange={(borderWidth) => set({ borderWidth })} />
        <RangeField label="Shadow" value={s.shadow} min={0} max={40} unit="px" onChange={(shadow) => set({ shadow })} />
      </div>
      {s.borderWidth > 0 && <ColorField label="Border color" value={s.borderColor} onChange={(borderColor) => set({ borderColor })} />}
      <Field label="Weight"><select value={s.fontWeight} onChange={(event) => set({ fontWeight: Number(event.target.value) })}>{[400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}</select></Field>
      <Segmented label="On hover" value={s.hover} options={[["darken", "Darken"], ["lift", "Lift"], ["none", "None"]]} onChange={(hoverEffect) => set({ hover: hoverEffect })} />
    </>} />;
}

// ---------------- Noise ----------------
function NoiseGenerator({ reset }: { reset: () => void }) {
  const [n, setN] = useState<Noise>({ type: "fractalNoise", frequency: 0.8, octaves: 3, opacity: 45, size: 200, seed: 1, mono: true });
  const [bg, setBg] = useState({ a: "#4d6fff", b: "#ff6b5e", gradient: false, blend: "normal" });
  const set = (change: Partial<Noise>) => setN({ ...n, ...change });
  const a = safe(bg.a, "#4d6fff"), b = safe(bg.b, "#ff6b5e");
  const decls = noiseCss(n, a, bg.blend, bg.gradient ? `linear-gradient(135deg, ${a}, ${b})` : undefined);
  return <Layout reset={reset} stage={{ background: "var(--color-surface)" }}
    actions={<button type="button" className={button("ghost")} onClick={() => set({ seed: n.seed + 1 })}><Dices aria-hidden="true" />New grain</button>}
    preview={<div role="img" aria-label="Noise preview" className="h-[clamp(14rem,36svh,22rem)] w-full rounded-2xl" style={styleOf(decls)} />}
    outputs={[{ label: "CSS", text: cssText(decls) }]}
    controls={<>
      <div className="flex flex-wrap gap-3"><ColorField label={bg.gradient ? "From" : "Base color"} value={bg.a} onChange={(value) => setBg({ ...bg, a: value })} />{bg.gradient && <ColorField label="To" value={bg.b} onChange={(value) => setBg({ ...bg, b: value })} />}</div>
      <Toggle label="Gradient underneath" checked={bg.gradient} onChange={(gradient) => setBg({ ...bg, gradient })} />
      <Segmented label="Noise" value={n.type} options={[["fractalNoise", "Grain"], ["turbulence", "Turbulence"]]} onChange={(type) => set({ type })} />
      <RangeField label="Grain size" value={Math.round(n.frequency * 100)} min={10} max={200} unit="" scale={["Coarse", "Fine"]} onChange={(value) => set({ frequency: value / 100 })} />
      <RangeField label="Detail" value={n.octaves} min={1} max={6} unit="" onChange={(octaves) => set({ octaves })} />
      <RangeField label="Strength" value={n.opacity} min={0} max={100} unit="%" onChange={(opacity) => set({ opacity })} />
      <Toggle label="Black and white grain" checked={n.mono} onChange={(mono) => set({ mono })} />
      <Field label="Blend mode" hint="Overlay and soft light keep the base color's brightness."><select value={bg.blend} onChange={(event) => setBg({ ...bg, blend: event.target.value })}>{["normal", "overlay", "soft-light", "multiply", "screen"].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
      <RangeField label="Tile size" value={n.size} min={64} max={512} unit="px" onChange={(size) => set({ size })} />
      <p className={subtle}>The grain is an SVG filter inside the CSS, about {Math.round(decls[1][1].length / 10) / 100} KB, so there’s no image file to host.</p>
    </>} />;
}

// ---------------- Glass ----------------
const scenes: Record<string, string> = {
  Blobs: "radial-gradient(circle at 20% 25%, #f472b6 0 18%, transparent 19%), radial-gradient(circle at 78% 70%, #38bdf8 0 22%, transparent 23%), radial-gradient(circle at 70% 18%, #facc15 0 12%, transparent 13%), linear-gradient(135deg, #312e81, #7c3aed)",
  Sunset: "linear-gradient(160deg, #ff7e5f, #feb47b 40%, #6a82fb)",
  Stripes: "repeating-linear-gradient(45deg, #0ea5e9 0 24px, #f43f5e 24px 48px, #facc15 48px 72px)",
  Night: "radial-gradient(circle at 30% 30%, #22d3ee 0 10%, transparent 30%), radial-gradient(circle at 70% 60%, #a855f7 0 12%, transparent 35%), #0f172a",
};

function GlassGenerator({ reset }: { reset: () => void }) {
  const [g, setG] = useState({ color: "#ffffff", transparency: 78, blur: 14, saturation: 160, border: 35, radius: 20, shadow: true });
  const [scene, setScene] = useState("Blobs");
  const decls: Decl[] = [...glassCss({ ...g, color: safe(g.color, "#ffffff") }), ...(g.shadow ? [["box-shadow", `0 8px 32px ${rgbaOf("#000000", 0.18)}`] as Decl] : [])];
  const ink = inkOn(safe(g.color, "#ffffff")) === "#111111" && g.transparency < 60 ? "#111111" : "#ffffff";
  return <Layout reset={reset} stage={{ background: scenes[scene] }}
    preview={<div className="grid w-[min(22rem,100%)] gap-2 p-6 text-left" style={{ ...styleOf(decls), color: ink }}>
      <strong className="text-xl">Frosted card</strong><span className="text-sm opacity-90">Content stays readable on busy backgrounds.</span>
    </div>}
    outputs={[{ label: "CSS", text: cssText(decls) }]}
    controls={<>
      <Segmented label="Background" value={scene} options={Object.keys(scenes).map((k) => [k, k] as const)} onChange={setScene} />
      <RangeField label="Blur" value={g.blur} min={0} max={40} unit="px" onChange={(blur) => setG({ ...g, blur })} />
      <RangeField label="Transparency" value={g.transparency} min={0} max={100} unit="%" onChange={(transparency) => setG({ ...g, transparency })} />
      <RangeField label="Saturation" value={g.saturation} min={100} max={250} unit="%" onChange={(saturation) => setG({ ...g, saturation })} />
      <RangeField label="Border opacity" value={g.border} min={0} max={100} unit="%" onChange={(border) => setG({ ...g, border })} />
      <RangeField label="Radius" value={g.radius} min={0} max={48} unit="px" onChange={(radius) => setG({ ...g, radius })} />
      <ColorField label="Tint" value={g.color} onChange={(color) => setG({ ...g, color })} />
      <Toggle label="Soft shadow" checked={g.shadow} onChange={(shadow) => setG({ ...g, shadow })} />
    </>} />;
}

// ---------------- Neumorphism ----------------
function NeuGenerator({ reset }: { reset: () => void }) {
  const [n, setN] = useState({ color: "#e0e5ec", distance: 14, blur: 28, intensity: 18, radius: 32, shape: "flat" as NeuShape, size: 200 });
  const color = safe(n.color, "#e0e5ec");
  const decls = neumorphismCss({ ...n, color });
  return <Layout reset={reset} stage={{ background: color }}
    preview={<div role="img" aria-label="Neumorphic shape preview" className="grid max-w-full place-items-center" style={{ ...styleOf(decls), width: n.size, height: n.size }} />}
    outputs={[{ label: "CSS", text: cssText(decls) }]}
    controls={<>
      <ColorField label="Surface color" value={n.color} onChange={(value) => setN({ ...n, color: value })} />
      <Segmented label="Shape" value={n.shape} options={[["flat", "Flat"], ["concave", "Concave"], ["convex", "Convex"], ["pressed", "Pressed"]]} onChange={(shape) => setN({ ...n, shape })} />
      <RangeField label="Distance" value={n.distance} min={1} max={50} unit="px" onChange={(distance) => setN({ ...n, distance, blur: Math.max(n.blur, distance) })} />
      <RangeField label="Blur" value={n.blur} min={0} max={100} unit="px" onChange={(blur) => setN({ ...n, blur })} />
      <RangeField label="Intensity" value={n.intensity} min={1} max={60} unit="%" onChange={(intensity) => setN({ ...n, intensity })} />
      <RangeField label="Radius" value={n.radius} min={0} max={150} unit="px" onChange={(radius) => setN({ ...n, radius })} />
      <RangeField label="Preview size" value={n.size} min={80} max={320} unit="px" onChange={(size) => setN({ ...n, size })} />
      <p className={subtle}>Soft shadows have low contrast. Give buttons a clear label or icon so they don’t rely on the shadow alone.</p>
    </>} />;
}

// ---------------- Neo-brutalism ----------------
function BrutalGenerator({ reset }: { reset: () => void }) {
  const [b, setB] = useState({ background: "#ffd84d", ink: "#111111", border: 2, offset: 6, radius: 8, hover: true });
  const [element, setElement] = useState<"card" | "button">("card");
  const clean = { ...b, background: safe(b.background, "#ffd84d"), ink: safe(b.ink, "#111111") };
  const { base, hover } = brutalCss(clean);
  const press: Decl[] = b.hover ? [["transform", `translate(${b.offset}px, ${b.offset}px)`], ["box-shadow", `0 0 0 0 ${clean.ink}`]] : [];
  const selector = element === "card" ? ".card" : ".button";
  const extra: Decl[] = element === "button" ? [["padding", "12px 22px"], ["font-weight", "700"], ["cursor", "pointer"]] : [["padding", "24px"]];
  const css = [cssText([...base, ...extra], selector), hover.length ? cssText(hover, selector + ":hover") : "", press.length ? cssText(press, selector + ":active") : ""].filter(Boolean).join("\n\n");
  const id = useId().replace(/:/g, "");
  const scoped = [[...base, ...extra], hover, press].map((d, i) => d.length ? `.n-${id}${["", ":hover", ":active"][i]}{${d.map(([p, v]) => `${p}:${v}`).join(";")}}` : "").join("");
  return <Layout reset={reset} css={scoped} stage={{ background: "#f6f1e7", backgroundImage: "radial-gradient(#d9d2c3 1px, transparent 1px)", backgroundSize: "16px 16px" }}
    preview={element === "card"
      ? <div className={`n-${id} grid w-[min(20rem,100%)] gap-2 text-left`}><strong className="text-xl">Bold by design</strong><span className="text-sm">Thick borders, hard shadows, flat color.</span></div>
      : <button type="button" className={`n-${id}`}>Press me</button>}
    outputs={[{ label: "CSS", text: css }, { label: "HTML", text: element === "card" ? `<div class="card">\n  <h3>Bold by design</h3>\n  <p>Thick borders, hard shadows, flat color.</p>\n</div>` : `<button class="button" type="button">Press me</button>` }]}
    controls={<>
      <Segmented label="Element" value={element} options={[["card", "Card"], ["button", "Button"]]} onChange={setElement} />
      <div className="flex flex-wrap gap-3"><ColorField label="Background" value={b.background} onChange={(background) => setB({ ...b, background })} /><ColorField label="Border & shadow" value={b.ink} onChange={(ink) => setB({ ...b, ink })} /></div>
      <RangeField label="Border width" value={b.border} min={1} max={8} unit="px" onChange={(border) => setB({ ...b, border })} />
      <RangeField label="Shadow offset" value={b.offset} min={0} max={20} unit="px" onChange={(offset) => setB({ ...b, offset })} />
      <RangeField label="Radius" value={b.radius} min={0} max={32} unit="px" onChange={(radius) => setB({ ...b, radius })} />
      <Toggle label="Press effect on hover and click" checked={b.hover} onChange={(hoverOn) => setB({ ...b, hover: hoverOn })} />
    </>} />;
}

// ---------------- Text shadow ----------------
function TextShadowGenerator({ reset }: { reset: () => void }) {
  const [layers, setLayers] = useState<TextShadowLayer[]>([{ x: 6, y: 6, blur: 0, color: "#111111", alpha: 1 }]);
  const [active, setActive] = useState(0);
  const [t, setT] = useState({ text: "Shadow", size: 96, weight: 800, color: "#ffd84d", background: "#f6f1e7" });
  const index = Math.min(active, layers.length - 1), current = layers[index];
  const update = (change: Partial<TextShadowLayer>) => setLayers(layers.map((l, i) => i === index ? { ...l, ...change } : l));
  const clean = layers.map((l) => ({ ...l, color: safe(l.color, "#000000") }));
  const decls: Decl[] = [["color", safe(t.color, "#ffd84d")], ["text-shadow", textShadowValue(clean)]];
  return <Layout reset={reset} stage={{ background: safe(t.background, "#f6f1e7") }}
    preview={<p className="max-w-full text-center leading-tight [overflow-wrap:anywhere]" style={{ ...styleOf(decls), fontSize: `clamp(2rem, 10vw, ${t.size}px)`, fontWeight: t.weight }}>{t.text || "Shadow"}</p>}
    outputs={[{ label: "CSS", text: cssText(decls) }, { label: "Tailwind", text: `text-[${safe(t.color, "#ffd84d")}] ${tailwindClass("text-shadow", textShadowValue(clean))}` }]}
    controls={<>
      <Presets items={textShadowPresets} onPick={(p) => { setLayers(p); setActive(0); if (p[0]?.color === "#ffffff") setT({ ...t, color: "#ffffff", background: "#1a1033" }); }} />
      <LayerTabs count={layers.length} active={index} onSelect={setActive} onAdd={() => { setLayers([...layers, { x: 2, y: 2, blur: 4, color: "#000000", alpha: 0.4 }]); setActive(layers.length); }} max={10} />
      {current && <div className="grid gap-2">
        <div className="grid grid-cols-2 gap-2">
          <RangeField label="Offset X" value={current.x} min={-40} max={40} unit="px" onChange={(x) => update({ x })} />
          <RangeField label="Offset Y" value={current.y} min={-40} max={40} unit="px" onChange={(y) => update({ y })} />
        </div>
        <RangeField label="Blur" value={current.blur} min={0} max={60} unit="px" onChange={(blur) => update({ blur })} />
        <RangeField label="Opacity" value={Math.round(current.alpha * 100)} min={0} max={100} unit="%" onChange={(alpha) => update({ alpha: alpha / 100 })} />
        <ColorField label="Shadow color" value={current.color} onChange={(color) => update({ color })} />
        <button type="button" className={cx(dangerLinkButton, "w-fit")} disabled={layers.length <= 1} onClick={() => { setLayers(layers.filter((_, i) => i !== index)); setActive(Math.max(0, index - 1)); }}><Trash2 aria-hidden="true" />Delete layer</button>
      </div>}
      <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="sr-only">Text</legend>
        <Field label="Preview text"><input type="text" value={t.text} maxLength={40} onChange={(event) => setT({ ...t, text: event.target.value })} /></Field>
        <RangeField label="Font size" value={t.size} min={24} max={160} unit="px" onChange={(size) => setT({ ...t, size })} />
        <div className="flex flex-wrap gap-3"><ColorField label="Text" value={t.color} onChange={(color) => setT({ ...t, color })} /><ColorField label="Background" value={t.background} onChange={(background) => setT({ ...t, background })} /></div>
      </fieldset>
    </>} />;
}
