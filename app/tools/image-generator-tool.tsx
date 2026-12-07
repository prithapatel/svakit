"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dices, Download, Plus, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { hex } from "@/lib/image-effects";
import { cssPattern, farthestCorner, gradientCss, layersCss, linearLine, meshCss, noiseField, placeholderFont, placeholderSvg, randomMesh, svgDataUrl, svgTile } from "@/lib/image-generators";
import type { CssPatternKind, Gradient, MeshPoint, SvgPatternKind } from "@/lib/image-generators";
import { Alert, ColorField, Field, Panel, PanelHeader, RangeField, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { downloadBlob, downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-generator" }>["slug"];
type Format = "image/png" | "image/jpeg" | "image/webp";
type Size = { width: number; height: number };

const sizes: Record<Slug, [string, number, number][]> = {
  "background-generator": [["Desktop", 1920, 1080], ["4K", 3840, 2160], ["Square", 1080, 1080], ["Phone", 1170, 2532], ["Banner", 1500, 500]],
  "mesh-gradient-generator": [["Desktop", 1920, 1080], ["4K", 3840, 2160], ["Square", 1080, 1080], ["Phone", 1170, 2532]],
  "css-pattern-generator": [["Tile preview", 800, 600], ["Desktop", 1920, 1080], ["Square", 1080, 1080]],
  "pattern-generator": [["Tile preview", 800, 600], ["Desktop", 1920, 1080], ["Square", 1080, 1080]],
  "noise-texture-generator": [["256 tile", 256, 256], ["512 tile", 512, 512], ["1024", 1024, 1024], ["Desktop", 1920, 1080]],
  "placeholder-image": [["Hero 1200 × 600", 1200, 600], ["Card 600 × 400", 600, 400], ["Square 400", 400, 400], ["Avatar 128", 128, 128], ["Video 1280 × 720", 1280, 720]],
};
const gradientPresets: [string, Gradient][] = [
  ["Sunset", { type: "linear", angle: 135, stops: [{ color: "#ff7e5f", at: 0 }, { color: "#feb47b", at: 100 }] }],
  ["Ocean", { type: "linear", angle: 160, stops: [{ color: "#0f2027", at: 0 }, { color: "#2c5364", at: 50 }, { color: "#4ca1af", at: 100 }] }],
  ["Aurora", { type: "linear", angle: 120, stops: [{ color: "#00c6fb", at: 0 }, { color: "#7f5af0", at: 55 }, { color: "#f72585", at: 100 }] }],
  ["Lime", { type: "linear", angle: 90, stops: [{ color: "#d4fc79", at: 0 }, { color: "#96e6a1", at: 100 }] }],
  ["Glow", { type: "radial", angle: 0, x: 50, y: 40, stops: [{ color: "#fde68a", at: 0 }, { color: "#f97316", at: 45 }, { color: "#7c2d12", at: 100 }] }],
  ["Spectrum", { type: "conic", angle: 0, stops: [{ color: "#ef4444", at: 0 }, { color: "#eab308", at: 25 }, { color: "#22c55e", at: 50 }, { color: "#3b82f6", at: 75 }, { color: "#ef4444", at: 100 }] }],
  ["Night", { type: "linear", angle: 180, stops: [{ color: "#0f172a", at: 0 }, { color: "#312e81", at: 100 }] }],
];
const meshPalettes: [string, string[], string][] = [
  ["Candy", ["#ff9a9e", "#fad0c4", "#a18cd1", "#fbc2eb", "#8fd3f4"], "#ffecd2"],
  ["Lagoon", ["#00c9ff", "#92fe9d", "#4facfe", "#43e97b"], "#0b3d5c"],
  ["Ember", ["#f83600", "#f9d423", "#ff4e50", "#fc913a"], "#2b0a0a"],
  ["Dusk", ["#7f5af0", "#2cb67d", "#ff8906", "#e53170"], "#16161a"],
];
const cssKinds: [CssPatternKind, string][] = [["diagonal", "Diagonal"], ["horizontal", "Lines"], ["vertical", "Columns"], ["grid", "Grid"], ["dots", "Dots"], ["polka", "Polka"], ["checks", "Checks"], ["zigzag", "Zigzag"], ["cross", "Plus grid"]];
const svgKinds: [SvgPatternKind, string][] = [["plus", "Plus"], ["triangles", "Triangles"], ["hexagons", "Hexagons"], ["waves", "Waves"], ["diamonds", "Diamonds"], ["circles", "Circles"], ["crosshatch", "Crosshatch"]];
const rgba = (color: string, alpha: number) => { const [r, g, b] = hex(color); return `rgba(${r}, ${g}, ${b}, ${alpha})`; };

function paintGradient(c: CanvasRenderingContext2D, g: Gradient, { width, height }: Size) {
  const x = ((g.x ?? 50) / 100) * width, y = ((g.y ?? 50) / 100) * height;
  let fill: CanvasGradient;
  if (g.type === "linear") { const l = linearLine(g.angle, width, height); fill = c.createLinearGradient(l.x0, l.y0, l.x1, l.y1); }
  else if (g.type === "radial") fill = c.createRadialGradient(x, y, 0, x, y, farthestCorner(x, y, width, height));
  // CSS conic gradients start at 12 o'clock; canvas starts at 3 o'clock.
  else fill = c.createConicGradient(((g.angle - 90) * Math.PI) / 180, x, y);
  for (const stop of [...g.stops].sort((a, b) => a.at - b.at)) fill.addColorStop(Math.min(1, Math.max(0, stop.at / 100)), stop.color);
  c.fillStyle = fill; c.fillRect(0, 0, width, height);
}

/** Paints one tile of a CSS pattern, the same geometry as the CSS from `cssPattern`. */
function cssTile(kind: CssPatternKind, fg: string, bg: string, size: number, line: number) {
  const s = Math.max(2, Math.round(size)), l = Math.max(1, Math.round(line)), h = s / 2;
  const tile = document.createElement("canvas"); tile.width = tile.height = s;
  const c = tile.getContext("2d")!;
  c.fillStyle = bg; c.fillRect(0, 0, s, s); c.fillStyle = fg;
  const dot = (cx: number, cy: number) => { for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) { c.beginPath(); c.arc(cx + dx, cy + dy, l, 0, Math.PI * 2); c.fill(); } };
  const tri = (points: number[][], dx: number) => { for (const shift of [dx, dx + s]) { c.beginPath(); points.forEach(([px, py], i) => i ? c.lineTo(px + shift, py) : c.moveTo(px + shift, py)); c.fill(); } };
  switch (kind) {
    case "horizontal": c.fillRect(0, 0, s, l); break;
    case "vertical": c.fillRect(0, 0, l, s); break;
    case "grid": c.fillRect(0, 0, s, l); c.fillRect(0, 0, l, s); break;
    case "dots": dot(h, h); break;
    case "polka": dot(h, h); dot(0, 0); break;
    case "checks": c.fillRect(h, 0, h, h); c.fillRect(0, h, h, h); break;
    case "cross": c.fillRect(0, h - l / 2, s, l); c.fillRect(h - l / 2, 0, l, s); break;
    case "zigzag":
      tri([[0, 0], [h, 0], [0, h]], -h); tri([[s, 0], [h, 0], [s, h]], -h);
      tri([[s, s], [h, s], [s, h]], 0); tri([[0, s], [h, s], [0, h]], 0); break;
    case "diagonal": return null; // drawn across the whole canvas instead
  }
  return tile;
}

function paintCssPattern(c: CanvasRenderingContext2D, kind: CssPatternKind, fg: string, bg: string, size: number, line: number, area: Size) {
  const tile = cssTile(kind, fg, bg, size, line);
  if (tile) { c.fillStyle = c.createPattern(tile, "repeat")!; c.fillRect(0, 0, area.width, area.height); return; }
  // Diagonal stripes: bands of `line` px every `size` px, running top-left to bottom-right like the CSS.
  c.fillStyle = bg; c.fillRect(0, 0, area.width, area.height);
  c.save(); c.translate(area.width / 2, area.height / 2); c.rotate(Math.PI / 4); c.fillStyle = fg;
  const reach = Math.hypot(area.width, area.height);
  for (let y = -reach; y < reach; y += Math.max(2, size)) c.fillRect(-reach, y, reach * 2, Math.max(1, line));
  c.restore();
}

function paintMesh(c: CanvasRenderingContext2D, points: MeshPoint[], background: string, { width, height }: Size) {
  c.fillStyle = background; c.fillRect(0, 0, width, height);
  for (const point of points) {
    // CSS "ellipse farthest-corner": radii proportional to the farthest sides, scaled by √2.
    const x = (point.x / 100) * width, y = (point.y / 100) * height, rx = Math.max(x, width - x) * Math.SQRT2, ry = Math.max(y, height - y) * Math.SQRT2;
    c.save(); c.translate(x, y); c.scale(1, ry / Math.max(1, rx));
    const fill = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    fill.addColorStop(0, point.color); fill.addColorStop(Math.min(1, point.size / 100), rgba(point.color, 0));
    c.fillStyle = fill; c.fillRect(-rx, -rx, rx * 2, rx * 2); c.restore();
  }
}

const loadSvg = (svg: string) => new Promise<HTMLImageElement>((resolve, reject) => { const image = new window.Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = svgDataUrl(svg); });

export function ImageGeneratorTool({ tool }: { tool: Extract<Tool, { kind: "image-generator" }> }) {
  const slug = tool.slug as Slug;
  const [size, setSize] = useState<Size>({ width: sizes[slug][0][1], height: sizes[slug][0][2] });
  const [format, setFormat] = useState<Format>(slug === "noise-texture-generator" || slug === "pattern-generator" || slug === "css-pattern-generator" ? "image/png" : "image/jpeg");
  const [gradient, setGradient] = useState<Gradient>(gradientPresets[2][1]);
  const [grain, setGrain] = useState(0);
  const [fg, setFg] = useState(slug === "placeholder-image" ? "#6b7280" : "#6366f1");
  const [bg, setBg] = useState(slug === "placeholder-image" ? "#e5e7eb" : "#eef2ff");
  const [cssKind, setCssKind] = useState<CssPatternKind>("diagonal");
  const [svgKind, setSvgKind] = useState<SvgPatternKind>("hexagons");
  const [tileSize, setTileSize] = useState(32);
  const [line, setLine] = useState(slug === "pattern-generator" ? 2 : 8);
  const [palette, setPalette] = useState(0);
  const [seed, setSeed] = useState(7);
  const [mesh, setMesh] = useState<MeshPoint[]>(() => randomMesh(7, meshPalettes[0][1]));
  const [noise, setNoise] = useState({ type: "smooth" as "grain" | "smooth" | "turbulence", scale: 64, octaves: 4, contrast: 100, dark: "#1e1b4b", light: "#c7d2fe" });
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const validSize = size.width >= 1 && size.height >= 1 && size.width <= 8192 && size.height <= 8192;
  const label = text || `${size.width} × ${size.height}`;
  const placeholder = placeholderSvg({ width: size.width, height: size.height, background: bg, color: fg, text: label, fontSize: placeholderFont(size.width, size.height, label) });
  const tile = useMemo(() => svgTile(svgKind, fg, bg, tileSize, line), [svgKind, fg, bg, tileSize, line]);

  /** Draws the design at any size, so the preview and the download come from the same code. */
  const draw = useCallback(async (target: HTMLCanvasElement, area: Size) => {
    target.width = area.width; target.height = area.height;
    const c = target.getContext("2d")!;
    switch (slug) {
      case "background-generator": {
        paintGradient(c, gradient, area);
        if (grain) {
          const field = noiseField(area.width, area.height, { type: "grain", scale: 1, octaves: 1, seed: 3 }), image = c.getImageData(0, 0, area.width, area.height), d = image.data;
          for (let i = 0; i < field.length; i++) { const n = (field[i] - 0.5) * grain * 1.2; d[i * 4] += n; d[i * 4 + 1] += n; d[i * 4 + 2] += n; }
          c.putImageData(image, 0, 0);
        }
        break;
      }
      case "css-pattern-generator": paintCssPattern(c, cssKind, fg, bg, tileSize, line, area); break;
      case "pattern-generator": { const image = await loadSvg(tile.svg); c.fillStyle = c.createPattern(image, "repeat")!; c.fillRect(0, 0, area.width, area.height); break; }
      case "mesh-gradient-generator": paintMesh(c, mesh, meshPalettes[palette][2], area); break;
      case "noise-texture-generator": {
        const field = noiseField(area.width, area.height, { type: noise.type, scale: noise.scale, octaves: noise.octaves, seed }), dark = hex(noise.dark), light = hex(noise.light);
        const image = c.createImageData(area.width, area.height), d = image.data, k = noise.contrast / 100;
        for (let i = 0; i < field.length; i++) {
          const t = Math.min(1, Math.max(0, 0.5 + (field[i] - 0.5) * k * (noise.type === "grain" ? 1 : 2.2)));
          d[i * 4] = dark[0] + (light[0] - dark[0]) * t; d[i * 4 + 1] = dark[1] + (light[1] - dark[1]) * t; d[i * 4 + 2] = dark[2] + (light[2] - dark[2]) * t; d[i * 4 + 3] = 255;
        }
        c.putImageData(image, 0, 0);
        break;
      }
      case "placeholder-image": { const image = await loadSvg(placeholder); c.drawImage(image, 0, 0, area.width, area.height); break; }
    }
  }, [slug, gradient, grain, cssKind, fg, bg, tileSize, line, tile, mesh, palette, noise, seed, placeholder]);
  // The preview is drawn small (under 1200 px) and scaled; tiles and noise use real pixels so patterns look right.
  const previewScale = slug === "noise-texture-generator" || slug.includes("pattern") ? 1 : Math.min(1, 1200 / Math.max(size.width, size.height));
  useEffect(() => {
    if (!canvas.current || !validSize) return;
    let current = true;
    const area = { width: Math.max(1, Math.round(size.width * previewScale)), height: Math.max(1, Math.round(size.height * previewScale)) };
    const timer = setTimeout(() => {
      const scratch = document.createElement("canvas");
      void draw(scratch, area).then(() => {
        if (!current || !canvas.current) return;
        canvas.current.width = area.width; canvas.current.height = area.height;
        canvas.current.getContext("2d")!.drawImage(scratch, 0, 0);
      }).catch(() => setError("The preview could not be drawn."));
    }, 60);
    return () => { current = false; clearTimeout(timer); };
  }, [draw, size, validSize, previewScale]);

  const save = async () => {
    setError("");
    try {
      const out = document.createElement("canvas");
      await draw(out, size);
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, format, 0.92));
      if (!blob) throw new Error("This size is too large for the browser to save.");
      downloadBlob(blob, `${slug.replace(/-generator$/, "")}-${size.width}x${size.height}.${format === "image/jpeg" ? "jpg" : format.split("/")[1]}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The image could not be saved."); }
  };
  const noiseCss = async () => {
    const out = document.createElement("canvas");
    await draw(out, { width: 256, height: 256 });
    return `background-image: url("${out.toDataURL("image/png")}");\nbackground-size: 256px 256px;`;
  };
  const noiseKey = JSON.stringify([noise, seed]);
  const [noiseCache, setNoiseCache] = useState({ key: "", css: "" });
  const noiseSnippet = noiseCache.key === noiseKey ? noiseCache.css : "";
  const css = slug === "background-generator" ? `background: ${gradientCss(gradient)};`
    : slug === "css-pattern-generator" ? layersCss(cssPattern(cssKind, fg, tileSize, line), bg)
    : slug === "mesh-gradient-generator" ? meshCss(mesh, meshPalettes[palette][2])
    : slug === "pattern-generator" ? `background-color: ${bg};\nbackground-image: url("${svgDataUrl(tile.svg)}");\nbackground-size: ${tile.width}px ${tile.height}px;`
    : slug === "placeholder-image" ? `<img src="${svgDataUrl(placeholder)}" width="${size.width}" height="${size.height}" alt="">` : noiseSnippet;
  const cssStyle = slug === "background-generator" ? { background: gradientCss(gradient) }
    : slug === "css-pattern-generator" ? (() => { const layers = cssPattern(cssKind, fg, tileSize, line); return { backgroundColor: bg, backgroundImage: layers.map((l) => l.image).join(","), backgroundSize: layers.map((l) => l.size).join(","), backgroundPosition: layers.map((l) => l.position).join(",") }; })()
    : slug === "mesh-gradient-generator" ? { backgroundColor: meshPalettes[palette][2], backgroundImage: mesh.map((p) => `radial-gradient(at ${p.x}% ${p.y}%, ${p.color} 0px, transparent ${p.size}%)`).join(",") } : null;
  const stops = gradient.stops;
  const setStop = (index: number, change: Partial<Gradient["stops"][number]>) => setGradient({ ...gradient, stops: stops.map((stop, at) => at === index ? { ...stop, ...change } : stop) });

  return <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <div className="max-lg:contents lg:sticky lg:top-4 lg:grid lg:min-w-0 lg:gap-3">
      <Panel className="max-lg:sticky max-lg:top-14 max-lg:z-10">
        <PanelHeader title={"Preview · " + size.width + " × " + size.height + " px"} />
        <div className={cx("grid min-h-64 place-items-center bg-stage p-4", slug.includes("pattern") || slug === "noise-texture-generator" ? "overflow-hidden" : "")}>
          <canvas ref={canvas} role="img" aria-label="Generated image preview" className={cx("h-auto max-h-[34svh] w-auto max-w-full shadow-md lg:max-h-[65svh]", slug.includes("pattern") && "max-h-none w-full max-w-none object-cover object-left-top")} />
        </div>
      </Panel>
      {(css || slug === "noise-texture-generator") && <Panel>
        <PanelHeader title={slug === "placeholder-image" ? "HTML" : "CSS"}>{css && <CopyButton text={css} />}</PanelHeader>
        <div className="grid gap-3 p-4">
          {slug === "noise-texture-generator" && !noiseSnippet && <button type="button" className={button("secondary", "w-fit")} onClick={() => { void noiseCss().then((value) => setNoiseCache({ key: noiseKey, css: value })); }}>Make a 256 px tile as CSS</button>}
          {css && <pre {...scrollRegion("Code")} className="max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{css.length > 2400 ? css.slice(0, 2400) + "…" : css}</pre>}
          {cssStyle && <div className="grid gap-1.5"><span className="text-sm font-semibold">Live CSS check</span><div className="h-24 rounded-xl border border-line" style={cssStyle} aria-label="The CSS above, rendered by your browser" role="img" /></div>}
        </div>
      </Panel>}
    </div>
    <Panel>
      <PanelHeader title="Design" />
      <div className="grid gap-4 p-4">
        {slug === "background-generator" && <>
          <div className="flex flex-wrap gap-1.5">{gradientPresets.map(([name, preset]) => <button key={name} type="button" title={name} aria-label={name} onClick={() => setGradient(preset)}
            className="h-10 w-14 rounded-lg border border-line shadow-sm" style={{ background: gradientCss(preset) }} />)}</div>
          <Segmented label="Type" value={gradient.type} options={[["linear", "Linear"], ["radial", "Radial"], ["conic", "Conic"]]} onChange={(type) => setGradient({ ...gradient, type })} />
          {gradient.type !== "radial" && <RangeField label="Angle" value={gradient.angle} min={0} max={360} unit="°" onChange={(angle) => setGradient({ ...gradient, angle })} />}
          {gradient.type !== "linear" && <div className="grid grid-cols-2 gap-3">
            <RangeField label="Center X" value={gradient.x ?? 50} min={0} max={100} unit="%" onChange={(x) => setGradient({ ...gradient, x })} />
            <RangeField label="Center Y" value={gradient.y ?? 50} min={0} max={100} unit="%" onChange={(y) => setGradient({ ...gradient, y })} />
          </div>}
          <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-semibold">Colors</legend>
            {stops.map((stop, index) => <div key={index} className="flex items-center gap-2">
              <input type="color" aria-label={"Color " + (index + 1)} value={stop.color} onChange={(event) => setStop(index, { color: event.target.value })} className="size-10 shrink-0 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" />
              <input type="range" className="range min-w-0 flex-1" aria-label={"Position of color " + (index + 1)} min={0} max={100} value={stop.at} style={{ "--fill": stop.at + "%" } as React.CSSProperties} onChange={(event) => setStop(index, { at: Number(event.target.value) })} />
              <span className="w-10 text-right text-xs tabular-nums text-muted">{stop.at}%</span>
              <button type="button" aria-label={"Remove color " + (index + 1)} disabled={stops.length <= 2} className="grid size-10 place-items-center rounded-lg text-muted hover:enabled:text-danger disabled:opacity-30" onClick={() => setGradient({ ...gradient, stops: stops.filter((_, at) => at !== index) })}><Trash2 className="size-4" /></button>
            </div>)}
            {stops.length < 6 && <button type="button" className={cx(linkButton, "w-fit")} onClick={() => setGradient({ ...gradient, stops: [...stops, { color: "#ffffff", at: 100 }] })}><Plus aria-hidden="true" />Add color</button>}
          </fieldset>
          <RangeField label="Grain" value={grain} min={0} max={60} unit="" onChange={setGrain} />
          {grain > 0 && <p className={subtle}>Grain is in the image only; CSS gradients can’t include it.</p>}
        </>}
        {slug === "css-pattern-generator" && <Field label="Pattern"><select value={cssKind} onChange={(event) => setCssKind(event.target.value as CssPatternKind)}>{cssKinds.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>}
        {slug === "pattern-generator" && <Field label="Pattern"><select value={svgKind} onChange={(event) => setSvgKind(event.target.value as SvgPatternKind)}>{svgKinds.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>}
        {(slug === "css-pattern-generator" || slug === "pattern-generator") && <>
          <RangeField label="Tile size" value={tileSize} min={8} max={160} unit=" px" onChange={setTileSize} />
          {(slug === "pattern-generator" || !["checks", "zigzag"].includes(cssKind)) && <RangeField label={slug === "pattern-generator" ? "Line width" : cssKind === "dots" || cssKind === "polka" ? "Dot radius" : "Line width"} value={line} min={1} max={Math.max(2, Math.floor(tileSize / 2))} unit=" px" onChange={setLine} />}
        </>}
        {slug === "mesh-gradient-generator" && <>
          <div className="flex flex-wrap gap-1.5">{meshPalettes.map(([name, colors, base], index) => <button key={name} type="button" aria-pressed={palette === index} onClick={() => { setPalette(index); setMesh(randomMesh(seed, colors)); }}
            className={cx("flex h-10 items-center gap-1 rounded-lg border px-2 text-xs font-semibold", palette === index ? "border-brand" : "border-line")}><span className="h-5 w-8 rounded" style={{ background: `linear-gradient(90deg, ${colors.join(",")})`, outline: `2px solid ${base}` }} />{name}</button>)}</div>
          <button type="button" className={button("secondary")} onClick={() => { const next = seed + 1; setSeed(next); setMesh(randomMesh(next, meshPalettes[palette][1])); }}><Dices aria-hidden="true" />Shuffle</button>
          <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-semibold">Color spots</legend>
            {mesh.map((point, index) => <div key={index} className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
              <input type="color" aria-label={"Spot " + (index + 1) + " color"} value={point.color} onChange={(event) => setMesh(mesh.map((p, at) => at === index ? { ...p, color: event.target.value } : p))} className="size-10 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" />
              <input type="range" className="range" aria-label={"Spot " + (index + 1) + " horizontal position"} min={0} max={100} value={point.x} style={{ "--fill": point.x + "%" } as React.CSSProperties} onChange={(event) => setMesh(mesh.map((p, at) => at === index ? { ...p, x: Number(event.target.value) } : p))} />
              <input type="range" className="range" aria-label={"Spot " + (index + 1) + " vertical position"} min={0} max={100} value={point.y} style={{ "--fill": point.y + "%" } as React.CSSProperties} onChange={(event) => setMesh(mesh.map((p, at) => at === index ? { ...p, y: Number(event.target.value) } : p))} />
            </div>)}
            <p className="text-xs text-muted">Sliders: left–right, then top–bottom position.</p>
          </fieldset>
        </>}
        {slug === "noise-texture-generator" && <>
          <Segmented label="Type" value={noise.type} options={[["grain", "Grain"], ["smooth", "Clouds"], ["turbulence", "Marble"]]} onChange={(type) => setNoise({ ...noise, type })} />
          {noise.type !== "grain" && <>
            <RangeField label="Scale" value={noise.scale} min={4} max={256} unit=" px" onChange={(scale) => setNoise({ ...noise, scale })} />
            <RangeField label="Detail" value={noise.octaves} min={1} max={8} unit="" onChange={(octaves) => setNoise({ ...noise, octaves })} />
          </>}
          <RangeField label="Contrast" value={noise.contrast} min={10} max={200} unit="%" onChange={(contrast) => setNoise({ ...noise, contrast })} />
          <div className="flex flex-wrap gap-3"><ColorField label="Dark" value={noise.dark} onChange={(dark) => setNoise({ ...noise, dark })} /><ColorField label="Light" value={noise.light} onChange={(light) => setNoise({ ...noise, light })} /></div>
          <button type="button" className={button("secondary")} onClick={() => setSeed(seed + 1)}><Dices aria-hidden="true" />New random seed</button>
          <p className={subtle}>Textures tile seamlessly, so they repeat without visible edges.</p>
        </>}
        {slug === "placeholder-image" && <Field label="Text" hint="Leave empty to show the size."><input type="text" value={text} placeholder={`${size.width} × ${size.height}`} onChange={(event) => setText(event.target.value)} /></Field>}
        {(slug.includes("pattern") || slug === "placeholder-image") && <div className="flex flex-wrap gap-3">
          <ColorField label={slug === "placeholder-image" ? "Text" : "Pattern"} value={fg} onChange={setFg} />
          <ColorField label="Background" value={bg} onChange={setBg} />
        </div>}
        <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-semibold">Image size</legend>
          <div className="flex flex-wrap gap-1.5">{sizes[slug].map(([name, w, h]) => <button key={name} type="button" aria-pressed={size.width === w && size.height === h} onClick={() => setSize({ width: w, height: h })}
            className={button(size.width === w && size.height === h ? "primary" : "secondary")}>{name}</button>)}</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Width"><input type="number" min={1} max={8192} value={size.width || ""} onChange={(event) => setSize({ ...size, width: Math.round(event.target.valueAsNumber) || 0 })} /></Field>
            <Field label="Height"><input type="number" min={1} max={8192} value={size.height || ""} onChange={(event) => setSize({ ...size, height: Math.round(event.target.valueAsNumber) || 0 })} /></Field>
          </div>
          {!validSize && <p className="text-sm text-danger">Use 1 to 8,192 pixels.</p>}
        </fieldset>
        <Segmented label="Save as" value={format} options={[["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]]} onChange={setFormat} />
        <button type="button" className={button("primary")} disabled={!validSize} onClick={() => { void save(); }}><Download aria-hidden="true" />Download {format === "image/jpeg" ? "JPEG" : format.split("/")[1].toUpperCase()}</button>
        {(slug === "pattern-generator" || slug === "placeholder-image") && <button type="button" className={button("secondary")} onClick={() => downloadText(slug === "pattern-generator" ? tile.svg : placeholder, "image/svg+xml", slug === "pattern-generator" ? `pattern-${svgKind}.svg` : `placeholder-${size.width}x${size.height}.svg`)}><Download aria-hidden="true" />Download SVG{slug === "pattern-generator" ? " tile" : ""}</button>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
