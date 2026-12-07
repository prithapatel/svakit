"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ArrowUpDown, Check, Dices, Lock, LockOpen, Pipette, Shuffle, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import {
  apcaContrast, apcaLevel, colorScale, contrastRatio, exportColors, formatColor, harmony, harmonyNames, hslToRgb, isLight, mix, oklchToRgb, parseColor,
  rgba, rgbToHsl, rgbToOklch, suggestContrast, toHex, wcagChecks, type ColorFormat, type Harmony, type PaletteExport, type Rgba,
} from "@/lib/design/color";
import { Field, Panel, PanelHeader, Segmented, button, cx, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { fromControl } from "./timer-tools";

type Slug = Extract<Tool, { kind: "color" }>["slug"];
const white: Rgba = { r: 255, g: 255, b: 255, a: 1 }, black: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const opaque = (c: Rgba) => toHex({ ...c, a: 1 });
const css = (c: Rgba) => formatColor(c, c.a < 1 ? "rgb" : "hex");
const inkFor = (c: Rgba) => isLight(c.a < 1 ? mix(white, c, c.a) : c) ? "#111111" : "#ffffff";
const randomColor = () => { const [h, s, l] = [Math.random() * 360, 55 + Math.random() * 35, 45 + Math.random() * 25]; return rgba(hslToRgb(h, s, l)); };

const noop = () => () => undefined;
declare global { interface Window { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } } }

/** A color swatch with the native picker plus a text box that accepts any CSS color. */
function ColorInput({ label, value, onChange }: { label: string; value: Rgba; onChange: (value: Rgba) => void }) {
  const [text, setText] = useState(css(value));
  const [synced, setSynced] = useState(value);
  // When the color changes elsewhere, show it here, unless the text already says the same color.
  if (synced !== value) { setSynced(value); const parsed = parseColor(text); if (!parsed || toHex(parsed) !== toHex(value)) setText(css(value)); }
  const valid = !!parseColor(text);
  return <div className="grid min-w-0 gap-1.5 text-sm font-semibold">
    <span>{label}</span>
    <div className="flex min-w-0 gap-2">
      <span className="relative size-11 shrink-0 overflow-hidden rounded-lg border border-line-strong" style={{ background: css(value) }}>
        <input type="color" aria-label={label + " picker"} value={opaque(value)} onChange={(event) => onChange({ ...parseColor(event.target.value)!, a: value.a })} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </span>
      <input type="text" aria-label={label} value={text} spellCheck={false} aria-invalid={!valid} className="min-w-0 flex-1 font-mono font-normal"
        onChange={(event) => { setText(event.target.value); const parsed = parseColor(event.target.value); if (parsed) onChange(parsed); }} />
    </div>
    {!valid && <span className="text-[0.82rem] font-normal text-danger">Try #3b82f6, rgb(59 130 246), hsl(217 91% 60%), oklch(…), or a name like teal.</span>}
  </div>;
}

function Slider({ label, value, min, max, step = 1, unit = "", track, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; track: string; onChange: (value: number) => void }) {
  return <label className="grid gap-1 text-sm font-semibold">
    <span className="flex justify-between gap-2">{label}<span className="font-normal tabular-nums text-muted">{Math.round(value * 1000) / 1000}{unit}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(event) => onChange(Number(event.target.value))}
      className="color-range h-5 w-full cursor-pointer appearance-none rounded-full border border-line" style={{ background: track } as CSSProperties} />
  </label>;
}

function Swatch({ color, label, onPick, selected, className }: { color: Rgba; label?: string; onPick?: () => void; selected?: boolean; className?: string }) {
  const ink = inkFor(color);
  return <button type="button" onClick={onPick} aria-label={`${label ? label + ": " : ""}${toHex(color)}`} aria-pressed={selected}
    className={cx("grid min-h-14 min-w-0 content-end rounded-lg p-1.5 text-left font-mono text-[0.7rem] leading-tight ring-offset-2 ring-offset-surface", selected && "ring-2 ring-brand", className)} style={{ background: css(color), color: ink }}>
    {label && <span className="font-sans font-semibold">{label}</span>}<span>{toHex(color)}</span>
  </button>;
}

export function ColorTool({ tool }: { tool: Tool & { slug: Slug } }) {
  if (tool.slug === "contrast-checker") return <ContrastChecker />;
  if (tool.slug === "palette-generator") return <PaletteGenerator />;
  return <ColorPicker />;
}

// ---------------- Color picker ----------------
const formats: [ColorFormat, string][] = [["hex", "HEX"], ["rgb", "RGB"], ["hsl", "HSL"], ["hwb", "HWB"], ["oklch", "OKLCH"], ["lab", "Lab"], ["hsv", "HSV"], ["cmyk", "CMYK"]];

function ColorPicker() {
  const [color, setColor] = useState<Rgba>({ r: 123, g: 156, b: 255, a: 1 });
  const [model, setModel] = useState<"hsl" | "oklch" | "rgb">("hsl");
  const [hslState, setHslState] = useState(() => rgbToHsl(color));
  const eyeDropper = useSyncExternalStore(noop, () => "EyeDropper" in window, () => false);
  // Keep hue and saturation stable while dragging through gray, where they'd otherwise snap to 0.
  const set = (next: Rgba, hsl?: [number, number, number]) => { setColor(next); setHslState(hsl ?? rgbToHsl(next)); };
  const [h, s, l] = hslState;
  const [L, C, H] = rgbToOklch(color);
  const pick = async () => { try { const result = await new window.EyeDropper!().open(); set({ ...parseColor(result.sRGBHex)!, a: color.a }); } catch { /* cancelled */ } };
  const hex = opaque(color);
  const tints = Array.from({ length: 5 }, (_, i) => mix(color, white, (i + 1) / 6));
  const shades = Array.from({ length: 5 }, (_, i) => mix(color, black, (i + 1) / 6));
  const vsWhite = contrastRatio(color, white), vsBlack = contrastRatio(color, black);
  const hslTo = (hh: number, ss: number, ll: number) => set(rgba(hslToRgb(hh, ss, ll), color.a), [hh, ss, ll]);
  const okTo = (ll: number, cc: number, hh: number) => set(rgba(oklchToRgb(ll, cc, hh), color.a));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
    <Panel className="lg:sticky lg:top-4">
      <div className="grid h-40 place-items-center text-lg font-bold" style={{ backgroundImage: `linear-gradient(${css(color)}, ${css(color)}), conic-gradient(#ddd 25%, #fff 0 50%, #ddd 0 75%, #fff 0)`, backgroundSize: "auto, 16px 16px", color: inkFor(color) }}>
        <span className="font-mono">{toHex(color)}</span>
      </div>
      <div className="grid gap-4 p-4">
        <ColorInput label="Color" value={color} onChange={(c) => set(c)} />
        <div className="flex flex-wrap gap-2">
          {eyeDropper && <button type="button" className={button("secondary", "flex-1")} onClick={() => { void pick(); }}><Pipette aria-hidden="true" />Pick from screen</button>}
          <button type="button" className={button("secondary", "flex-1")} onClick={() => set(randomColor())}><Dices aria-hidden="true" />Random</button>
        </div>
        <Segmented label="Sliders" value={model} options={[["hsl", "HSL"], ["oklch", "OKLCH"], ["rgb", "RGB"]]} onChange={setModel} />
        {model === "hsl" && <>
          <Slider label="Hue" value={Math.round(h)} min={0} max={360} unit="°" track="linear-gradient(90deg,red,#ff0,lime,cyan,blue,#f0f,red)" onChange={(v) => hslTo(v, s, l)} />
          <Slider label="Saturation" value={Math.round(s)} min={0} max={100} unit="%" track={`linear-gradient(90deg,${toHex(rgba(hslToRgb(h, 0, l)))},${toHex(rgba(hslToRgb(h, 100, l)))})`} onChange={(v) => hslTo(h, v, l)} />
          <Slider label="Lightness" value={Math.round(l)} min={0} max={100} unit="%" track={`linear-gradient(90deg,#000,${toHex(rgba(hslToRgb(h, s, 50)))},#fff)`} onChange={(v) => hslTo(h, s, v)} />
        </>}
        {model === "oklch" && <>
          <Slider label="Lightness" value={Math.round(L * 1000) / 10} min={0} max={100} step={0.5} unit="%" track={`linear-gradient(90deg in oklch,${toHex(rgba(oklchToRgb(0, C, H)))},${toHex(rgba(oklchToRgb(1, C, H)))})`} onChange={(v) => okTo(v / 100, C, H)} />
          <Slider label="Chroma" value={Math.round(C * 1000) / 1000} min={0} max={0.37} step={0.005} track={`linear-gradient(90deg,${toHex(rgba(oklchToRgb(L, 0, H)))},${toHex(rgba(oklchToRgb(L, 0.37, H)))})`} onChange={(v) => okTo(L, v, H)} />
          <Slider label="Hue" value={Math.round(H)} min={0} max={360} unit="°" track={`linear-gradient(90deg,${Array.from({ length: 7 }, (_, i) => toHex(rgba(oklchToRgb(L, Math.min(C, 0.12), i * 60)))).join(",")})`} onChange={(v) => okTo(L, C, v)} />
          {C > 0.0001 && <p className={subtle}>Colors outside sRGB are brought in by lowering chroma, keeping lightness and hue.</p>}
        </>}
        {model === "rgb" && (["r", "g", "b"] as const).map((k) => <Slider key={k} label={{ r: "Red", g: "Green", b: "Blue" }[k]} value={color[k]} min={0} max={255}
          track={`linear-gradient(90deg,${opaque({ ...color, [k]: 0 })},${opaque({ ...color, [k]: 255 })})`} onChange={(v) => set({ ...color, [k]: v })} />)}
        <Slider label="Alpha" value={Math.round(color.a * 100)} min={0} max={100} unit="%" track={`linear-gradient(90deg,transparent,${hex}),conic-gradient(#ddd 25%,#fff 0 50%,#ddd 0 75%,#fff 0) 0 0/10px 10px`} onChange={(v) => setColor({ ...color, a: v / 100 })} />
      </div>
    </Panel>
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Formats"><CopyButton text={formats.map(([f, name]) => `${name}: ${formatColor(color, f)}`).join("\n")} label="Copy all" /></PanelHeader>
        <dl className="grid grid-cols-[minmax(0,1fr)] divide-y divide-line">
          {[...formats, ["var", "CSS variable"] as const].map(([f, name]) => {
            const value = f === "var" ? `--color: ${css(color)};` : formatColor(color, f as ColorFormat);
            return <div key={f} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 py-1 pr-2 pl-4">
              <dt className="text-sm font-semibold text-muted">{name}</dt><dd className="flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 font-mono text-sm [overflow-wrap:anywhere]">{value}</span><CopyButton text={value} label="" ariaLabel={"Copy " + name} /></dd>
            </div>;
          })}
        </dl>
      </Panel>
      <Panel>
        <PanelHeader title="Tints and shades" />
        <div className="grid gap-2 p-4">
          <div className="grid grid-cols-5 gap-1.5">{tints.map((c, i) => <Swatch key={i} color={c} onPick={() => set(c)} />)}</div>
          <div className="grid grid-cols-5 gap-1.5">{shades.map((c, i) => <Swatch key={i} color={c} onPick={() => set(c)} />)}</div>
          <p className={subtle}>Mixed with white and black in 1/6 steps. Click a swatch to use it.</p>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Text on this color" />
        <div className="grid grid-cols-2 gap-2 p-4">
          {[["White text", white, vsWhite], ["Black text", black, vsBlack]].map(([name, ink, ratio]) => <div key={name as string} className="grid gap-1 rounded-xl p-4" style={{ background: css(color), color: toHex(ink as Rgba) }}>
            <strong>{name as string}</strong><span className="text-sm">{(ratio as number).toFixed(2)}:1 · {(ratio as number) >= 4.5 ? "AA" : (ratio as number) >= 3 ? "AA large only" : "Fails"}</span>
          </div>)}
        </div>
      </Panel>
    </div>
  </div>;
}

// ---------------- Palette generator ----------------
type Slot = { color: Rgba; locked: boolean };

function PaletteGenerator() {
  const [mode, setMode] = useState<"harmony" | "scale">("harmony");
  const [base, setBase] = useState<Rgba>({ r: 59, g: 130, b: 246, a: 1 });
  const [kind, setKind] = useState<Harmony>("analogous");
  const [slots, setSlots] = useState<Slot[]>(() => harmony(base, "analogous").map((color) => ({ color, locked: false })));
  const [format, setFormat] = useState<PaletteExport>("css");
  const [name, setName] = useState("brand");
  const regenerate = (nextBase: Rgba, nextKind: Harmony) => {
    const fresh = harmony(nextBase, nextKind);
    setSlots(slots.map((slot, i) => slot.locked ? slot : { color: fresh[i], locked: false }));
  };
  const shuffle = () => {
    // A random but pleasant base: mid lightness, moderate chroma, any hue.
    const next = rgba(oklchToRgb(0.55 + Math.random() * 0.2, 0.08 + Math.random() * 0.1, Math.random() * 360));
    const kinds = harmonyNames.map(([k]) => k).filter((k) => k !== "monochrome");
    const nextKind = kinds[Math.floor(Math.random() * kinds.length)];
    setBase(next); setKind(nextKind); regenerate(next, nextKind);
  };
  useEffect(() => {
    if (mode !== "harmony") return;
    const onKey = (event: KeyboardEvent) => { if (event.code === "Space" && !fromControl(event) && !event.repeat) { event.preventDefault(); shuffle(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const scale = colorScale(base);
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "color";
  const named = mode === "scale" ? scale.map((s) => ({ name: `${slug}-${s.step}`, color: s.color })) : slots.map((s, i) => ({ name: `${slug}-${i + 1}`, color: s.color }));
  const code = exportColors(named, format);
  const [copied, setCopied] = useState("");
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <Panel>
      <PanelHeader title={mode === "scale" ? "Shade scale" : "Palette"}>
        {mode === "harmony" && <button type="button" className={button("primary")} onClick={shuffle}><Shuffle aria-hidden="true" />Shuffle<kbd className="ml-1 border-current text-current opacity-75 max-sm:hidden">Space</kbd></button>}
      </PanelHeader>
      {mode === "harmony"
        ? <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 p-3 sm:grid-cols-5">
          {slots.map((slot, i) => { const ink = inkFor(slot.color); return <div key={i} className="grid min-h-24 grid-cols-[minmax(0,1fr)_auto] items-end gap-1 rounded-xl p-2 sm:min-h-56 sm:grid-cols-1 sm:content-end" style={{ background: css(slot.color), color: ink }}>
            <span className="font-mono text-sm font-semibold">{toHex(slot.color)}</span>
            <div className="flex gap-0.5 sm:order-first sm:mb-auto">
              <button type="button" aria-label={(slot.locked ? "Unlock " : "Lock ") + toHex(slot.color)} aria-pressed={slot.locked} onClick={() => setSlots(slots.map((s, k) => k === i ? { ...s, locked: !s.locked } : s))} className="grid size-10 place-items-center rounded-lg hover:bg-black/10">{slot.locked ? <Lock className="size-4" /> : <LockOpen className="size-4 opacity-70" />}</button>
              <button type="button" aria-label={"Use " + toHex(slot.color) + " as the base color"} onClick={() => { setBase(slot.color); regenerate(slot.color, kind); }} className="grid size-10 place-items-center rounded-lg hover:bg-black/10"><Check className="size-4 opacity-70" /></button>
              <span className="[&_button]:min-h-10 [&_button]:text-current [&_button:hover]:bg-black/10"><CopyButton text={toHex(slot.color)} label="" ariaLabel={"Copy " + toHex(slot.color)} /></span>
            </div>
          </div>; })}
        </div>
        : <div className="grid grid-cols-[minmax(0,1fr)] gap-1 p-3 sm:grid-cols-11">
          {scale.map(({ step, color }) => <Swatch key={step} color={color} label={String(step)} className="sm:min-h-32" onPick={() => { void navigator.clipboard?.writeText(toHex(color)).then(() => setCopied(`${step} ${toHex(color)}`)); }} />)}
        </div>}
      <p className={subtle + " border-t border-line px-4 py-2"}>{mode === "harmony" ? "Lock the colors you like, then shuffle the rest. The check mark rebuilds the palette around that color." : "Evenly spaced in OKLCH lightness, like Tailwind’s 50–950 scale. Click a shade to copy it."}<span role="status" className="ml-1 font-semibold text-ink">{mode === "scale" && copied ? `Copied ${copied}.` : ""}</span></p>
    </Panel>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
      <Panel>
        <PanelHeader title="Settings" />
        <div className="grid gap-4 p-4">
          <Segmented label="Make" value={mode} options={[["harmony", "Color harmony"], ["scale", "50–950 scale"]]} onChange={setMode} />
          <ColorInput label="Base color" value={base} onChange={(c) => { setBase(c); regenerate(c, kind); }} />
          {mode === "harmony" && <Field label="Harmony"><select value={kind} onChange={(event) => { const k = event.target.value as Harmony; setKind(k); regenerate(base, k); }}>{harmonyNames.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>}
          {mode === "harmony" && slots.some((s) => s.locked) && <button type="button" className={button("ghost", "w-fit")} onClick={() => setSlots(slots.map((s) => ({ ...s, locked: false })))}><X aria-hidden="true" />Unlock all</button>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Export"><CopyButton text={code} /></PanelHeader>
        <div className="grid gap-3 p-4">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            <Field label="Format"><select value={format} onChange={(event) => setFormat(event.target.value as PaletteExport)}><option value="css">CSS variables</option><option value="tailwind">Tailwind v4 theme</option><option value="scss">SCSS variables</option><option value="json">JSON</option><option value="hex">HEX list</option></select></Field>
            <Field label="Name"><input type="text" value={name} maxLength={30} onChange={(event) => setName(event.target.value)} /></Field>
          </div>
          <pre {...scrollRegion("Palette code")} className="max-h-64 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-xs leading-relaxed">{code}</pre>
        </div>
      </Panel>
    </div>
  </div>;
}

// ---------------- Contrast checker ----------------
function ContrastChecker() {
  const [fg, setFg] = useState<Rgba>({ r: 77, g: 111, b: 255, a: 1 });
  const [bg, setBg] = useState<Rgba>({ r: 244, g: 240, b: 232, a: 1 });
  const ratio = contrastRatio(fg, bg), lc = apcaContrast(fg, bg);
  const checks = wcagChecks(ratio);
  const aa = suggestContrast(fg, bg, 4.5), aaa = suggestContrast(fg, bg, 7), bgAa = suggestContrast(bg, fg, 4.5);
  const rounded = Math.floor(ratio * 100) / 100;
  const verdict = ratio >= 7 ? "Excellent" : ratio >= 4.5 ? "Good" : ratio >= 3 ? "Large text only" : "Poor";
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Colors" />
      <div className="grid gap-3 p-4">
        <ColorInput label="Text color" value={fg} onChange={setFg} />
        <button type="button" className={button("ghost", "w-fit")} onClick={() => { setFg(bg); setBg(fg); }}><ArrowUpDown aria-hidden="true" />Swap colors</button>
        <ColorInput label="Background color" value={bg} onChange={setBg} />
        <div className="mt-1 grid gap-1 rounded-xl bg-surface-2 p-4 text-center" aria-live="polite">
          <span className="text-4xl font-bold tabular-nums">{rounded.toFixed(2)}<span className="text-xl text-muted">:1</span></span>
          <span className={cx("text-sm font-semibold", ratio >= 4.5 ? "text-success" : ratio >= 3 ? "text-ink" : "text-danger")}>{verdict}</span>
        </div>
        <ul className="grid gap-1">{checks.map((c) => <li key={c.level + c.target} className="flex min-h-9 items-center justify-between gap-2 text-sm">
          <span><strong>{c.level}</strong> {c.target} <span className="text-muted">≥ {c.min}:1</span></span>
          <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold", c.pass ? "bg-success-soft text-success" : "bg-danger-soft text-danger")}>{c.pass ? <Check className="size-3.5" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}{c.pass ? "Pass" : "Fail"}</span>
        </li>)}</ul>
        <p className="border-t border-line pt-3 text-sm"><strong>APCA</strong> <span className="tabular-nums">Lc {Math.round(lc * 10) / 10}</span> · <span className="text-muted">{apcaLevel(lc)}</span></p>
        <p className={subtle}>WCAG 2 ratios round down, so 4.49:1 fails. APCA is the newer draft measure for WCAG 3, which accounts for dark mode better.</p>
      </div>
    </Panel>
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Preview" />
        <div className="grid gap-4 p-6 sm:p-8" style={{ background: css(bg), color: css(fg) }}>
          <p className="text-3xl leading-tight font-bold">Large heading text</p>
          <p className="text-lg">Large text is 24px, or 18.66px bold, and needs 3:1.</p>
          <p className="text-[15px] leading-relaxed">Body text at 15px needs at least 4.5:1 to pass AA. Readable contrast helps everyone in bright sunlight, on dim screens, and people with low vision.</p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex min-h-11 items-center rounded-lg px-4 font-semibold" style={{ background: css(fg), color: css(bg) }}>Button</span>
            <span className="inline-flex min-h-11 items-center rounded-lg border-2 px-4 font-semibold" style={{ borderColor: css(fg) }}>Outline button</span>
            <Check className="size-6" aria-label="Icon" />
          </div>
          <p className="text-xs">Small caption · 12px</p>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Closest colors that pass" />
        <div className="grid gap-2 p-4 sm:grid-cols-3">
          {([["Text for AA", aa, (c: Rgba) => setFg(c), bg, "text"], ["Text for AAA", aaa, (c: Rgba) => setFg(c), bg, "text"], ["Background for AA", bgAa, (c: Rgba) => setBg(c), fg, "bg"]] as const).map(([label, color, apply, other, role]) => color
            ? <button key={label} type="button" onClick={() => apply(color)} className="grid min-h-20 gap-1 rounded-xl border border-line p-3 text-left hover:border-brand"
              style={role === "text" ? { background: css(other), color: css(color) } : { background: css(color), color: css(other) }}>
              <span className="text-sm font-bold">{label}</span><span className="font-mono text-xs">{toHex(color)} · {contrastRatio(role === "text" ? color : other, role === "text" ? other : color).toFixed(2)}:1</span>
            </button>
            : <div key={label} className="grid min-h-20 content-center rounded-xl border border-dashed border-line p-3 text-sm text-muted">{label}: not reachable by changing lightness alone.</div>)}
        </div>
        <p className={subtle + " px-4 pb-4"}>Suggestions keep the hue and saturation and change only lightness, so they stay close to your brand color. Click one to use it.</p>
      </Panel>
    </div>
  </div>;
}
