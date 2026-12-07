"use client";

import { useState, useSyncExternalStore } from "react";
import { ArrowLeftRight, FileUp, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { axisNames, browserBrotli, featureName, fontFaceCss, FontError, parseFont, toggleable, weightName, type FontInfo } from "@/lib/design/font";
import { Alert, Field, Panel, PanelHeader, RangeField, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";

const isFont = (file: File) => /^font\//.test(file.type) || /\.(ttf|otf|woff2?)$/i.test(file.name);
type Loaded = { id: number; file: string; family: string; info: FontInfo | null; error: string; ok: boolean };

let counter = 0;
/** Registers a font with the page under a private family name, and reads its tables. */
async function loadFont(file: File): Promise<Loaded> {
  const id = ++counter, family = `svakit-font-${id}`, buffer = await file.arrayBuffer();
  let ok = false, error = "", info: FontInfo | null = null;
  try { const face = new FontFace(family, buffer); await face.load(); document.fonts.add(face); ok = true; }
  catch { error = "The browser couldn’t load this font, so it can’t be previewed."; }
  try { info = await parseFont(buffer, browserBrotli); }
  catch (cause) { if (!error) error = cause instanceof FontError ? cause.message : "The font details couldn’t be read."; }
  return { id, file: file.name, family, info, error, ok };
}

function useFonts(slug: Tool["slug"]) {
  const [fonts, setFonts] = useState<Loaded[]>([]);
  const [busy, setBusy] = useState(false);
  const intake = useFileIntake({ slug, accept: ".ttf,.otf,.woff,.woff2", allows: isFont, multiple: true, onFiles: (files) => {
    setBusy(true);
    void Promise.all(files.filter(isFont).slice(0, 12).map(loadFont)).then((loaded) => { setFonts((current) => [...current, ...loaded]); setBusy(false); });
  } });
  return { fonts, setFonts, intake, busy };
}

const fontLabel = (f: Loaded) => f.info?.names["Full name"] ?? f.info?.names.Family ?? f.file;

// ---------------- Font preview ----------------
const samples: Record<string, string> = {
  Pangram: "The quick brown fox jumps over the lazy dog",
  Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz",
  Numbers: "0123456789 ½ ¾ $€£¥ % & @ # (){}[] !?",
  Paragraph: "Typography is the craft of arranging type to make written language legible, readable, and appealing when displayed. Good type disappears; you notice the words, not the letters.",
};

export function FontInspectorTool({ tool }: { tool: Tool }) {
  const { fonts, setFonts, intake, busy } = useFonts(tool.slug);
  const [active, setActive] = useState(0);
  if (!fonts.length) return <FileDrop tool={tool} intake={intake} title={busy ? "Opening…" : "Open font files"} formats="TTF, OTF, WOFF, or WOFF2. Fonts load into this page only and are never installed." action="Choose fonts" />;
  const index = Math.min(active, fonts.length - 1);
  return <div className="grid gap-3" {...intake.dropTarget}>
    {intake.input}
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Open fonts">
      {fonts.map((f, i) => <span key={f.id} className={cx("inline-flex min-h-10 items-center rounded-lg border pl-3", i === index ? "border-brand bg-surface" : "border-line bg-surface-2")}>
        <button type="button" aria-pressed={i === index} onClick={() => setActive(i)} className="max-w-52 truncate text-sm font-semibold">{fontLabel(f)}</button>
        <button type="button" aria-label={"Close " + fontLabel(f)} onClick={() => { setFonts(fonts.filter((x) => x.id !== f.id)); setActive(Math.max(0, i <= index ? index - 1 : index)); }} className="grid size-10 place-items-center text-muted hover:text-danger"><X className="size-4" /></button>
      </span>)}
      <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />{busy ? "Opening…" : "Add fonts"}</button>
    </div>
    <FontView key={fonts[index].id} font={fonts[index]} />
  </div>;
}

function FontView({ font }: { font: Loaded }) {
  const info = font.info;
  const [sample, setSample] = useState(info?.names["Sample text"] ?? samples.Pangram);
  const [size, setSize] = useState(56);
  const [lineHeight, setLineHeight] = useState(13);
  const [axes, setAxes] = useState<Record<string, number>>(() => Object.fromEntries((info?.axes ?? []).map((a) => [a.tag, a.default])));
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [glyph, setGlyph] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const variation = Object.entries(axes).map(([t, v]) => `"${t}" ${v}`).join(", ");
  const featureSettings = Object.entries(features).filter(([, on]) => on).map(([t]) => `"${t}" 1`).join(", ");
  const style = { fontFamily: `"${font.family}", system-ui`, fontVariationSettings: variation || undefined, fontFeatureSettings: featureSettings || undefined };
  const points = info?.codePoints.filter((c) => c > 32 && !(c >= 0x7f && c < 0xa0)) ?? [];
  const shown = showAll ? points.slice(0, 6000) : points.slice(0, 480);
  const css = info ? fontFaceCss(info.names["Typographic family"] ?? info.names.Family ?? "My Font", font.file, info) : "";
  const metrics: [string, string][] = info ? [
    ["Format", `${info.format}${info.format.startsWith("WOFF") ? ` (${info.flavor} outlines)` : ""}${info.collection ? ", first font of a collection" : ""}`],
    ["Weight", `${info.weight} · ${weightName(info.weight)}${info.axes.find((a) => a.tag === "wght") ? " (variable)" : ""}`],
    ["Style", `${info.italic ? "Italic" : "Upright"}${info.monospace ? " · Monospaced" : ""}`],
    ["Glyphs", info.glyphs.toLocaleString()], ["Characters", info.codePoints.length.toLocaleString()], ["Units per em", String(info.unitsPerEm)],
    ["Ascender / descender", `${info.ascender} / ${info.descender}, gap ${info.lineGap}`],
    ...(info.capHeight ? [["Cap height / x-height", `${info.capHeight} / ${info.xHeight}`] as [string, string]] : []),
    ["Embedding", info.embedding],
  ] : [];
  const names = info ? Object.entries(info.names).filter(([k]) => k !== "Sample text") : [];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      {font.error && <Alert>{font.error}</Alert>}
      {font.ok && <Panel>
        <PanelHeader title="Preview" />
        <div className="grid gap-3 border-b border-line p-4">
          <div className="flex flex-wrap gap-1.5">{Object.entries(samples).map(([name, text]) => <button key={name} type="button" aria-pressed={sample === text} onClick={() => setSample(text)} className={button(sample === text ? "primary" : "secondary")}>{name}</button>)}</div>
          <Field label="Text"><textarea rows={2} value={sample} onChange={(event) => setSample(event.target.value)} className="w-full" /></Field>
          <div className="grid gap-2 sm:grid-cols-2">
            <RangeField label="Size" value={size} min={8} max={160} unit="px" onChange={setSize} />
            <RangeField label="Line height" value={lineHeight} min={8} max={25} unit="" format={(v) => (v / 10).toFixed(1)} onChange={setLineHeight} />
          </div>
          {info && info.axes.length > 0 && <div className="grid gap-2 sm:grid-cols-2">{info.axes.map((a) => <RangeField key={a.tag} label={a.name || axisNames[a.tag] || a.tag} value={axes[a.tag]} min={a.min} max={a.max} step={a.max - a.min > 20 ? 1 : 0.1} unit="" onChange={(value) => setAxes({ ...axes, [a.tag]: value })} />)}</div>}
          {info && info.instances.length > 0 && <div className="flex flex-wrap gap-1.5">{info.instances.map((inst) => <button key={inst.name} type="button" className={button("secondary")} onClick={() => setAxes({ ...axes, ...inst.coords })}>{inst.name}</button>)}</div>}
          {info && info.features.some(toggleable) && <fieldset><legend className="mb-1.5 text-sm font-semibold">OpenType features</legend><div className="flex flex-wrap gap-x-4">
            {info.features.filter(toggleable).map((t) => <label key={t} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={!!features[t]} onChange={(event) => setFeatures({ ...features, [t]: event.target.checked })} />{featureName(t)} <code className="text-xs text-muted">{t}</code></label>)}
          </div></fieldset>}
        </div>
        <p className="min-h-32 p-5 break-words whitespace-pre-wrap" style={{ ...style, fontSize: size, lineHeight: lineHeight / 10 }}>{sample}</p>
      </Panel>}
      {font.ok && <Panel>
        <PanelHeader title="Waterfall" />
        <div className="grid gap-1 overflow-hidden p-4">{[12, 14, 16, 20, 24, 32, 48, 64].map((s) => <div key={s} className="flex items-baseline gap-3"><span className="w-10 shrink-0 text-right text-xs text-muted tabular-nums">{s}</span><span className="truncate" style={{ ...style, fontSize: s }}>{sample.split("\n")[0]}</span></div>)}</div>
      </Panel>}
      {font.ok && points.length > 0 && <Panel>
        <PanelHeader title={`Characters (${points.length.toLocaleString()})`}>{glyph !== null && <CopyButton text={String.fromCodePoint(glyph)} label="Copy character" />}</PanelHeader>
        {glyph !== null && <div className="flex items-center gap-4 border-b border-line p-4">
          <span className="grid size-28 shrink-0 place-items-center rounded-xl bg-surface-2 text-6xl" style={style}>{String.fromCodePoint(glyph)}</span>
          <dl className="grid gap-1 text-sm"><div><dt className="inline text-muted">Code point </dt><dd className="inline font-mono">U+{glyph.toString(16).toUpperCase().padStart(4, "0")}</dd></div><div><dt className="inline text-muted">HTML </dt><dd className="inline font-mono">&amp;#{glyph};</dd></div><div><dt className="inline text-muted">CSS </dt><dd className="inline font-mono">\{glyph.toString(16)}</dd></div></dl>
        </div>}
        <div className="grid max-h-[28rem] grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-px overflow-auto bg-line p-px">
          {shown.map((c) => <button key={c} type="button" title={"U+" + c.toString(16).toUpperCase().padStart(4, "0")} aria-label={"U+" + c.toString(16).toUpperCase().padStart(4, "0")} aria-pressed={glyph === c} onClick={() => setGlyph(c)}
            className={cx("grid aspect-square place-items-center text-xl", glyph === c ? "bg-brand text-brand-ink" : "bg-surface hover:bg-surface-2")} style={style}>{String.fromCodePoint(c)}</button>)}
        </div>
        {points.length > shown.length && <div className="border-t border-line p-2"><button type="button" className={linkButton} onClick={() => setShowAll(true)}>Show {showAll ? "the first 6,000" : `all ${points.length.toLocaleString()}`}</button></div>}
      </Panel>}
    </div>
    {info && <div className="grid gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title="Details" />
        <dl className="grid divide-y divide-line text-sm">
          {[...names, ...metrics].map(([k, v]) => <div key={k} className="grid gap-0.5 px-4 py-2"><dt className="text-xs font-semibold text-muted">{k}</dt><dd className="[overflow-wrap:anywhere]">{/^https?:\/\//.test(v) ? <a href={v} target="_blank" rel="noreferrer noopener" className="text-brand underline dark:text-accent">{v}</a> : v}</dd></div>)}
          {info.axes.length > 0 && <div className="grid gap-0.5 px-4 py-2"><dt className="text-xs font-semibold text-muted">Variable axes</dt><dd>{info.axes.map((a) => `${a.name} (${a.tag}) ${a.min}–${a.max}, default ${a.default}`).join("; ")}</dd></div>}
          {info.features.length > 0 && <div className="grid gap-0.5 px-4 py-2"><dt className="text-xs font-semibold text-muted">Features</dt><dd className="font-mono text-xs">{info.features.join(" ")}</dd></div>}
        </dl>
      </Panel>
      <Panel>
        <PanelHeader title="@font-face"><CopyButton text={css} /></PanelHeader>
        <pre {...scrollRegion("@font-face CSS")} className="overflow-auto p-4 font-mono text-xs leading-relaxed">{css}</pre>
        <p className={subtle + " border-t border-line px-4 py-2"}>Point the url() at where you host the file. Check the license before using a font on a website.</p>
      </Panel>
    </div>}
  </div>;
}

// ---------------- Font pairing ----------------
const stacks: { id: string; name: string; css: string; probe?: string }[] = [
  { id: "inter", name: "Inter (included)", css: "var(--font-ui), system-ui, sans-serif" },
  { id: "system", name: "System UI", css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  { id: "helvetica", name: "Helvetica / Arial", css: "'Helvetica Neue', Helvetica, Arial, sans-serif", probe: "Arial" },
  { id: "avenir", name: "Avenir / Futura", css: "Avenir, 'Avenir Next', Futura, 'Century Gothic', sans-serif", probe: "Avenir" },
  { id: "gill", name: "Gill Sans / Optima", css: "'Gill Sans', 'Gill Sans MT', Optima, Calibri, sans-serif", probe: "Gill Sans" },
  { id: "verdana", name: "Verdana / Tahoma", css: "Verdana, Tahoma, Geneva, sans-serif", probe: "Verdana" },
  { id: "georgia", name: "Georgia", css: "Georgia, 'Times New Roman', serif", probe: "Georgia" },
  { id: "palatino", name: "Palatino / Book Antiqua", css: "Palatino, 'Palatino Linotype', 'Book Antiqua', serif", probe: "Palatino" },
  { id: "garamond", name: "Garamond / Baskerville", css: "Garamond, Baskerville, 'Baskerville Old Face', 'Times New Roman', serif", probe: "Garamond" },
  { id: "times", name: "Times", css: "'Times New Roman', Times, serif", probe: "Times New Roman" },
  { id: "didot", name: "Didot / Bodoni", css: "Didot, 'Bodoni 72', 'Bodoni MT', serif", probe: "Didot" },
  { id: "rockwell", name: "Rockwell / slab", css: "Rockwell, 'Roboto Slab', 'Courier New', serif", probe: "Rockwell" },
  { id: "mono", name: "Monospace", css: "ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace" },
  { id: "courier", name: "Courier", css: "'Courier New', Courier, monospace", probe: "Courier New" },
];
const pairPresets: [string, string, string][] = [["Editorial", "didot", "georgia"], ["Modern", "inter", "inter"], ["Classic", "garamond", "helvetica"], ["Friendly", "avenir", "verdana"], ["Technical", "mono", "system"], ["Bookish", "palatino", "palatino"]];

const noop = () => () => undefined;
const noneMissing = new Set<string>();
let missingCache: Set<string> | null = null;
/** Stack ids whose main font isn't installed (measured once per page). */
function missingFonts() {
  missingCache ??= new Set(stacks.filter((s) => s.probe && !installed(s.probe)).map((s) => s.id));
  return missingCache;
}
/** True if a named font is installed: text measures differently than in the fallback fonts. */
function installed(name: string) {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return true;
  const text = "mmmmmmmmmmlli1WQ@#";
  return ["monospace", "serif", "sans-serif"].some((fallback) => {
    c.font = `72px ${fallback}`; const base = c.measureText(text).width;
    c.font = `72px "${name}", ${fallback}`; return c.measureText(text).width !== base;
  });
}

export function FontPairingTool({ tool }: { tool: Tool }) {
  const { fonts, intake, busy } = useFonts(tool.slug);
  const missing = useSyncExternalStore(noop, missingFonts, () => noneMissing);
  // null: the default, which depends on what's installed (Didot ships with macOS only).
  const [chosenHeading, setHeading] = useState<string | null>(null);
  const heading = chosenHeading ?? (!missing.has("didot") ? "didot" : !missing.has("palatino") ? "palatino" : "georgia");
  const [body, setBody] = useState("georgia");
  const [weight, setWeight] = useState(7);
  const [bodySize, setBodySize] = useState(17);
  const [scale, setScale] = useState(24);
  const [leading, setLeading] = useState(16);
  const options = [...stacks.map((s) => ({ id: s.id, name: s.name + (missing.has(s.id) ? " (not installed, uses a fallback)" : ""), css: s.css })),
    ...fonts.filter((f) => f.ok).map((f) => ({ id: "file-" + f.id, name: "Your font: " + fontLabel(f), css: `"${f.family}", system-ui` }))];
  const find = (id: string) => options.find((o) => o.id === id) ?? options[0];
  const h = find(heading), b = find(body);
  const exportFamily = (o: typeof h) => o.id.startsWith("file-") ? `"${fontLabel(fonts.find((f) => "file-" + f.id === o.id)!)}", ${o.id === h.id ? "serif" : "sans-serif"}` : o.css.replace("var(--font-ui), ", "Inter, ");
  const css = `h1, h2, h3 {\n  font-family: ${exportFamily(h)};\n  font-weight: ${weight * 100};\n  line-height: 1.1;\n}\n\nh1 { font-size: ${scale / 10}em; }\nh2 { font-size: ${Math.round((scale / 10) * 0.62 * 100) / 100}em; }\n\nbody {\n  font-family: ${exportFamily(b)};\n  font-size: ${bodySize}px;\n  line-height: ${leading / 10};\n}`;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start" {...intake.dropTarget}>
    {intake.input}
    <div className="grid min-w-0 gap-3 max-lg:contents">
      <Panel>
        <article className="mx-auto grid max-w-[40rem] gap-4 px-5 py-8 sm:px-8" style={{ fontFamily: b.css, fontSize: bodySize, lineHeight: leading / 10 }}>
          <p className="text-[0.75em] font-semibold tracking-[0.14em] text-muted uppercase" style={{ fontFamily: h.css }}>Field notes · Issue 07</p>
          <h1 className="text-balance" style={{ fontFamily: h.css, fontWeight: weight * 100, fontSize: `${scale / 10}em`, lineHeight: 1.1 }}>The quiet craft of making useful things</h1>
          <p className="text-[1.15em] text-muted">Good tools get out of the way. They respect your time, keep your work private, and do one job well.</p>
          <h2 style={{ fontFamily: h.css, fontWeight: weight * 100, fontSize: `${(scale / 10) * 0.62}em`, lineHeight: 1.15 }}>Everything, locally</h2>
          <p>When a tool runs on your own device, there is nothing to upload and nothing to wait for. Files open <em>instantly</em>, results appear as you type, and <strong>nothing leaves your computer</strong>.</p>
          <blockquote className="border-l-4 border-brand pl-4 text-[1.1em] italic" style={{ fontFamily: h.css }}>“Simplicity is not the absence of features, but the absence of friction.”</blockquote>
          <p>Pair a distinctive heading face with a calm body face. Contrast in style, harmony in proportion: similar x-heights and widths make the pair feel planned.</p>
        </article>
      </Panel>
      <Panel className="max-lg:order-last">
        <PanelHeader title="CSS"><CopyButton text={css} /></PanelHeader>
        <pre {...scrollRegion("CSS")} className="overflow-auto p-4 font-mono text-xs leading-relaxed">{css}</pre>
        <p className={subtle + " border-t border-line px-4 py-2"}>System font stacks list several fonts so each device uses the closest one it has. For an exact match everywhere, host the fonts with @font-face.</p>
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Fonts" />
      <div className="grid gap-3 p-4">
        <fieldset className="grid gap-1.5"><legend className="mb-1.5 text-sm font-semibold">Presets</legend>
          <div className="flex flex-wrap gap-1.5">{pairPresets.map(([name, hh, bb]) => <button key={name} type="button" aria-pressed={heading === hh && body === bb} onClick={() => { setHeading(hh); setBody(bb); }} className={button(heading === hh && body === bb ? "primary" : "secondary")}>{name}</button>)}</div>
        </fieldset>
        <Field label="Heading font"><select value={h.id} onChange={(event) => setHeading(event.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <button type="button" className={button("ghost", "w-fit")} onClick={() => { setHeading(b.id); setBody(h.id); }}><ArrowLeftRight aria-hidden="true" />Swap</button>
        <Field label="Body font"><select value={b.id} onChange={(event) => setBody(event.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <button type="button" className={button("secondary")} onClick={intake.pick}><FileUp aria-hidden="true" />{busy ? "Opening…" : "Load font files"}</button>
        <RangeField label="Heading weight" value={weight * 100} min={300} max={900} step={100} unit="" onChange={(v) => setWeight(Math.round(v / 100))} />
        <RangeField label="Body size" value={bodySize} min={13} max={24} unit="px" onChange={setBodySize} />
        <RangeField label="Heading scale" value={scale} min={15} max={40} unit="" format={(v) => `${v / 10}×`} onChange={setScale} />
        <RangeField label="Line height" value={leading} min={12} max={22} unit="" format={(v) => (v / 10).toFixed(1)} onChange={setLeading} />
      </div>
    </Panel>
  </div>;
}
