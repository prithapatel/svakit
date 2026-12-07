"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dices, Download, ImagePlus, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { backgrounds, coverCrop, fitText, guides, seeded, sizeById, sizes, textBox, type Background, type Size } from "@/lib/social/image";
import { Alert, button, ColorField, cx, Field, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "social-image" }>["slug"];
const defaults: Record<Slug, { size: string; round?: boolean; empty?: boolean }> = {
  "social-image-maker": { size: "instagram-post" }, "profile-picture-maker": { size: "profile", round: true, empty: true },
  "instagram-post-image": { size: "instagram-post" }, "instagram-story-image": { size: "instagram-story" }, "linkedin-banner-image": { size: "linkedin-banner" },
  "linkedin-post-image": { size: "linkedin-post" }, "x-header-image": { size: "x-header" }, "x-post-image": { size: "x-post" },
  "youtube-banner-image": { size: "youtube-banner" }, "youtube-thumbnail-image": { size: "youtube-thumbnail" }, "og-image-maker": { size: "og" },
};
const palettes: [string, string[]][] = [
  ["Pop", ["#4d6fff", "#ffd84d", "#ff6b5e", "#111111"]], ["Ocean", ["#0b3d91", "#1fb6ff", "#7ef9ff", "#ffffff"]], ["Sunset", ["#ff7e5f", "#feb47b", "#ff4e88", "#2b0a3d"]],
  ["Forest", ["#14532d", "#4ade80", "#bef264", "#f7fee7"]], ["Mono", ["#111111", "#3f3f46", "#a1a1aa", "#fafafa"]], ["Candy", ["#fbcfe8", "#a78bfa", "#67e8f9", "#1e1b4b"]],
];
const fonts: [string, string][] = [["site", "Inter"], ["serif", "Serif"], ["display", "Display (heavy)"], ["mono", "Monospace"], ["rounded", "Rounded"]];
const fontStack = (id: string) => ({
  site: (typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily : "") || "system-ui, sans-serif",
  serif: "Georgia, 'Times New Roman', serif", display: "'Arial Black', Impact, 'Segoe UI Black', system-ui, sans-serif",
  mono: "ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace", rounded: "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, sans-serif",
} as Record<string, string>)[id];

type State = {
  size: string; round: boolean; background: Background; colors: string[]; seed: number;
  headline: string; subtitle: string; align: "left" | "center"; panel: "card" | "dark" | "none"; textScale: number; textColor: string; font: string;
  photoMode: "fill" | "side" | "circle"; focusX: number; focusY: number; zoom: number; dim: number;
};

/** Paints the image. The preview and the download use the same function at different scales. */
function paint(canvas: HTMLCanvasElement, s: State, size: Size, photo: ImageBitmap | null, scale: number) {
  const W = size.width, H = size.height;
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  // Colors are typed by hand too; only complete hex values reach the canvas.
  const valid = (v: string, fallback: string) => /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  const [c1, c2, c3, c4] = s.colors.map((col, i) => valid(col, palettes[0][1][i])), u = Math.min(W, H) / 14, rand = seeded(s.seed + 7);
  if (s.round) { c.beginPath(); c.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, Math.PI * 2); c.clip(); }
  c.fillStyle = c1; c.fillRect(0, 0, W, H);
  const line = (w: number, color: string) => { c.lineWidth = w; c.strokeStyle = color; };
  switch (s.background) {
    case "linear": { const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, c1); g.addColorStop(0.55, c2); g.addColorStop(1, c3); c.fillStyle = g; c.fillRect(0, 0, W, H); break; }
    case "radial": { const g = c.createRadialGradient(W * 0.3, H * 0.3, 0, W * 0.3, H * 0.3, Math.hypot(W, H) * 0.8); g.addColorStop(0, c2); g.addColorStop(0.6, c1); g.addColorStop(1, c4); c.fillStyle = g; c.fillRect(0, 0, W, H); break; }
    case "mesh": for (const color of [c2, c3, c4, c2, c3]) {
      const x = rand() * W, y = rand() * H, r = Math.max(W, H) * (0.35 + rand() * 0.35), g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color + "e6"); g.addColorStop(1, color + "00"); c.fillStyle = g; c.fillRect(0, 0, W, H);
    } break;
    case "noise": {
      const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, c1); g.addColorStop(1, c2); c.fillStyle = g; c.fillRect(0, 0, W, H);
      const tile = document.createElement("canvas"); tile.width = tile.height = 256;
      const t = tile.getContext("2d")!, img = t.createImageData(256, 256);
      for (let i = 0; i < img.data.length; i += 4) { const v = rand() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 34; }
      t.putImageData(img, 0, 0); c.fillStyle = c.createPattern(tile, "repeat")!; c.fillRect(0, 0, W, H); break;
    }
    case "dots": c.fillStyle = c2; for (let y = u / 2; y < H; y += u) for (let x = u / 2; x < W; x += u) { c.beginPath(); c.arc(x, y, u * 0.12, 0, Math.PI * 2); c.fill(); } break;
    case "grid": line(Math.max(1, u * 0.04), c2); c.beginPath(); for (let x = 0; x <= W; x += u) { c.moveTo(x, 0); c.lineTo(x, H); } for (let y = 0; y <= H; y += u) { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); break;
    case "stripes": c.fillStyle = c2; for (let x = 0; x < W; x += u * 2) c.fillRect(x, 0, u, H); break;
    case "diagonal": line(u * 0.25, c2); c.beginPath(); for (let x = -H; x < W + H; x += u) { c.moveTo(x, 0); c.lineTo(x + H, H); } c.stroke(); break;
    case "checks": c.fillStyle = c2; for (let y = 0, r = 0; y < H; y += u, r++) for (let x = (r % 2) * u; x < W; x += u * 2) c.fillRect(x, y, u, u); break;
    case "waves": for (let row = 0, y = u; y < H + u; y += u * 1.2, row++) { line(u * 0.18, row % 2 ? c3 : c2); c.beginPath(); for (let x = 0; x <= W; x += 8) c.lineTo(x, y + Math.sin(x / u * 1.4 + row) * u * 0.35); c.stroke(); } break;
    case "zigzag": line(u * 0.16, c2); for (let y = u; y < H + u; y += u) { c.beginPath(); for (let x = 0, i = 0; x <= W + u; x += u / 2, i++) c.lineTo(x, y + (i % 2 ? u * 0.3 : -u * 0.3)); c.stroke(); } break;
    case "triangles": { const t = u * 1.6; for (let y = 0, r = 0; y < H; y += t, r++) for (let x = -t, i = 0; x < W + t; x += t / 2, i++) {
      c.fillStyle = [c1, c2, c3, c4][Math.floor(rand() * 3)]; c.beginPath();
      if ((i + r) % 2) { c.moveTo(x, y); c.lineTo(x + t, y); c.lineTo(x + t / 2, y + t); } else { c.moveTo(x + t / 2, y); c.lineTo(x + t, y + t); c.lineTo(x, y + t); }
      c.fill();
    } break; }
    case "circles": for (let i = 0; i < 9; i++) { c.fillStyle = [c2, c3, c4][i % 3] + "cc"; c.beginPath(); c.arc(rand() * W, rand() * H, u * (1 + rand() * 4), 0, Math.PI * 2); c.fill(); } break;
  }
  // Photo
  let text = textBox(sizeById(s.size).id, W, H, Math.round(Math.min(W, H) * 0.08));
  if (photo) {
    if (s.photoMode === "fill") {
      const r = coverCrop(photo.width, photo.height, W, H, s.focusX / 100, s.focusY / 100, s.zoom / 100);
      c.drawImage(photo, r.x, r.y, r.width, r.height, 0, 0, W, H);
      if (s.dim) { c.fillStyle = `rgba(0,0,0,${s.dim / 100})`; c.fillRect(0, 0, W, H); }
    } else if (s.photoMode === "side") {
      const half = W >= H ? { x: W / 2, y: 0, width: W / 2, height: H } : { x: 0, y: H / 2, width: W, height: H / 2 };
      const r = coverCrop(photo.width, photo.height, half.width, half.height, s.focusX / 100, s.focusY / 100, s.zoom / 100);
      c.drawImage(photo, r.x, r.y, r.width, r.height, half.x, half.y, half.width, half.height);
      text = W >= H ? { ...text, width: Math.min(text.width, W / 2 - text.x * 1.5) } : { ...text, height: Math.min(text.height, H / 2 - text.y * 1.5) };
    } else {
      const d = Math.min(W, H) * (sizeById(s.size).id === "profile" ? 1 : 0.42), cx = W >= H ? W - d / 2 - text.x / 2 : W / 2, cy = W >= H ? H / 2 : H - d / 2 - text.x / 2;
      const r = coverCrop(photo.width, photo.height, d, d, s.focusX / 100, s.focusY / 100, s.zoom / 100);
      c.save(); c.beginPath(); c.arc(cx, cy, d / 2, 0, Math.PI * 2); c.clip(); c.drawImage(photo, r.x, r.y, r.width, r.height, cx - d / 2, cy - d / 2, d, d); c.restore();
      if (d < Math.min(W, H)) text = W >= H ? { ...text, width: Math.min(text.width, cx - d / 2 - text.x * 1.4) } : { ...text, height: Math.min(text.height, cy - d / 2 - text.y) };
    }
  }
  // Text
  const headline = s.headline.trim(), subtitle = s.subtitle.trim();
  if (headline || subtitle) {
    const family = fontStack(s.font), weight = s.font === "display" ? 900 : 800;
    const measureAt = (px: number, w = weight) => { c.font = `${w} ${px}px ${family}`; return (str: string) => c.measureText(str).width; };
    const panelPad = s.panel === "none" ? 0 : Math.min(W, H) * 0.045;
    const inner = { width: Math.max(40, text.width - panelPad * 2), height: Math.max(40, text.height - panelPad * 2) };
    const max = Math.min(W, H) * 0.13 * (s.textScale / 100);
    const head = headline ? fitText(headline, { width: inner.width, height: inner.height * (subtitle ? 0.72 : 1) }, max, 12, 1.12, (px) => measureAt(px)) : { size: 0, lines: [] };
    const subSize = Math.max(12, Math.round((head.size || max) * 0.42));
    const sub = subtitle ? { size: subSize, lines: fitText(subtitle, { width: inner.width, height: inner.height * 0.3 }, subSize, 10, 1.3, (px) => measureAt(px, 500)).lines } : { size: 0, lines: [] };
    const gap = head.lines.length && sub.lines.length ? head.size * 0.45 : 0;
    const blockH = head.lines.length * head.size * 1.12 + gap + sub.lines.length * sub.size * 1.3;
    const blockW = Math.max(...head.lines.map(measureAt(head.size || 12)), ...sub.lines.map(measureAt(sub.size || 12, 500)), 1);
    const centered = s.align === "center";
    const top = text.y + (text.height - blockH) / 2;
    const left = centered ? text.x + (text.width - blockW) / 2 : text.x + panelPad;
    if (s.panel !== "none") {
      const px = (centered ? left : text.x + panelPad) - panelPad, py = top - panelPad;
      c.save();
      if (s.panel === "card") { c.shadowColor = "rgba(0,0,0,0.18)"; c.shadowBlur = panelPad; c.shadowOffsetY = panelPad * 0.3; }
      c.fillStyle = s.panel === "card" ? "rgba(255,255,255,0.94)" : "rgba(0,0,0,0.6)";
      c.beginPath(); c.roundRect(px, py, blockW + panelPad * 2, blockH + panelPad * 2, panelPad * 0.6); c.fill(); c.restore();
    }
    const ink = valid(s.textColor, "#111111");
    c.fillStyle = s.panel === "dark" && ink.toLowerCase() === "#111111" ? "#ffffff" : ink;
    c.textBaseline = "top"; c.textAlign = centered ? "center" : "left";
    const x = centered ? text.x + text.width / 2 : left;
    let y = top;
    c.font = `${weight} ${head.size}px ${family}`;
    for (const l of head.lines) { c.fillText(l, x, y + head.size * 0.06); y += head.size * 1.12; }
    y += gap;
    c.font = `500 ${sub.size}px ${family}`; c.globalAlpha = 0.85;
    for (const l of sub.lines) { c.fillText(l, x, y); y += sub.size * 1.3; }
    c.globalAlpha = 1;
  }
}

export function SocialImageTool({ tool }: { tool: Tool & { slug: Slug } }) {
  const d = defaults[tool.slug];
  const [s, setS] = useState<State>({
    size: d.size, round: !!d.round, background: "mesh", colors: palettes[0][1], seed: 3,
    headline: d.empty ? "" : "Everything you need. Right in your browser.", subtitle: d.empty ? "" : "Svakit",
    align: d.size === "profile" ? "center" : "left", panel: d.size === "profile" ? "none" : "card", textScale: d.size === "profile" ? 220 : 100, textColor: d.size === "profile" ? "#ffffff" : "#111111", font: "site",
    photoMode: d.size === "profile" ? "circle" : "fill", focusX: 50, focusY: 50, zoom: 100, dim: 0,
  });
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [showGuides, setShowGuides] = useState(true);
  const [format, setFormat] = useState<"image/png" | "image/jpeg" | "image/webp">("image/png");
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = sizeById(s.size);
  const set = (change: Partial<State>) => setS((current) => ({ ...current, ...change }));
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*", allows: (f) => f.type.startsWith("image/"), onFiles: ([file]) => {
    setError("");
    createImageBitmap(file).then((bitmap) => { setPhoto(bitmap); set({ panel: "card", focusX: 50, focusY: 50, zoom: 100 }); }, () => setError("This image couldn’t be opened. Try a PNG, JPEG, or WebP."));
  } });
  useEffect(() => {
    if (!canvas.current) return;
    // The preview is drawn at up to 1200 px wide; the download is full size.
    const preview = Math.min(1, 1200 / size.width);
    const draw = () => { if (canvas.current) paint(canvas.current, s, size, photo, preview * Math.min(2, window.devicePixelRatio || 1)); };
    draw();
    void document.fonts.ready.then(draw);
  }, [s, size, photo]);
  const lines = useMemo(() => guides(size.id, size.width, size.height), [size]);
  const save = () => {
    const out = document.createElement("canvas");
    paint(out, s, size, photo, 1);
    const type = s.round ? "image/png" : format;
    out.toBlob((blob) => blob ? downloadBlob(blob, `${size.id}-${size.width}x${size.height}.${type === "image/jpeg" ? "jpg" : type.split("/")[1]}`) : setError("The image couldn’t be saved."), type, 0.92);
  };
  const guidesVisible = showGuides && lines.length > 0 && !(size.id === "profile" && s.round);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel {...intake.dropTarget}>
      {intake.input}
      <PanelHeader title={`${size.name} · ${size.width} × ${size.height}`}>
        {lines.length > 0 && !(size.id === "profile" && s.round) && <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={showGuides} onChange={(event) => setShowGuides(event.target.checked)} />Safe areas</label>}
        <button type="button" className={button("primary")} onClick={save}><Download aria-hidden="true" />Download {s.round ? "PNG" : format === "image/jpeg" ? "JPG" : format === "image/webp" ? "WebP" : format.split("/")[1].toUpperCase()}</button>
      </PanelHeader>
      <div className="checkerboard grid place-items-center p-3 sm:p-5">
        <div className="relative max-w-full" style={{ aspectRatio: `${size.width} / ${size.height}`, width: `min(100%, calc(62svh * ${size.width / size.height}))` }}>
          <canvas ref={canvas} role="img" aria-label={`Preview: ${s.headline || "image"}`} className={cx("block size-full shadow-lg", s.round ? "rounded-full" : "rounded-sm")} />
          {guidesVisible && <svg viewBox={`0 0 ${size.width} ${size.height}`} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
            {lines.map((g, i) => g.kind === "circle"
              ? <ellipse key={i} cx={g.rect.x + g.rect.width / 2} cy={g.rect.y + g.rect.height / 2} rx={g.rect.width / 2} ry={g.rect.height / 2} fill="rgb(0 0 0 / 0.25)" stroke="#fff" strokeWidth={Math.max(2, size.width / 400)} strokeDasharray="12 8" />
              : <rect key={i} x={g.rect.x} y={g.rect.y} width={g.rect.width} height={g.rect.height} fill={g.kind === "covered" ? "rgb(0 0 0 / 0.3)" : "none"} stroke="#fff" strokeWidth={Math.max(2, size.width / 400)} strokeDasharray="14 10" />)}
          </svg>}
        </div>
      </div>
      <p className={subtle + " border-t border-line px-4 py-2"}>{guidesVisible ? `Dashed areas aren’t exported: ${[...new Set(lines.map((g) => g.label))].join(", ").toLowerCase()}. Text stays inside the safe area. ` : ""}Drop a photo anywhere here to add it.</p>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Design" />
      <div className="grid gap-3 p-4">
        <Field label="Size"><select value={s.size} onChange={(event) => set({ size: event.target.value, round: event.target.value === "profile" ? s.round : false })}>{sizes.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.width} × {x.height}</option>)}</select></Field>
        {size.width === size.height && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={s.round} onChange={(event) => set({ round: event.target.checked })} />Round (circle, transparent PNG)</label>}
        <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="mb-1 text-sm font-bold">Photo</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button("secondary")} onClick={intake.pick}><ImagePlus aria-hidden="true" />{photo ? "Change photo" : "Add photo"}</button>
            {photo && <button type="button" className={button("ghost")} onClick={() => setPhoto(null)}><X aria-hidden="true" />Remove</button>}
          </div>
          {photo && <>
            <Segmented label="Place" value={s.photoMode} options={[["fill", "Fill"], ["side", "Half"], ["circle", "Circle"]]} onChange={(photoMode) => set({ photoMode })} />
            <div className="grid grid-cols-2 gap-2">
              <RangeField label="Left–right" value={s.focusX} min={0} max={100} unit="%" onChange={(focusX) => set({ focusX })} />
              <RangeField label="Up–down" value={s.focusY} min={0} max={100} unit="%" onChange={(focusY) => set({ focusY })} />
            </div>
            <RangeField label="Zoom" value={s.zoom} min={100} max={300} unit="%" onChange={(zoom) => set({ zoom })} />
            {s.photoMode === "fill" && <RangeField label="Darken" value={s.dim} min={0} max={80} unit="%" onChange={(dim) => set({ dim })} />}
          </>}
        </fieldset>
        {error && <Alert>{error}</Alert>}
        <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="mb-1 text-sm font-bold">Background</legend>
          <div className="flex gap-2">
            <Field label="Style" className="min-w-0 flex-1"><select value={s.background} onChange={(event) => set({ background: event.target.value as Background })}>{backgrounds.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
            <button type="button" aria-label="Shuffle the layout" title="Shuffle" className={button("secondary", "self-end")} onClick={() => set({ seed: s.seed + 1 })}><Dices aria-hidden="true" /></button>
          </div>
          <div className="flex flex-wrap gap-1.5">{palettes.map(([name, colors]) => <button key={name} type="button" title={name} aria-label={`${name} colors`} onClick={() => set({ colors })} className="flex h-9 overflow-hidden rounded-lg border border-line">{colors.map((col) => <span key={col} className="w-3.5" style={{ background: col }} />)}</button>)}</div>
          <div className="grid grid-cols-2 gap-2">{s.colors.map((col, i) => <ColorField key={i} label={`Color ${i + 1}`} value={col} onChange={(value) => set({ colors: s.colors.map((x, k) => k === i ? value : x) })} />)}</div>
        </fieldset>
        <fieldset className="grid gap-2 border-t border-line pt-3"><legend className="mb-1 text-sm font-bold">Text</legend>
          <Field label={size.id === "profile" ? "Headline or initials" : "Headline"}><textarea rows={2} value={s.headline} maxLength={200} onChange={(event) => set({ headline: event.target.value })} className="w-full" /></Field>
          <Field label="Subtitle"><input type="text" value={s.subtitle} maxLength={120} onChange={(event) => set({ subtitle: event.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Segmented label="Align" value={s.align} options={[["left", "Left"], ["center", "Center"]]} onChange={(align) => set({ align })} />
            <Field label="Font"><select value={s.font} onChange={(event) => set({ font: event.target.value })}>{fonts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
          </div>
          <Segmented label="Panel" value={s.panel} options={[["card", "Card"], ["dark", "Dark"], ["none", "None"]]} onChange={(panel) => set({ panel })} />
          <RangeField label="Text size" value={s.textScale} min={50} max={300} unit="%" onChange={(textScale) => set({ textScale })} />
          <ColorField label="Text color" value={s.textColor} onChange={(textColor) => set({ textColor })} />
        </fieldset>
        {!s.round && <Segmented label="Save as" value={format} options={[["image/png", "PNG"], ["image/jpeg", "JPG"], ["image/webp", "WebP"]]} onChange={setFormat} />}
      </div>
    </Panel>
  </div>;
}
