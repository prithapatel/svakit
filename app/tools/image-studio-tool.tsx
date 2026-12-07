"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, ImagePlus } from "lucide-react";
import { isImageFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { studioLayout } from "@/lib/image-compose";
import type { FrameKind } from "@/lib/image-compose";
import { Alert, button, ColorField, cx, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-studio" }>["slug"];
type Background = "gradient" | "solid" | "blur" | "none";
type Settings = {
  background: Background; from: string; to: string; angle: number; solid: string;
  frame: FrameKind; theme: "dark" | "light"; url: string; radius: number; padding: number; shadow: number; aspect: number | null; shape: "rect" | "circle";
};
type Preset = { title: string; formats: string; settings: Partial<Settings>; sections: ("background" | "frame" | "layout" | "border" | "corners")[] };

const base: Settings = { background: "gradient", from: "#6366f1", to: "#ec4899", angle: 135, solid: "#f1f5f9", frame: "macos", theme: "dark", url: "example.com", radius: 14, padding: 9, shadow: 55, aspect: null, shape: "rect" };
const studio = (frame: FrameKind, title: string, formats: string): Preset => ({ title, formats, settings: { frame }, sections: ["frame", "background", "layout"] });
const presets: Record<Slug, Preset> = {
  "screenshot-studio": studio("macos", "Drop a screenshot to beautify it", "Add a window or device frame, a gradient background, padding, and a soft shadow."),
  "macos-window-frame": studio("macos", "Drop a screenshot to frame it like a Mac window", "A clean macOS title bar with traffic-light buttons, in light or dark."),
  "windows-window-frame": studio("windows", "Drop a screenshot to frame it like a Windows window", "A Windows-style title bar with minimize, maximize, and close buttons."),
  "browser-mockup": studio("browser", "Drop a screenshot to put it in a browser window", "A browser frame with your own address in the address bar."),
  "phone-mockup": studio("phone", "Drop a screenshot to put it on a phone", "A modern phone frame with rounded corners and a camera cutout."),
  "laptop-mockup": studio("laptop", "Drop a screenshot to put it on a laptop", "A laptop screen and base around your screenshot."),
  "image-border": { title: "Drop an image to add a border", formats: "A solid border or picture-frame mat in any color and width.", settings: { frame: "none", background: "solid", solid: "#ffffff", padding: 6, shadow: 0, radius: 0 }, sections: ["border", "corners"] },
  "rounded-corners": { title: "Drop an image to round its corners", formats: "Rounded corners with transparent edges, saved as PNG.", settings: { frame: "none", background: "none", padding: 0, shadow: 0, radius: 40 }, sections: ["corners"] },
  "circle-crop": { title: "Drop an image to crop it into a circle", formats: "A centered circle with a transparent background, ideal for profile pictures.", settings: { frame: "none", background: "none", padding: 0, shadow: 0, radius: 0, shape: "circle" }, sections: [] },
};
const gradients: [string, string, string][] = [["Dusk", "#6366f1", "#ec4899"], ["Ocean", "#0ea5e9", "#2563eb"], ["Ember", "#f97316", "#dc2626"], ["Mint", "#34d399", "#0d9488"], ["Slate", "#64748b", "#0f172a"], ["Aurora", "#a3e635", "#06b6d4"], ["Peach", "#fecaca", "#fde68a"]];

function draw(canvas: HTMLCanvasElement, image: ImageBitmap, s: Settings, scale: number) {
  const layout = studioLayout(image, { frame: s.frame, padding: s.padding, aspect: s.aspect, shape: s.shape });
  canvas.width = Math.round(layout.canvas.width * scale); canvas.height = Math.round(layout.canvas.height * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.imageSmoothingQuality = "high";
  const { width: W, height: H } = layout.canvas;
  // Background
  if (s.background === "gradient") {
    const a = (s.angle * Math.PI) / 180, r = Math.hypot(W, H) / 2;
    const g = c.createLinearGradient(W / 2 - Math.sin(a) * r, H / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, H / 2 - Math.cos(a) * r);
    g.addColorStop(0, s.from); g.addColorStop(1, s.to);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  } else if (s.background === "solid") { c.fillStyle = s.solid; c.fillRect(0, 0, W, H); }
  else if (s.background === "blur") {
    const cover = Math.max(W / image.width, H / image.height);
    c.save(); c.filter = "blur(" + Math.round(Math.max(W, H) * 0.04) + "px) saturate(1.2)";
    c.drawImage(image, (W - image.width * cover) / 2 - 40, (H - image.height * cover) / 2 - 40, image.width * cover + 80, image.height * cover + 80);
    c.restore(); c.fillStyle = "rgb(0 0 0 / 0.12)"; c.fillRect(0, 0, W, H);
  }
  const f = layout.frame, ct = layout.content, dark = s.theme === "dark";
  const frameRadius = s.frame === "phone" ? Math.round(Math.min(ct.width, ct.height) * 0.12) : s.frame === "none" ? (s.shape === "circle" ? ct.width / 2 : s.radius) : s.frame === "laptop" ? 0 : s.radius;
  // Shadow under the frame
  if (s.shadow > 0) {
    c.save();
    c.shadowColor = "rgb(0 0 0 / " + Math.min(0.6, s.shadow / 140) + ")"; c.shadowBlur = Math.max(f.width, f.height) * (s.shadow / 100) * 0.08; c.shadowOffsetY = c.shadowBlur * 0.35;
    c.fillStyle = dark ? "#1f2937" : "#ffffff";
    c.beginPath();
    if (s.frame === "laptop") c.rect(ct.x - layout.inset.left, f.y, ct.width + layout.inset.left + layout.inset.right, f.height);
    else c.roundRect(f.x, f.y, f.width, f.height, frameRadius);
    c.fill(); c.restore();
  }
  const chrome = dark ? "#1f2937" : "#f3f4f6", line = dark ? "#374151" : "#e5e7eb", ink = dark ? "#d1d5db" : "#4b5563";
  if (s.frame === "macos" || s.frame === "windows" || s.frame === "browser") {
    c.save(); c.beginPath(); c.roundRect(f.x, f.y, f.width, f.height, s.radius); c.clip();
    c.fillStyle = chrome; c.fillRect(f.x, f.y, f.width, layout.inset.top);
    c.fillStyle = line; c.fillRect(f.x, f.y + layout.inset.top - 1, f.width, 1);
    const bar = s.frame === "browser" ? layout.inset.top / 1.9 : layout.inset.top, dot = bar * 0.22;
    if (s.frame !== "windows") ["#ff5f57", "#febc2e", "#28c840"].forEach((color, i) => { c.fillStyle = color; c.beginPath(); c.arc(f.x + bar * 0.6 + i * dot * 3.2, f.y + bar / 2, dot, 0, Math.PI * 2); c.fill(); });
    else {
      c.strokeStyle = ink; c.lineWidth = Math.max(1, bar * 0.04);
      const size = bar * 0.28, y = f.y + bar / 2, right = f.x + f.width - bar * 0.7;
      c.beginPath(); c.moveTo(right - size / 2, y - size / 2); c.lineTo(right + size / 2, y + size / 2); c.moveTo(right + size / 2, y - size / 2); c.lineTo(right - size / 2, y + size / 2); // close
      c.rect(right - bar * 1.6 - size / 2, y - size / 2, size, size); // maximize
      c.moveTo(right - bar * 3.2 - size / 2, y); c.lineTo(right - bar * 3.2 + size / 2, y); // minimize
      c.stroke();
    }
    if (s.frame === "browser") {
      const h = bar * 0.62, y = f.y + bar + (layout.inset.top - bar - h) / 2 - 1;
      c.fillStyle = dark ? "#111827" : "#ffffff"; c.beginPath(); c.roundRect(f.x + bar * 0.5, y, f.width - bar, h, h / 2); c.fill();
      c.fillStyle = ink; c.font = Math.round(h * 0.5) + "px system-ui, sans-serif"; c.textBaseline = "middle";
      c.fillText(s.url, f.x + bar * 0.5 + h * 0.6, y + h / 2, f.width - bar * 2);
    }
    c.drawImage(image, layout.source.x, layout.source.y, layout.source.width, layout.source.height, ct.x, ct.y, ct.width, ct.height);
    c.restore();
  } else if (s.frame === "phone") {
    c.fillStyle = dark ? "#0b0b0f" : "#d4d4d8"; c.beginPath(); c.roundRect(f.x, f.y, f.width, f.height, frameRadius); c.fill();
    c.save(); c.beginPath(); c.roundRect(ct.x, ct.y, ct.width, ct.height, frameRadius - layout.inset.left); c.clip();
    c.drawImage(image, layout.source.x, layout.source.y, layout.source.width, layout.source.height, ct.x, ct.y, ct.width, ct.height); c.restore();
    const short = Math.min(ct.width, ct.height), islandW = short * 0.28, islandH = Math.max(8, short * 0.07);
    c.fillStyle = "#000"; c.beginPath(); c.roundRect(ct.x + (ct.width - islandW) / 2, ct.y + islandH * 0.5, islandW, islandH, islandH / 2); c.fill();
  } else if (s.frame === "laptop") {
    const screen = { x: ct.x - layout.inset.left, y: f.y, w: ct.width + layout.inset.left + layout.inset.right, h: ct.height + layout.inset.top + layout.inset.left };
    c.fillStyle = "#111827"; c.beginPath(); c.roundRect(screen.x, screen.y, screen.w, screen.h, [layout.inset.left * 1.2, layout.inset.left * 1.2, 0, 0]); c.fill();
    c.drawImage(image, layout.source.x, layout.source.y, layout.source.width, layout.source.height, ct.x, ct.y, ct.width, ct.height);
    const baseY = screen.y + screen.h, baseH = f.y + f.height - baseY;
    const g = c.createLinearGradient(0, baseY, 0, baseY + baseH); g.addColorStop(0, dark ? "#9ca3af" : "#e5e7eb"); g.addColorStop(1, dark ? "#4b5563" : "#9ca3af");
    c.fillStyle = g; c.beginPath(); c.roundRect(f.x, baseY, f.width, baseH, [0, 0, baseH / 2, baseH / 2]); c.fill();
    c.fillStyle = dark ? "#374151" : "#9ca3af"; c.beginPath(); c.roundRect(f.x + f.width / 2 - f.width * 0.08, baseY, f.width * 0.16, baseH * 0.35, [0, 0, baseH * 0.3, baseH * 0.3]); c.fill();
  } else {
    c.save(); c.beginPath(); c.roundRect(ct.x, ct.y, ct.width, ct.height, frameRadius); c.clip();
    c.drawImage(image, layout.source.x, layout.source.y, layout.source.width, layout.source.height, ct.x, ct.y, ct.width, ct.height); c.restore();
  }
  return layout.canvas;
}

export function ImageStudioTool({ tool }: { tool: Extract<Tool, { kind: "image-studio" }> }) {
  const slug = tool.slug as Slug;
  const preset = presets[slug];
  const [file, setFile] = useState<File | null>(null);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState("");
  const [s, setS] = useState<Settings>({ ...base, ...preset.settings });
  const [scale, setScale] = useState(slug.includes("mockup") || slug.includes("frame") || slug === "screenshot-studio" ? 2 : 1);
  const [format, setFormat] = useState<"image/png" | "image/jpeg" | "image/webp">("image/png");
  const preview = useRef<HTMLCanvasElement>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((current) => ({ ...current, [key]: value }));
  const intake = useFileIntake({ slug, accept: "image/*", allows: isImageFile, onFiles: ([next]) => {
    setError("");
    void createImageBitmap(next).then((bitmap) => { setImage((old) => { old?.close(); return bitmap; }); setFile(next); }).catch(() => setError("This image could not be opened."));
  } });
  const transparent = s.background === "none";
  const size = useMemo(() => image ? studioLayout(image, { frame: s.frame, padding: s.padding, aspect: s.aspect, shape: s.shape }).canvas : null, [image, s]);

  useEffect(() => {
    if (!image || !preview.current) return;
    const frame = requestAnimationFrame(() => { if (preview.current) draw(preview.current, image, s, Math.min(1, 1000 / Math.max(image.width, image.height))); });
    return () => cancelAnimationFrame(frame);
  }, [image, s]);

  if (!file || !image) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title={preset.title} formats={preset.formats} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const save = async () => {
    const canvas = document.createElement("canvas");
    draw(canvas, image, s, scale);
    let output = canvas;
    if (format === "image/jpeg") { output = document.createElement("canvas"); output.width = canvas.width; output.height = canvas.height; const c = output.getContext("2d")!; c.fillStyle = "#fff"; c.fillRect(0, 0, output.width, output.height); c.drawImage(canvas, 0, 0); }
    const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, format, 0.92));
    if (blob) downloadBlob(blob, (file.name.replace(/\.[^.]+$/, "") || "image") + "-" + slug.replace(/-(mockup|frame|crop|studio)$/, "") + "." + (format === "image/jpeg" ? "jpg" : format.split("/")[1]));
  };
  const has = (section: Preset["sections"][number]) => preset.sections.includes(section);

  return <div {...intake.dropTarget} className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    {intake.input}
    <Panel className="sticky top-14 z-10 lg:top-4">
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.name}</span>}><button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Replace</button></PanelHeader>
      <div className="checkerboard grid min-h-64 place-items-center p-4">
        <canvas ref={preview} role="img" aria-label="Preview" className="h-auto max-h-[34svh] w-auto max-w-full lg:max-h-[70svh]" />
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Design" />
      <div className="grid gap-4 p-4">
        {has("frame") && <>
          <Field label="Frame"><select value={s.frame} onChange={(event) => set("frame", event.target.value as FrameKind)}>{([["none", "None"], ["macos", "macOS window"], ["windows", "Windows window"], ["browser", "Browser"], ["phone", "Phone"], ["laptop", "Laptop"]] as const).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
          {s.frame !== "none" && <Segmented label="Theme" value={s.theme} options={[["dark", "Dark"], ["light", "Light"]]} onChange={(value) => set("theme", value)} />}
          {s.frame === "browser" && <Field label="Address bar text"><input type="text" value={s.url} onChange={(event) => set("url", event.target.value)} /></Field>}
        </>}
        {has("background") && <>
          <Segmented label="Background" value={s.background} options={[["gradient", "Gradient"], ["solid", "Solid"], ["blur", "Blur"], ["none", "None"]]} onChange={(value) => set("background", value)} />
          {s.background === "gradient" && <>
            <div role="group" className="flex flex-wrap gap-2" aria-label="Gradients">{gradients.map(([name, a, b]) => <button key={name} type="button" aria-label={name + " gradient"} title={name} onClick={() => setS({ ...s, from: a, to: b })}
              className={cx("size-9 rounded-lg border-2", s.from === a && s.to === b ? "border-brand" : "border-transparent")} style={{ background: "linear-gradient(135deg," + a + "," + b + ")" }} />)}</div>
            <div className="grid grid-cols-2 gap-3"><ColorField label="Start" value={s.from} onChange={(value) => set("from", value)} /><ColorField label="End" value={s.to} onChange={(value) => set("to", value)} /></div>
            <RangeField label="Angle" value={s.angle} min={0} max={360} unit="°" onChange={(value) => set("angle", value)} />
          </>}
          {s.background === "solid" && <ColorField label="Color" value={s.solid} onChange={(value) => set("solid", value)} />}
        </>}
        {has("border") && <>
          <ColorField label="Border color" value={s.solid} onChange={(value) => set("solid", value)} />
          <RangeField label="Border width" value={s.padding} min={0} max={30} unit="%" onChange={(value) => set("padding", value)} />
          <RangeField label="Shadow" value={s.shadow} min={0} max={100} unit="" onChange={(value) => set("shadow", value)} />
        </>}
        {has("layout") && <>
          <RangeField label="Padding" value={s.padding} min={0} max={30} unit="%" onChange={(value) => set("padding", value)} />
          <RangeField label="Shadow" value={s.shadow} min={0} max={100} unit="" onChange={(value) => set("shadow", value)} />
          {s.frame !== "phone" && s.frame !== "laptop" && <RangeField label="Corner radius" value={s.radius} min={0} max={48} unit=" px" onChange={(value) => set("radius", value)} />}
          <Field label="Canvas shape"><select value={s.aspect ?? ""} onChange={(event) => set("aspect", event.target.value ? Number(event.target.value) : null)}>
            {([["", "Fit content"], [16 / 9, "16:9 (slides, X)"], [4 / 3, "4:3"], [1, "1:1 (Instagram)"], [4 / 5, "4:5 (Instagram portrait)"], [9 / 16, "9:16 (stories)"]] as const).map(([value, label]) => <option key={label} value={value}>{label}</option>)}
          </select></Field>
        </>}
        {has("corners") && <RangeField label="Corner radius" value={s.radius} min={0} max={Math.round(Math.min(image.width, image.height) / 2)} unit=" px" onChange={(value) => set("radius", value)} />}
        <Segmented label="Save as" value={format} options={[["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]]} onChange={setFormat} />
        {transparent && format === "image/jpeg" && <p className={subtle}>JPEG has no transparency, so transparent areas become white. Choose PNG to keep them.</p>}
        <Segmented label="Size" value={String(scale) as "1" | "2"} options={[["1", "1×"], ["2", "2× (sharper)"]]} onChange={(value) => setScale(Number(value))} />
        <button type="button" className={button("primary")} onClick={() => { void save(); }}><Download aria-hidden="true" />Download {size ? Math.round(size.width * scale) + " × " + Math.round(size.height * scale) : ""}</button>
      </div>
    </Panel>
  </div>;
}
