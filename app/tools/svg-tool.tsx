"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, FileUp, Minus, Plus, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { byteLength, defaultOptimize, inspectSvg, optimizeSvg, svgToBase64, svgToDataUrl, svgToJsx, SvgError, type OptimizeOptions, type SvgReport } from "@/lib/design/svg";
import { Alert, Field, Panel, PanelHeader, RangeField, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton, editorClasses } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "svg" }>["slug"];

const sample = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with a vector editor -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="240" height="240" viewBox="0 0 240 240" version="1.1" id="svg8">
  <title>Sunny hill</title>
  <metadata id="metadata5"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description about="sample"/></rdf:RDF></metadata>
  <defs id="defs2">
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style="stop-color:#7dd3fc;stop-opacity:1"/>
      <stop offset="1" style="stop-color:#e0f2fe;stop-opacity:1"/>
    </linearGradient>
  </defs>
  <g id="layer1">
    <rect id="rect10" x="0.000000" y="0.000000" width="240.000000" height="240.000000" rx="32.000000" fill="url(#sky)"/>
    <circle id="sun" cx="170.00000" cy="70.000000" r="28.000000" fill="#fbbf24" stroke="#f59e0b" stroke-width="4.0000000"/>
    <path id="hill-back" d="M 0.0000000,170.00000 C 40.000000,130.00000 90.000000,130.00000 130.00000,165.00000 C 170.00000,140.00000 210.00000,140.00000 240.00000,160.00000 L 240.00000,240.00000 L 0.0000000,240.00000 Z" fill="#4ade80"/>
    <path id="hill-front" d="M 0.0000000,200.00000 C 60.000000,170.00000 140.00000,175.00000 240.00000,205.00000 L 240.00000,240.00000 L 0.0000000,240.00000 Z" fill="#16a34a"/>
  </g>
</svg>`;

const isSvg = (file: File) => file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
const kb = (bytes: number) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 2 : 1)} KB`;

async function gzipSize(text: string) {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}
function useGzip(text: string) {
  const [size, setSize] = useState<{ text: string; bytes: number | null }>({ text: "", bytes: null });
  useEffect(() => { let live = true; void gzipSize(text).then((bytes) => { if (live) setSize({ text, bytes }); }); return () => { live = false; }; }, [text]);
  return size.text === text ? size.bytes : null;
}

/** Shows SVG as an image, so any script inside it never runs. */
function useSvgUrl(svg: string) {
  const url = useMemo(() => svg ? URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })) : "", [svg]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

async function svgToPng(svg: string, width: number, height: number) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("This size is too large to save.")), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

export function SvgTool({ tool }: { tool: Tool & { slug: Slug } }) {
  const [source, setSource] = useState("");
  const [name, setName] = useState("image");
  const [paste, setPaste] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: ".svg,image/svg+xml", allows: isSvg, onFiles: ([file]) => { setName(file.name.replace(/\.svg$/i, "")); void file.text().then(setSource); } });
  const parsed = useMemo(() => {
    if (!source) return null;
    try { return { report: inspectSvg(source), error: "" }; } catch (cause) { return { report: null, error: cause instanceof SvgError ? cause.message : "This SVG couldn’t be read." }; }
  }, [source]);
  if (!source) return <FileDrop tool={tool} intake={intake} title="Open an SVG" formats="Drop an .svg file, or paste SVG markup below." action="Choose SVG">
    <div className="mt-3 grid w-full gap-2 text-left">
      <label htmlFor="svg-paste" className="text-sm font-semibold">SVG markup</label>
      <textarea id="svg-paste" rows={4} value={paste} onChange={(event) => setPaste(event.target.value)} placeholder={'<svg xmlns="http://www.w3.org/2000/svg" …>'} className="w-full font-mono text-xs" spellCheck={false} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button("secondary")} disabled={!paste.trim()} onClick={() => { setName("pasted"); setSource(paste.trim()); }}>Open markup</button>
        <button type="button" className={linkButton} onClick={() => { setName("sunny-hill"); setSource(sample); }}>Try a sample</button>
      </div>
    </div>
  </FileDrop>;
  const close = <button type="button" className={button("ghost")} onClick={() => { setSource(""); setPaste(""); }}><X aria-hidden="true" />Close</button>;
  const open = <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Open another</button>;
  const header = <div {...intake.dropTarget} className="flex flex-wrap items-center justify-between gap-2">
    {intake.input}
    <p className="min-w-0 truncate font-semibold">{name}.svg <span className="font-normal text-muted">· {kb(byteLength(source))}</span></p>
    <div className="flex gap-1">{open}{close}</div>
  </div>;
  return <div className="grid gap-3">
    {header}
    {parsed?.error && <Alert>{parsed.error}</Alert>}
    {tool.slug === "svg-tools" && <Viewer source={source} setSource={setSource} report={parsed?.report ?? null} name={name} />}
    {tool.slug === "svg-inspector" && parsed?.report && <Inspector source={source} report={parsed.report} />}
    {tool.slug === "svg-optimizer" && !parsed?.error && <Optimizer source={source} name={name} />}
  </div>;
}

// ---------------- Viewer ----------------
const backgrounds = { checker: "Checker", light: "White", dark: "Dark" } as const;

function Viewer({ source, setSource, report, name }: { source: string; setSource: (svg: string) => void; report: SvgReport | null; name: string }) {
  const url = useSvgUrl(report ? source : "");
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [bg, setBg] = useState<keyof typeof backgrounds>("checker");
  const [scale, setScale] = useState(2);
  const [error, setError] = useState("");
  const w = report?.renderWidth ?? 300, h = report?.renderHeight ?? 150;
  const savePng = async () => {
    setError("");
    try { downloadBlob(await svgToPng(source, w * scale, h * scale), `${name}-${Math.round(w * scale)}x${Math.round(h * scale)}.png`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The PNG couldn’t be made."); }
  };
  const steps = [0.25, 0.5, 1, 2, 4, 8];
  const current = zoom === "fit" ? 1 : zoom;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title={report ? `${Math.round(w * 100) / 100} × ${Math.round(h * 100) / 100}${report.viewBox ? ` · viewBox ${report.viewBox.join(" ")}` : ""}` : "Preview"}>
          <button type="button" className={button("ghost")} aria-label="Zoom out" onClick={() => setZoom(steps.filter((s) => s < current).pop() ?? steps[0])}><Minus aria-hidden="true" /></button>
          <button type="button" className={button("ghost", "min-w-16")} onClick={() => setZoom(zoom === "fit" ? 1 : "fit")}>{zoom === "fit" ? "Fit" : `${current * 100}%`}</button>
          <button type="button" className={button("ghost")} aria-label="Zoom in" onClick={() => setZoom(steps.find((s) => s > current) ?? steps[steps.length - 1])}><Plus aria-hidden="true" /></button>
        </PanelHeader>
        <div className={cx("flex h-[clamp(18rem,55svh,36rem)] overflow-auto p-4", bg === "checker" ? "checkerboard" : bg === "dark" ? "bg-[#1a1d23]" : "bg-white")}>
          {/* An <img>, so scripts inside the SVG never run. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          {url && <img src={url} alt="SVG preview" className="m-auto max-w-none" style={zoom === "fit" ? { maxWidth: "100%", maxHeight: "100%", width: w, height: "auto" } : { width: w * zoom, height: h * zoom }} />}
        </div>
        <div className="border-t border-line px-4 py-2"><Segmented label="Background" value={bg} options={Object.entries(backgrounds) as [keyof typeof backgrounds, string][]} onChange={setBg} /></div>
      </Panel>
      <Panel>
        <PanelHeader as="div" title={<label htmlFor="svg-code">Markup</label>}><CopyButton text={source} /></PanelHeader>
        <textarea id="svg-code" className={editorClasses({ height: "h-[clamp(12rem,32svh,24rem)]", font: "font-mono text-xs" })} spellCheck={false} value={source} onChange={(event) => setSource(event.target.value)} />
        <p className={subtle + " border-t border-line px-4 py-2"}>Edit the markup to update the preview.</p>
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Save and copy" />
      <div className="grid gap-3 p-4">
        <RangeField label="PNG scale" value={scale} min={1} max={8} unit="×" onChange={setScale} />
        <p className={subtle}>{Math.round(w * scale)} × {Math.round(h * scale)} px</p>
        <button type="button" className={button("primary")} disabled={!report} onClick={() => { void savePng(); }}><Download aria-hidden="true" />Download PNG</button>
        <button type="button" className={button("secondary")} onClick={() => downloadText(source, "image/svg+xml", `${name}.svg`)}><Download aria-hidden="true" />Download SVG</button>
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-1 border-t border-line pt-3">
          {[["Data URI", svgToDataUrl(source)], ["Base64 data URI", svgToBase64(source)], ["CSS background", `background-image: url("${svgToDataUrl(source)}");`], ["React JSX", svgToJsx(source)]].map(([label, text]) => <div key={label} className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">{label} <span className="font-normal text-muted">· {kb(byteLength(text))}</span></span><CopyButton text={text} label="Copy" ariaLabel={"Copy " + label} />
          </div>)}
        </div>
        {report?.warnings.some((w) => w.includes("script")) && <p className="flex gap-2 text-sm text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />This SVG contains script. The preview shows it as an image, so the script doesn’t run here.</p>}
      </div>
    </Panel>
  </div>;
}

// ---------------- Inspector ----------------
function Inspector({ source, report }: { source: string; report: SvgReport }) {
  const url = useSvgUrl(source);
  const gz = useGzip(source);
  const facts: [string, string][] = [
    ["Size", report.width || report.height ? `${report.width ?? "auto"} × ${report.height ?? "auto"}` : "Not set (scales to its container)"],
    ["viewBox", report.viewBox?.join(" ") ?? "None"],
    ["Renders at", `${Math.round(report.renderWidth * 100) / 100} × ${Math.round(report.renderHeight * 100) / 100} px`],
    ["File size", kb(byteLength(source)) + (gz !== null ? ` · ${kb(gz)} gzipped` : "")],
    ["Elements", `${report.total} in total, nested ${report.depth} deep`],
    ["Path commands", String(report.pathCommands)],
    ["Title", report.title || "None"],
    ["Description", report.description || "None"],
    ["Styles", report.hasStyle ? "Has a <style> block" : "Attributes and inline styles only"],
    ["Animation", report.animated ? "Animated" : "Static"],
  ];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start">
    <div className="grid gap-3 lg:sticky lg:top-4">
      <Panel><div className="checkerboard flex h-64 items-center justify-center p-4">{/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
        {url && <img src={url} alt="SVG preview" className="max-h-full max-w-full" style={{ width: report.renderWidth }} />}</div></Panel>
      {report.warnings.length > 0 && <Panel>
        <PanelHeader title={`Warnings (${report.warnings.length})`} />
        <ul className="grid gap-2 p-4 text-sm">{report.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />{w}</li>)}</ul>
      </Panel>}
    </div>
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Overview" />
        <dl className="grid grid-cols-[minmax(0,1fr)] divide-y divide-line sm:grid-cols-2 sm:divide-y-0">
          {facts.map(([k, v]) => <div key={k} className="grid gap-0.5 px-4 py-2.5 sm:border-b sm:border-line"><dt className="text-xs font-semibold text-muted uppercase">{k}</dt><dd className="text-sm [overflow-wrap:anywhere]">{v}</dd></div>)}
        </dl>
      </Panel>
      <Panel>
        <PanelHeader title={`Colors (${report.colors.length})`}><CopyButton text={report.colors.map((c) => c.hex).join("\n") || null} label="Copy all" /></PanelHeader>
        {report.colors.length ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 p-4">
          {report.colors.map((c) => <li key={c.hex} className="flex items-center gap-2 rounded-lg border border-line p-1.5 pr-1">
            <span aria-hidden="true" className="size-8 shrink-0 rounded-md border border-line" style={{ background: c.hex }} />
            <span className="min-w-0 flex-1"><span className="block font-mono text-xs">{c.hex}</span><span className="text-xs text-muted">{c.uses}×</span></span>
            <CopyButton text={c.hex} label="" ariaLabel={"Copy " + c.hex} />
          </li>)}
        </ul> : <p className={subtle + " p-4"}>No fill, stroke, or stop colors found. It may use currentColor or inherit its color.</p>}
      </Panel>
      <Panel>
        <PanelHeader title="Elements" />
        <div className="flex flex-wrap gap-1.5 p-4">{report.elements.map((e) => <span key={e.tag} className="rounded-md bg-surface-2 px-2 py-1 font-mono text-xs">&lt;{e.tag}&gt; <strong>{e.count}</strong></span>)}</div>
      </Panel>
      {(report.ids.length > 0 || report.classes.length > 0 || report.fonts.length > 0 || report.images.length > 0) && <Panel>
        <PanelHeader title="Names, fonts, and images" />
        <dl className="grid gap-3 p-4 text-sm">
          {report.ids.length > 0 && <div><dt className="font-semibold">IDs ({report.ids.length})</dt><dd className="mt-1 font-mono text-xs text-muted [overflow-wrap:anywhere]">{report.ids.join(", ")}</dd></div>}
          {report.classes.length > 0 && <div><dt className="font-semibold">Classes ({report.classes.length})</dt><dd className="mt-1 font-mono text-xs text-muted [overflow-wrap:anywhere]">{report.classes.join(", ")}</dd></div>}
          {report.fonts.length > 0 && <div><dt className="font-semibold">Fonts</dt><dd className="mt-1 text-muted">{report.fonts.join(", ")}. Text in an SVG uses these fonts only if they’re installed or embedded; convert text to paths for a reliable look.</dd></div>}
          {report.images.length > 0 && <div><dt className="font-semibold">Images ({report.images.length})</dt><dd className="mt-1 grid gap-0.5 font-mono text-xs text-muted">{report.images.map((img, i) => <span key={i} className="[overflow-wrap:anywhere]">{img.embedded ? `Embedded, ${kb(img.bytes)}` : img.href}</span>)}</dd></div>}
        </dl>
      </Panel>}
    </div>
  </div>;
}

// ---------------- Optimizer ----------------
function Optimizer({ source, name }: { source: string; name: string }) {
  const [options, setOptions] = useState<OptimizeOptions>(defaultOptimize);
  const [result, setResult] = useState<{ key: string; svg: string; error: string } | null>(null);
  const key = JSON.stringify([source, options]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      optimizeSvg(source, options).then((svg) => { if (live) setResult({ key, svg, error: "" }); }, (cause: unknown) => { if (live) setResult({ key, svg: "", error: cause instanceof Error ? cause.message : "SVGO couldn’t optimize this file." }); });
    }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [key, source, options]);
  const ready = result?.key === key ? result : null;
  const optimized = ready?.svg ?? "";
  const before = byteLength(source), after = optimized ? byteLength(optimized) : 0;
  const gzBefore = useGzip(source), gzAfter = useGzip(optimized);
  const beforeUrl = useSvgUrl(source), afterUrl = useSvgUrl(optimized);
  const set = (change: Partial<OptimizeOptions>) => setOptions({ ...options, ...change });
  const saved = before && after ? (1 - after / before) * 100 : 0;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="Before and after">
          {optimized && <span className={cx("rounded-md px-2 py-0.5 text-sm font-bold", saved > 0 ? "bg-success-soft text-success" : "bg-surface-2")}>{saved > 0 ? `${saved.toFixed(1)}% smaller` : "No savings"}</span>}
        </PanelHeader>
        <div className="grid grid-cols-2 divide-x divide-line">
          {[["Original", beforeUrl, before, gzBefore], ["Optimized", afterUrl, after, gzAfter]].map(([label, url, bytes, gz]) => <figure key={label as string} className="grid min-w-0 content-start">
            <div className="checkerboard flex h-[clamp(10rem,30svh,18rem)] items-center justify-center p-3">{/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              {url ? <img src={url as string} alt={`${label} SVG`} className="max-h-full max-w-full" /> : <span className={subtle}>Optimizing…</span>}</div>
            <figcaption className="grid gap-0.5 border-t border-line px-3 py-2 text-sm"><strong>{label as string}</strong><span className="text-muted tabular-nums">{bytes ? kb(bytes as number) : "—"}{gz !== null && bytes ? ` · ${kb(gz as number)} gzipped` : ""}</span></figcaption>
          </figure>)}
        </div>
      </Panel>
      {ready?.error && <Alert>{ready.error}</Alert>}
      <Panel>
        <PanelHeader title="Optimized markup"><CopyButton text={optimized || null} /></PanelHeader>
        <pre {...scrollRegion("Optimized markup")} className="max-h-72 overflow-auto p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{optimized || "…"}</pre>
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Options" />
      <div className="grid gap-3 p-4">
        <RangeField label="Number precision" value={options.precision} min={0} max={8} unit=" digits" onChange={(precision) => set({ precision })} />
        <p className={subtle}>Fewer digits make smaller files; go up if curves start to wobble.</p>
        {([["multipass", "Repeat until nothing more shrinks"], ["keepViewBox", "Keep the viewBox (needed for scaling)"], ["removeDimensions", "Remove width and height (fill the container)"], ["keepIds", "Keep IDs (for CSS or scripts that use them)"], ["keepTitle", "Keep the title and description (accessibility)"]] as const).map(([k, label]) => <label key={k} className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
          <input type="checkbox" checked={options[k]} onChange={(event) => set({ [k]: event.target.checked })} />{label}
        </label>)}
        <Field label="Prefix IDs" hint="Avoids clashes when several SVGs share a page."><input type="text" value={options.prefixIds} maxLength={24} placeholder="e.g. logo" onChange={(event) => set({ prefixIds: event.target.value.replace(/[^\w-]/g, "") })} /></Field>
        <button type="button" className={button("primary")} disabled={!optimized} onClick={() => downloadText(optimized, "image/svg+xml", `${name}.min.svg`)}><Download aria-hidden="true" />Download optimized SVG</button>
        <p className={subtle}>Scripts are always removed. Optimized with SVGO in your browser.</p>
      </div>
    </Panel>
  </div>;
}
