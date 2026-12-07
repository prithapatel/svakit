"use client";

import { useState } from "react";
import type { Tool } from "@/lib/tools";
import { clampAt, fluidClamp, ratios, rem, spacingCss, spacingScale, typeScale, typeScaleCss, type SpacingMode } from "@/lib/design/type";
import { Alert, Field, Panel, PanelHeader, RangeField, Segmented, cx, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";

type Slug = Extract<Tool, { kind: "type-scale" }>["slug"];

const fonts: [string, string][] = [
  ["var(--font-sans)", "Inter (this site)"], ["system-ui, sans-serif", "System sans"], ["Georgia, 'Times New Roman', serif", "Serif"],
  ["ui-monospace, 'Cascadia Code', Menlo, monospace", "Monospace"], ["ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, sans-serif", "Rounded"],
];
const devices: [string, number][] = [["Small phone", 320], ["Phone", 390], ["Large phone", 430], ["Tablet", 768], ["Laptop", 1280], ["Desktop", 1440], ["Wide", 1920]];

function Num({ label, value, onChange, unit = "px", min = 0, max = 4000, step = 1, hint }: { label: string; value: number; onChange: (value: number) => void; unit?: string; min?: number; max?: number; step?: number; hint?: string }) {
  return <Field label={label} hint={hint}>
    <span className="relative flex">
      <input type="number" value={Number.isFinite(value) ? value : ""} min={min} max={max} step={step} className="pr-10" onChange={(event) => onChange(event.target.valueAsNumber)} />
      {unit && <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm font-normal text-muted">{unit}</span>}
    </span>
  </Field>;
}

function CodePanel({ title, code, children }: { title: string; code: string; children?: React.ReactNode }) {
  return <Panel>
    <PanelHeader title={title}>{children}<CopyButton text={code} /></PanelHeader>
    <pre {...scrollRegion("CSS")} className="max-h-80 overflow-auto p-4 font-mono text-[0.82rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{code}</pre>
  </Panel>;
}

export function TypeTool({ tool }: { tool: Tool & { slug: Slug } }) {
  if (tool.slug === "type-scale") return <TypeScale />;
  if (tool.slug === "spacing-calculator") return <Spacing />;
  return <Fluid font={tool.slug === "responsive-font-calculator"} />;
}

// ---------------- Type scale ----------------
function TypeScale() {
  const [base, setBase] = useState(16);
  const [ratio, setRatio] = useState(1.25);
  const [up, setUp] = useState(6);
  const [down, setDown] = useState(2);
  const [fluid, setFluid] = useState(false);
  const [f, setF] = useState({ minWidth: 360, maxWidth: 1280, minBase: 16, maxBase: 18, minRatio: 1.2, maxRatio: 1.25 });
  const [view, setView] = useState(1280);
  const [font, setFont] = useState(fonts[0][0]);
  const [sample, setSample] = useState("The quick brown fox jumps over the lazy dog");
  const [format, setFormat] = useState<"css" | "tailwind" | "scss">("css");
  const valid = base > 0 && ratio > 1 && ratio < 4 && up >= 0 && up <= 12 && down >= 0 && down <= 6 && (!fluid || (f.maxWidth > f.minWidth && f.minBase > 0 && f.maxBase > 0 && f.minRatio > 1 && f.maxRatio > 1));
  const steps = valid ? typeScale(base, ratio, Math.round(up), Math.round(down), fluid ? f : undefined) : [];
  const code = valid ? typeScaleCss(steps, 16, format) : "";
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title={fluid ? `Preview at ${view}px wide` : "Preview"} />
        {fluid && <div className="border-b border-line px-4 py-3"><RangeField label="Screen width" value={view} min={320} max={1920} unit="px" onChange={setView} /></div>}
        {!valid && <div className="p-4"><Alert>Use a base above 0, a ratio between 1 and 4, up to 12 steps above and 6 below{fluid ? ", and a maximum screen wider than the minimum" : ""}.</Alert></div>}
        <ol className="divide-y divide-line">
          {steps.map((s) => {
            const size = fluid && s.maxPx !== undefined ? clampAt(s.px, s.maxPx, f.minWidth, f.maxWidth, view) : s.px;
            return <li key={s.step} className="grid gap-1 px-4 py-3">
              <span className="flex flex-wrap gap-x-3 font-mono text-xs text-muted"><strong className="text-ink">{s.name}</strong><span>{size.toFixed(2)}px</span><span>{fluid ? `${s.px}–${s.maxPx}px` : rem(s.px)}</span><span>line-height {s.lineHeight}</span></span>
              <span className="block truncate" style={{ fontFamily: font, fontSize: size, lineHeight: s.lineHeight }}>{sample || "Aa"}</span>
            </li>;
          })}
        </ol>
      </Panel>
      {valid && <CodePanel title="Tokens" code={code}>
        <select aria-label="Format" value={format} onChange={(event) => setFormat(event.target.value as typeof format)} className="min-h-10 py-1"><option value="css">CSS variables</option><option value="tailwind">Tailwind v4</option><option value="scss">SCSS</option></select>
      </CodePanel>}
    </div>
    <Panel className="max-lg:order-first lg:sticky lg:top-4">
      <PanelHeader title="Scale" />
      <div className="grid gap-3 p-4">
        <Segmented label="Sizes" value={fluid ? "fluid" : "fixed"} options={[["fixed", "Fixed"], ["fluid", "Fluid (clamp)"]]} onChange={(v) => setFluid(v === "fluid")} />
        {!fluid ? <>
          <Num label="Base size" value={base} onChange={setBase} />
          <Field label="Ratio"><select value={ratio} onChange={(event) => setRatio(Number(event.target.value))}>{ratios.map(([r, name]) => <option key={r} value={r}>{r} · {name}</option>)}</select></Field>
        </> : <>
          <div className="grid grid-cols-2 gap-2">
            <Num label="Min screen" value={f.minWidth} onChange={(minWidth) => setF({ ...f, minWidth })} />
            <Num label="Max screen" value={f.maxWidth} onChange={(maxWidth) => setF({ ...f, maxWidth })} />
            <Num label="Base at min" value={f.minBase} onChange={(minBase) => setF({ ...f, minBase })} />
            <Num label="Base at max" value={f.maxBase} onChange={(maxBase) => setF({ ...f, maxBase })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Ratio at min"><select value={f.minRatio} onChange={(event) => setF({ ...f, minRatio: Number(event.target.value) })}>{ratios.map(([r, name]) => <option key={r} value={r} title={name}>{r}</option>)}</select></Field>
            <Field label="Ratio at max"><select value={f.maxRatio} onChange={(event) => setF({ ...f, maxRatio: Number(event.target.value) })}>{ratios.map(([r, name]) => <option key={r} value={r} title={name}>{r}</option>)}</select></Field>
          </div>
          <p className={subtle}>A smaller ratio on phones keeps big headings from crowding the screen.</p>
        </>}
        <div className="grid grid-cols-2 gap-2">
          <Num label="Steps above" value={up} unit="" min={0} max={12} onChange={setUp} />
          <Num label="Steps below" value={down} unit="" min={0} max={6} onChange={setDown} />
        </div>
        <Field label="Preview font"><select value={font} onChange={(event) => setFont(event.target.value)}>{fonts.map(([v, name]) => <option key={name} value={v}>{name}</option>)}</select></Field>
        <Field label="Sample text"><input type="text" value={sample} maxLength={120} onChange={(event) => setSample(event.target.value)} /></Field>
      </div>
    </Panel>
  </div>;
}

// ---------------- Clamp / responsive font ----------------
const properties = ["font-size", "padding", "margin", "gap", "width", "max-width", "height", "border-radius", "letter-spacing"];

function Fluid({ font }: { font: boolean }) {
  const [v, setV] = useState({ min: 18, max: 32, from: 360, to: 1280, root: 16 });
  const [property, setProperty] = useState("font-size");
  const [lineHeight, setLineHeight] = useState(true);
  const [view, setView] = useState(800);
  const [sample, setSample] = useState("The quick brown fox jumps over the lazy dog");
  const valid = [v.min, v.max, v.from, v.to, v.root].every(Number.isFinite) && v.min >= 0 && v.max >= 0 && v.root > 0 && v.to > v.from;
  const result = valid ? fluidClamp(v.min, v.max, v.from, v.to, v.root) : null;
  const at = (width: number) => clampAt(v.min, v.max, v.from, v.to, width);
  const prop = font ? "font-size" : property;
  const lines = result ? [`${prop}: ${result.clamp};`, ...(font && lineHeight ? [`line-height: calc(1em + 0.5rem);`] : [])] : [];
  const code = lines.join("\n");
  // WCAG 1.4.4: viewport-based sizes must still reach 200% when zoomed. Keeping max ≤ 2.5 × min guarantees it.
  const zoomRisk = font && valid && Math.max(v.min, v.max) > 2.5 * Math.min(v.min, v.max);
  const current = at(view);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Result" />
        <div className="grid gap-3 p-4">
          {!valid && <Alert>Use sizes of 0 or more, a root size above 0, and a “to” screen wider than the “from” screen.</Alert>}
          {result && <>
            <div className="flex min-w-0 items-center gap-2 rounded-xl bg-surface-2 p-3"><code className="min-w-0 flex-1 font-mono text-sm [overflow-wrap:anywhere]">{code}</code><CopyButton text={code} /></div>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              {[["At " + v.from + "px", at(v.from)], ["At " + v.to + "px", at(v.to)], ["Grows", null], ["Middle term", null]].map(([label, value], i) => <div key={i} className="grid gap-0.5 rounded-xl border border-line p-3">
                <dt className="text-muted">{label}</dt>
                <dd className="font-semibold tabular-nums">{i === 2 ? `${(result.slope * 100).toFixed(3)}px per 100px` : i === 3 ? <span className="font-mono text-xs">{result.preferred}</span> : `${(value as number).toFixed(2)}px`}</dd>
              </div>)}
            </dl>
          </>}
          {zoomRisk && <Alert>The largest size is more than 2.5× the smallest. Text that grows mostly with the screen width may not reach 200% when someone zooms in (WCAG 1.4.4). Narrow the range or raise the minimum.</Alert>}
        </div>
      </Panel>
      {result && <Panel>
        <PanelHeader title="Preview" />
        <div className="grid gap-3 p-4">
          <RangeField label="Screen width" value={view} min={280} max={2000} unit="px" onChange={setView} />
          <p className="text-sm text-muted">At {view}px the value is <strong className="text-ink tabular-nums">{current.toFixed(2)}px</strong>{view < v.from ? " (held at the minimum)" : view > v.to ? " (held at the maximum)" : ""}.</p>
          {prop === "font-size" || font
            ? <div className="overflow-hidden rounded-xl border border-line p-4"><p className="truncate" style={{ fontSize: current, lineHeight: font && lineHeight ? `calc(1em + 0.5rem)` : 1.3 }}>{sample || "Aa"}</p></div>
            : <div className="overflow-hidden rounded-xl border border-line p-4"><div className="h-6 rounded bg-brand" style={{ width: Math.min(current, 2000), maxWidth: "100%" }} /></div>}
          {font && <Field label="Sample text"><input type="text" value={sample} maxLength={120} onChange={(event) => setSample(event.target.value)} /></Field>}
        </div>
      </Panel>}
      {result && <Panel>
        <PanelHeader title="On common screens" />
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-2 font-semibold">Screen</th><th className="px-4 py-2 font-semibold">Width</th><th className="px-4 py-2 text-right font-semibold">Value</th>{font && <th className="px-4 py-2 font-semibold max-sm:hidden">Sample</th>}</tr></thead>
            <tbody>{devices.map(([name, width]) => <tr key={name} className="border-b border-line last:border-0">
              <td className="px-4 py-2 whitespace-nowrap">{name}</td><td className="px-4 py-2 tabular-nums">{width}px</td><td className="px-4 py-2 text-right tabular-nums">{at(width).toFixed(2)}px</td>
              {font && <td className="max-w-40 truncate px-4 py-1 max-sm:hidden" style={{ fontSize: at(width) }}>Aa Bb</td>}
            </tr>)}</tbody>
          </table>
        </div>
      </Panel>}
    </div>
    <Panel className="max-lg:order-first lg:sticky lg:top-4">
      <PanelHeader title={font ? "Font sizes" : "Values"} />
      <div className="grid gap-3 p-4">
        {!font && <Field label="Property"><select value={property} onChange={(event) => setProperty(event.target.value)}>{properties.map((p) => <option key={p}>{p}</option>)}</select></Field>}
        <div className="grid grid-cols-2 gap-2">
          <Num label={font ? "Smallest size" : "Min value"} value={v.min} onChange={(min) => setV({ ...v, min })} step={0.5} />
          <Num label={font ? "Largest size" : "Max value"} value={v.max} onChange={(max) => setV({ ...v, max })} step={0.5} />
          <Num label="From screen" value={v.from} onChange={(from) => setV({ ...v, from })} />
          <Num label="To screen" value={v.to} onChange={(to) => setV({ ...v, to })} />
        </div>
        <Num label="Root font size" value={v.root} onChange={(root) => setV({ ...v, root })} hint="Usually 16px. The clamp is written in rem so it respects the reader's font size setting." />
        {font && <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold"><input type="checkbox" checked={lineHeight} onChange={(event) => setLineHeight(event.target.checked)} />Add a line height that tightens as text grows</label>}
        <p className={cx(subtle)}>Below the “from” screen the value stays at the minimum; above the “to” screen it stays at the maximum.</p>
      </div>
    </Panel>
  </div>;
}

// ---------------- Spacing ----------------
function Spacing() {
  const [root, setRoot] = useState(16);
  const [pxValue, setPx] = useState(24);
  const [mode, setMode] = useState<SpacingMode>("linear");
  const [base, setBase] = useState(8);
  const [count, setCount] = useState(10);
  const [ratio, setRatio] = useState(1.5);
  const [prefix, setPrefix] = useState("space");
  const [format, setFormat] = useState<"css" | "tailwind" | "scss" | "json">("css");
  const valid = root > 0 && base > 0 && count >= 1 && count <= (mode === "tshirt" ? 10 : 16);
  const steps = valid ? spacingScale(base, mode, Math.round(count), ratio) : [];
  const name = prefix.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "space";
  const code = spacingCss(steps, format, root).replaceAll("--space-", `--${name}-`).replaceAll("$space-", `$${name}-`); // Tailwind keeps its --spacing-* names
  const largest = Math.max(1, ...steps.map((s) => s.px));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Spacing scale" />
        {!valid && <div className="p-4"><Alert>Use a root and base above 0 and 1–{mode === "tshirt" ? 10 : 16} steps.</Alert></div>}
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-2 font-semibold">Token</th><th className="px-4 py-2 text-right font-semibold">px</th><th className="px-4 py-2 text-right font-semibold">rem</th><th className="w-1/2 px-4 py-2 font-semibold">Size</th></tr></thead>
            <tbody>{steps.map((s) => <tr key={s.name} className="border-b border-line last:border-0">
              <td className="px-4 py-2 font-mono text-xs whitespace-nowrap">{format === "tailwind" ? `--spacing-${s.name}` : `--${name}-${s.name}`}</td>
              <td className="px-4 py-2 text-right tabular-nums">{s.px}</td><td className="px-4 py-2 text-right tabular-nums">{Math.round(s.px / root * 10000) / 10000}</td>
              <td className="px-4 py-2"><div className="h-3 rounded-sm bg-brand" style={{ width: `${Math.max(2, s.px / largest * 100)}%` }} /></td>
            </tr>)}</tbody>
          </table>
        </div>
      </Panel>
      {valid && <CodePanel title="Tokens" code={code}>
        <select aria-label="Format" value={format} onChange={(event) => setFormat(event.target.value as typeof format)} className="min-h-10 py-1"><option value="css">CSS variables</option><option value="tailwind">Tailwind v4</option><option value="scss">SCSS</option><option value="json">JSON</option></select>
      </CodePanel>}
    </div>
    <div className="grid gap-3 max-lg:order-first lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title="px ⇄ rem" />
        <div className="grid grid-cols-2 gap-2 p-4">
          <Num label="Pixels" value={pxValue} onChange={setPx} step={0.5} />
          <Num label="rem" unit="rem" value={root > 0 ? Math.round(pxValue / root * 10000) / 10000 : NaN} onChange={(r) => setPx(Math.round(r * root * 1000) / 1000)} step={0.0625} />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Scale" />
        <div className="grid gap-3 p-4">
          <Field label="Type"><select value={mode} onChange={(event) => { const m = event.target.value as SpacingMode; setMode(m); if (m === "tshirt") setCount(Math.min(count, 10)); }}>
            <option value="linear">Linear (base × 1, 2, 3 …)</option><option value="tshirt">T-shirt sizes (3xs … 4xl)</option><option value="fibonacci">Fibonacci</option><option value="modular">Modular (ratio)</option>
          </select></Field>
          <div className="grid grid-cols-2 gap-2">
            <Num label="Base unit" value={base} onChange={setBase} step={1} />
            <Num label="Steps" unit="" value={count} min={1} max={16} onChange={setCount} />
          </div>
          {mode === "modular" && <Field label="Ratio"><select value={ratio} onChange={(event) => setRatio(Number(event.target.value))}>{ratios.map(([r, n]) => <option key={r} value={r}>{r} · {n}</option>)}</select></Field>}
          <Num label="Root font size" value={root} onChange={setRoot} />
          <Field label="Token prefix"><input type="text" value={prefix} maxLength={24} onChange={(event) => setPrefix(event.target.value)} /></Field>
        </div>
      </Panel>
    </div>
  </div>;
}
