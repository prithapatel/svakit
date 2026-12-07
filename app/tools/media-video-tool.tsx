"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileArchive, FileUp, FlipHorizontal2, LoaderCircle, RotateCcw, RotateCw, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { containers, convert, frames, MediaError, probe, type Container, type ConvertOptions, type Probe } from "@/lib/media/video";
import { repeatFor } from "@/lib/gif";
import { runInWorker } from "@/lib/work";
import { formatBytes } from "@/lib/files/detect";
import { Alert, button, cx, Field, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadZip } from "./workspace-panels";
import { clock } from "./media-audio-tool";

type Slug = "video-compress" | "video-converter" | "video-crop" | "video-resize" | "video-rotate" | "video-speed" | "video-trim" | "mute-video" | "extract-audio" | "video-inspector" | "video-frames" | "video-thumbnails" | "video-to-gif";
const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|m4v|mov|webm|mkv|avi|3gp|ogv)$/i.test(f.name);
type Loaded = { file: File; url: string; info: Probe };
const supported = () => typeof window !== "undefined" && "VideoEncoder" in window && "VideoDecoder" in window;

export function VideoTool({ tool }: { tool: Tool }) {
  const slug = tool.slug as Slug;
  const [v, setV] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "video/*,.mp4,.mov,.webm,.mkv,.m4v", allows: isVideo, onFiles: ([file]) => {
    setBusy(true); setError("");
    probe(file).then((info) => {
      if (!info.video && slug !== "extract-audio") throw new MediaError("This file has no video track.");
      setV((old) => { if (old) URL.revokeObjectURL(old.url); return { file, url: URL.createObjectURL(file), info }; });
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : "This video couldn’t be opened.")).finally(() => setBusy(false));
  } });
  useEffect(() => () => { if (v) URL.revokeObjectURL(v.url); }, [v]);
  if (!supported()) return <Alert>This browser can’t process video here (it lacks WebCodecs). Use a recent Chrome, Edge, Safari, or Firefox.</Alert>;
  if (!v) return <>
    <FileDrop tool={tool} intake={intake} title={busy ? "Reading…" : "Open a video"} formats="MP4, MOV, WebM, or MKV. Processed with your device’s video encoder, usually faster than real time. Nothing is uploaded." action="Choose video" />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  const bar = <div className="flex flex-wrap items-center gap-2" {...intake.dropTarget}>{intake.input}
    <p className="mr-auto min-w-0 font-semibold [overflow-wrap:anywhere]">{v.file.name} <span className="font-normal text-muted">· {clock(v.info.duration)} · {v.info.video ? `${v.info.video.displayWidth}×${v.info.video.displayHeight} · ` : ""}{formatBytes(v.file.size)}</span></p>
    <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Open another</button>
    <button type="button" className={button("ghost")} onClick={() => setV(null)}><X aria-hidden="true" />Close</button>
  </div>;
  if (slug === "video-inspector") return <div className="grid gap-3">{bar}<Inspector v={v} /></div>;
  if (slug === "video-frames" || slug === "video-thumbnails") return <div className="grid gap-3">{bar}<Frames v={v} sheet={slug === "video-thumbnails"} /></div>;
  if (slug === "video-to-gif") return <div className="grid gap-3">{bar}<ToGif v={v} /></div>;
  return <div className="grid gap-3">{bar}<Editor slug={slug} v={v} /></div>;
}

// ---------------- Editor ----------------
type Box = { left: number; top: number; width: number; height: number };
const aspectPresets: [string, number | null][] = [["Free", null], ["1:1", 1], ["16:9", 16 / 9], ["9:16", 9 / 16], ["4:5", 4 / 5], ["4:3", 4 / 3]];

function CropBox({ box, setBox, w, h, ratio }: { box: Box; setBox: (b: Box) => void; w: number; h: number; ratio: number | null }) {
  const ref = useRef<HTMLDivElement>(null), drag = useRef<{ mode: string; x: number; y: number; start: Box } | null>(null);
  const clampBox = (b: Box): Box => { const width = Math.max(16, Math.min(w, b.width)), height = Math.max(16, Math.min(h, b.height)); return { width, height, left: Math.max(0, Math.min(w - width, b.left)), top: Math.max(0, Math.min(h - height, b.top)) }; };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || !ref.current) return;
    const r = ref.current.getBoundingClientRect(), dx = (e.clientX - d.x) * w / r.width, dy = (e.clientY - d.y) * h / r.height, s = d.start;
    if (d.mode === "move") return setBox(clampBox({ ...s, left: s.left + dx, top: s.top + dy }));
    let width = s.width + dx; let height = ratio ? width / ratio : s.height + dy;
    if (ratio && s.left + width > w) { width = w - s.left; height = width / ratio; }
    if (ratio && s.top + height > h) { height = h - s.top; width = height * ratio; }
    setBox(clampBox({ ...s, width, height }));
  };
  const pct = (b: Box) => ({ left: `${b.left / w * 100}%`, top: `${b.top / h * 100}%`, width: `${b.width / w * 100}%`, height: `${b.height / h * 100}%` });
  return <div ref={ref} className="absolute inset-0 touch-none" onPointerMove={move} onPointerUp={() => { drag.current = null; }}>
    <div className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.5)]" style={pct(box)}
      onPointerDown={(e) => { e.currentTarget.parentElement!.setPointerCapture(e.pointerId); drag.current = { mode: "move", x: e.clientX, y: e.clientY, start: box }; }}>
      <span aria-hidden="true" className="absolute inset-x-1/3 inset-y-0 border-x border-white/40" /><span aria-hidden="true" className="absolute inset-y-1/3 inset-x-0 border-y border-white/40" />
      <button type="button" aria-label="Resize crop" className="absolute -right-3 -bottom-3 size-6 cursor-se-resize rounded-full border-2 border-white bg-brand"
        onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.parentElement!.parentElement!.setPointerCapture(e.pointerId); drag.current = { mode: "resize", x: e.clientX, y: e.clientY, start: box }; }} />
    </div>
  </div>;
}

function Editor({ slug, v }: { slug: Slug; v: Loaded }) {
  const vi = v.info.video, dur = v.info.duration;
  const W = vi?.displayWidth ?? 1280, H = vi?.displayHeight ?? 720;
  const [trim, setTrim] = useState<[number, number]>([0, dur]);
  const [crop, setCrop] = useState<Box>({ left: W * 0.1, top: H * 0.1, width: W * 0.8, height: H * 0.8 });
  const [ratio, setRatio] = useState<number | null>(null);
  const [size, setSize] = useState(slug === "video-resize" ? 720 : 0);
  const [rotate, setRotate] = useState<0 | 90 | 180 | 270>(0);
  const [flip, setFlip] = useState(false);
  const [speed, setSpeed] = useState(slug === "video-speed" ? 2 : 1);
  const [quality, setQuality] = useState<NonNullable<ConvertOptions["quality"]>>(slug === "video-compress" ? "low" : "high");
  // Editing tools keep the input's container, so trims and mutes can copy the streams without re-encoding.
  const own: Container = /\.webm$/i.test(v.file.name) ? "webm" : /\.mov$/i.test(v.file.name) ? "mov" : /\.mkv$/i.test(v.file.name) ? "mkv" : "mp4";
  const [container, setContainer] = useState<Container>(slug === "extract-audio" ? "m4a" : slug === "video-converter" ? (own === "mp4" ? "webm" : "mp4") : own);
  const [mute, setMute] = useState(slug === "mute-video");
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ blob: Blob; name: string; url: string } | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const audioOnly = containers[container].audioOnly;
  const shortSide = Math.min(W, H);
  const run = async () => {
    setError(""); setProgress(0); setResult(null);
    abort.current = new AbortController();
    const scale = size && size < shortSide ? size / shortSide : 1;
    const opts: ConvertOptions = {
      container, muteAudio: mute,
      trim: trim[0] > 0.01 || trim[1] < dur - 0.01 ? { start: trim[0], end: trim[1] } : undefined,
      crop: slug === "video-crop" ? { left: Math.round(crop.left / 2) * 2, top: Math.round(crop.top / 2) * 2, width: Math.round(crop.width / 2) * 2, height: Math.round(crop.height / 2) * 2 } : undefined,
      width: scale < 1 ? Math.round(W * scale / 2) * 2 : undefined, rotate: rotate || undefined, flip: flip || undefined,
      speed: slug === "video-speed" ? speed : undefined, quality: slug === "video-compress" || slug === "video-converter" || slug === "video-resize" ? quality : undefined,
    };
    try {
      const blob = await convert(v.file, opts, setProgress, abort.current.signal);
      const name = v.file.name.replace(/\.[^.]+$/, "") + (slug === "extract-audio" ? "" : "-" + slug.replace(/^video-/, "")) + "." + containers[container].ext;
      setResult({ blob, name, url: URL.createObjectURL(blob) });
    } catch (e) { if (!abort.current?.signal.aborted) setError(e instanceof Error ? e.message : "The video couldn’t be processed."); }
    finally { setProgress(null); }
  };
  const containerChoices: Container[] = slug === "extract-audio" ? ["m4a", "mp3", "wav", "ogg"] : ["mp4", "webm", "mov", "mkv"];
  const seek = (t: number) => { if (video.current) video.current.currentTime = t; };
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <div className="grid place-items-center bg-black p-2">
          <div className="relative" style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(56svh * ${W / H}))` }}>
            <video ref={video} src={v.url} controls={slug !== "video-crop"} playsInline muted={slug === "video-crop"} className="size-full" style={{ transform: `rotate(${rotate}deg) scaleX(${flip ? -1 : 1})`, transition: "transform 150ms" }} />
            {slug === "video-crop" && <CropBox box={crop} setBox={setCrop} w={W} h={H} ratio={ratio} />}
          </div>
        </div>
        {(slug === "video-trim" || slug === "video-crop") && <div className="grid gap-2 border-t border-line p-4">
          {slug === "video-crop" && <input type="range" aria-label="Scrub" className="range" min={0} max={dur} step={0.05} defaultValue={0} onChange={(e) => seek(Number(e.target.value))} />}
          {slug === "video-trim" && <TrimBar dur={dur} trim={trim} setTrim={setTrim} seek={seek} />}
        </div>}
      </Panel>
      {result && <Panel>
        <PanelHeader title="Result">
          <span className="text-sm text-muted tabular-nums">{formatBytes(v.file.size)} → <strong className="text-ink">{formatBytes(result.blob.size)}</strong>{result.blob.size < v.file.size ? ` (${Math.round((1 - result.blob.size / v.file.size) * 100)}% smaller)` : ""}</span>
          <button type="button" className={button("primary")} onClick={() => downloadBlob(result.blob, result.name)}><Download aria-hidden="true" />Download</button>
        </PanelHeader>
        {audioOnly ? <audio src={result.url} controls className="w-full p-3" /> : <video src={result.url} controls playsInline className="max-h-[50svh] w-full bg-black" />}
      </Panel>}
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Settings" />
      <div className="grid gap-3 p-4">
        {slug === "video-crop" && <>
          <fieldset><legend className="mb-1.5 text-sm font-semibold">Shape</legend><div className="flex flex-wrap gap-1.5">{aspectPresets.map(([name, r]) => <button key={name} type="button" aria-pressed={ratio === r} onClick={() => { setRatio(r); if (r) { let width = W * 0.9, height = width / r; if (height > H * 0.9) { height = H * 0.9; width = height * r; } setCrop({ width, height, left: (W - width) / 2, top: (H - height) / 2 }); } }} className={button(ratio === r ? "primary" : "secondary")}>{name}</button>)}</div></fieldset>
          <p className={subtle}>Drag the box to move it; drag the corner dot to resize. {Math.round(crop.width)} × {Math.round(crop.height)} px.</p>
        </>}
        {slug === "video-rotate" && <div className="grid grid-cols-3 gap-2">
          <button type="button" className={button("secondary")} onClick={() => setRotate(((rotate + 270) % 360) as 0 | 90 | 180 | 270)}><RotateCcw aria-hidden="true" />Left</button>
          <button type="button" className={button("secondary")} onClick={() => setRotate(((rotate + 90) % 360) as 0 | 90 | 180 | 270)}><RotateCw aria-hidden="true" />Right</button>
          <button type="button" aria-pressed={flip} className={button(flip ? "primary" : "secondary")} onClick={() => setFlip(!flip)}><FlipHorizontal2 aria-hidden="true" />Flip</button>
          <p className={cx(subtle, "col-span-3")}>Rotated {rotate}°{flip ? ", mirrored" : ""}. The rotation is baked into the frames, so every player shows it the same way.</p>
        </div>}
        {(slug === "video-resize" || slug === "video-compress") && <Field label="Size"><select value={size} onChange={(e) => setSize(Number(e.target.value))}><option value={0}>Keep {shortSide}p</option>{[2160, 1440, 1080, 720, 480, 360, 240].filter((p) => p < shortSide).map((p) => <option key={p} value={p}>{p}p</option>)}</select></Field>}
        {slug === "video-speed" && <><RangeField label="Speed" value={Math.round(speed * 100)} min={25} max={400} step={25} unit="" format={(x) => `${(x / 100).toFixed(2)}×`} onChange={(x) => setSpeed(x / 100)} /><p className={subtle}>{clock(dur)} becomes {clock(dur / speed)}. Sound is sped up too, so its pitch changes; turn off sound for silent timelapses.</p></>}
        {(slug === "video-compress" || slug === "video-converter" || slug === "video-resize") && <Field label="Quality"><select value={quality} onChange={(e) => setQuality(e.target.value as typeof quality)}><option value="very-high">Very high (large file)</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low (small file)</option><option value="very-low">Very low (smallest)</option></select></Field>}
        {(slug !== "mute-video") && <Field label={slug === "extract-audio" ? "Audio format" : "Save as"}><select value={container} onChange={(e) => setContainer(e.target.value as Container)}>{containerChoices.map((c) => <option key={c} value={c}>{containers[c].label}</option>)}</select></Field>}
        {slug === "extract-audio" && <p className={subtle}>{container === "m4a" ? "If the video has AAC sound, it’s copied as is, with no quality loss." : container === "ogg" ? "If the video has Opus sound (common in WebM), it’s copied as is." : container === "wav" ? "WAV is uncompressed: large, but opens everywhere." : "MP3 is re-encoded, playable everywhere."}</p>}
        {slug !== "extract-audio" && v.info.audio && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} />Remove sound</label>}
        {slug !== "video-trim" && slug !== "extract-audio" && <p className={subtle}>{slug === "mute-video" ? "The picture is copied without re-encoding, so it’s fast and lossless." : ""}</p>}
        {progress !== null ? <div className="grid gap-2">
          <div role="progressbar" aria-label="Processing" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand transition-[width]" style={{ width: `${progress * 100}%` }} /></div>
          <div className="flex items-center justify-between text-sm"><span className="tabular-nums">{Math.round(progress * 100)}%</span><button type="button" className={button("ghost")} onClick={() => abort.current?.abort()}><X aria-hidden="true" />Cancel</button></div>
        </div> : <button type="button" className={button("primary")} onClick={() => { void run(); }}>{slug === "extract-audio" ? "Extract audio" : slug === "mute-video" ? "Remove sound" : slug === "video-compress" ? "Compress" : slug === "video-converter" ? "Convert" : "Process video"}</button>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}

function TrimBar({ dur, trim, setTrim, seek }: { dur: number; trim: [number, number]; setTrim: (t: [number, number]) => void; seek: (t: number) => void }) {
  return <div className="grid gap-2">
    <div className="relative h-10">
      <div className="absolute inset-x-0 top-4 h-2 rounded-full bg-surface-2" />
      <div className="absolute top-4 h-2 rounded-full bg-brand" style={{ left: `${trim[0] / dur * 100}%`, width: `${(trim[1] - trim[0]) / dur * 100}%` }} />
      <input type="range" aria-label="Start" min={0} max={dur} step={0.05} value={trim[0]} onChange={(e) => { const t = Math.min(Number(e.target.value), trim[1] - 0.1); setTrim([t, trim[1]]); seek(t); }} className="trim-thumb pointer-events-none absolute inset-0 w-full appearance-none bg-transparent" />
      <input type="range" aria-label="End" min={0} max={dur} step={0.05} value={trim[1]} onChange={(e) => { const t = Math.max(Number(e.target.value), trim[0] + 0.1); setTrim([trim[0], t]); seek(t); }} className="trim-thumb pointer-events-none absolute inset-0 w-full appearance-none bg-transparent" />
    </div>
    <div className="grid grid-cols-3 items-end gap-2 text-sm">
      <Field label="Start (s)"><input type="number" step={0.1} min={0} max={dur} value={Math.round(trim[0] * 10) / 10} onChange={(e) => { const t = Math.max(0, Math.min(e.target.valueAsNumber || 0, trim[1] - 0.1)); setTrim([t, trim[1]]); seek(t); }} /></Field>
      <Field label="End (s)"><input type="number" step={0.1} min={0} max={dur} value={Math.round(trim[1] * 10) / 10} onChange={(e) => { const t = Math.min(dur, Math.max(e.target.valueAsNumber || 0, trim[0] + 0.1)); setTrim([trim[0], t]); seek(t); }} /></Field>
      <p className="pb-3 text-right tabular-nums">Clip: <strong>{clock(trim[1] - trim[0])}</strong></p>
    </div>
  </div>;
}

// ---------------- Inspector ----------------
function Inspector({ v }: { v: Loaded }) {
  const i = v.info, vi = i.video, au = i.audio;
  const rows: [string, string][] = [
    ["Container", `${i.container} (${i.mime})`], ["Duration", clock(i.duration)], ["File size", formatBytes(i.size)], ["Overall bitrate", `${Math.round(i.size * 8 / Math.max(0.001, i.duration) / 1000).toLocaleString()} kbps`],
    ...(vi ? [["Video codec", vi.codec.toUpperCase()], ["Resolution", `${vi.width} × ${vi.height}${vi.rotation ? ` (rotated ${vi.rotation}°, shows as ${vi.displayWidth} × ${vi.displayHeight})` : ""}`], ["Frame rate", `${vi.fps ? vi.fps.toFixed(vi.fps % 1 ? 2 : 0) : "—"} fps`], ["Video bitrate", vi.bitrate ? `${Math.round(vi.bitrate / 1000).toLocaleString()} kbps` : "—"], ["Frames", vi.frames ? `about ${vi.frames.toLocaleString()}` : "—"], ["Plays in this browser", vi.decodable ? "Yes" : "No (codec not supported here)"]] as [string, string][] : [["Video", "None"] as [string, string]]),
    ...(au ? [["Audio codec", au.codec.toUpperCase()], ["Sample rate", `${au.sampleRate.toLocaleString()} Hz`], ["Channels", au.channels === 1 ? "Mono" : au.channels === 2 ? "Stereo" : String(au.channels)], ["Audio bitrate", au.bitrate ? `${Math.round(au.bitrate / 1000)} kbps` : "—"]] as [string, string][] : [["Audio", "None"] as [string, string]]),
    ["Tracks", String(i.tracks)], ...Object.entries(i.tags).map(([k, val]) => [k[0].toUpperCase() + k.slice(1), val] as [string, string]),
  ];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <Panel><video src={v.url} controls playsInline className="max-h-[50svh] w-full bg-black" /></Panel>
    <Panel><dl className="grid grid-cols-[minmax(8rem,auto)_minmax(0,1fr)] text-sm">{rows.map(([k, val]) => <div key={k} className="contents [&>*]:border-t [&>*]:border-line [&>*]:px-4 [&>*]:py-2 first:[&>*]:border-t-0"><dt className="text-muted">{k}</dt><dd className="[overflow-wrap:anywhere]">{val}</dd></div>)}</dl></Panel>
  </div>;
}

// ---------------- Frames and thumbnail sheets ----------------
function Frames({ v, sheet }: { v: Loaded; sheet: boolean }) {
  const dur = v.info.duration, vi = v.info.video!;
  const [count, setCount] = useState(sheet ? 12 : 8);
  const [cols, setCols] = useState(4);
  const [format, setFormat] = useState<"image/jpeg" | "image/png" | "image/webp">("image/jpeg");
  const [shots, setShots] = useState<{ url: string; time: number; blob: Blob }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)), [shots]);
  const toBlob = (c: HTMLCanvasElement | OffscreenCanvas) => "convertToBlob" in c ? c.convertToBlob({ type: format, quality: 0.92 }) : new Promise<Blob>((r) => (c as HTMLCanvasElement).toBlob((b) => r(b!), format, 0.92));
  const grab = async (times: number[], width?: number) => {
    setBusy(true); setError("");
    try {
      const out: { url: string; time: number; blob: Blob }[] = [];
      for (const f of await frames(v.file, times, width)) { const blob = await toBlob(f.canvas); out.push({ url: URL.createObjectURL(blob), time: f.time, blob }); }
      return out;
    } catch (e) { setError(e instanceof Error ? e.message : "Frames couldn’t be read."); return []; }
    finally { setBusy(false); }
  };
  const even = async () => { const times = Array.from({ length: count }, (_, i) => (i + 0.5) * dur / count); setShots(await grab(times, sheet ? Math.min(480, vi.displayWidth) : undefined)); };
  const current = async () => { const t = video.current?.currentTime ?? 0; const [s] = await grab([t]); if (s) downloadBlob(s.blob, `${v.file.name.replace(/\.[^.]+$/, "")}-${t.toFixed(2)}s.${format.split("/")[1].replace("jpeg", "jpg")}`); };
  const ext = format.split("/")[1].replace("jpeg", "jpg");
  const saveSheet = async () => {
    const imgs = await Promise.all(shots.map((s) => createImageBitmap(s.blob)));
    const w = imgs[0].width, h = imgs[0].height, rows = Math.ceil(imgs.length / cols), pad = 8, label = 22;
    const c = document.createElement("canvas"); c.width = cols * (w + pad) + pad; c.height = rows * (h + pad + label) + pad;
    const x = c.getContext("2d")!; x.fillStyle = "#111"; x.fillRect(0, 0, c.width, c.height); x.font = "14px system-ui"; x.fillStyle = "#ddd";
    imgs.forEach((img, i) => { const cx = pad + (i % cols) * (w + pad), cy = pad + Math.floor(i / cols) * (h + pad + label); x.drawImage(img, cx, cy); x.fillText(clock(shots[i].time, false), cx, cy + h + 16); });
    c.toBlob((b) => b && downloadBlob(b, `${v.file.name.replace(/\.[^.]+$/, "")}-thumbnails.${ext}`), format, 0.9);
  };
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel><video ref={video} src={v.url} controls playsInline className="max-h-[50svh] w-full bg-black" /></Panel>
      {shots.length > 0 && <Panel>
        <PanelHeader title={`${shots.length} frames`}>
          {sheet ? <button type="button" className={button("primary")} onClick={() => { void saveSheet(); }}><Download aria-hidden="true" />Contact sheet</button> : null}
          <button type="button" className={button(sheet ? "ghost" : "primary")} onClick={() => { void downloadZip(shots.map((s, i) => ({ name: `frame-${String(i + 1).padStart(3, "0")}-${s.time.toFixed(2)}s.${ext}`, data: s.blob })), v.file.name.replace(/\.[^.]+$/, "") + "-frames.zip"); }}><FileArchive aria-hidden="true" />All as ZIP</button>
        </PanelHeader>
        <ul className="grid gap-2 p-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${sheet ? 9 : 12}rem, 1fr))` }}>{shots.map((s, i) => <li key={i} className="grid gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element -- local frame */}
          <img src={s.url} alt={`Frame at ${clock(s.time)}`} className="w-full rounded" />
          <span className="flex items-center justify-between text-xs text-muted tabular-nums">{clock(s.time)}<button type="button" aria-label={`Download frame at ${clock(s.time)}`} className="grid size-8 place-items-center rounded hover:bg-surface-2" onClick={() => downloadBlob(s.blob, `frame-${s.time.toFixed(2)}s.${ext}`)}><Download className="size-4" /></button></span>
        </li>)}</ul>
      </Panel>}
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title={sheet ? "Thumbnails" : "Frames"} />
      <div className="grid gap-3 p-4">
        {!sheet && <><button type="button" className={button("secondary")} disabled={busy} onClick={() => { void current(); }}><Download aria-hidden="true" />Save the current frame</button><p className={subtle}>Pause the video where you want, then save that exact frame at full size ({vi.displayWidth} × {vi.displayHeight}).</p></>}
        <RangeField label={sheet ? "Thumbnails" : "Evenly spaced frames"} value={count} min={2} max={60} unit="" onChange={setCount} />
        {sheet && <RangeField label="Columns" value={cols} min={2} max={8} unit="" onChange={setCols} />}
        <Segmented label="Format" value={format} options={[["image/jpeg", "JPG"], ["image/png", "PNG"], ["image/webp", "WebP"]]} onChange={setFormat} />
        <button type="button" className={button("primary")} disabled={busy} onClick={() => { void even(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}{busy ? "Reading frames…" : `Extract ${count} frames`}</button>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}

// ---------------- Video to GIF ----------------
function ToGif({ v }: { v: Loaded }) {
  const dur = v.info.duration, vi = v.info.video!;
  const [trim, setTrim] = useState<[number, number]>([0, Math.min(dur, 5)]);
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(Math.min(480, vi.displayWidth));
  const [colors, setColors] = useState(128);
  const [plays, setPlays] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const length = trim[1] - trim[0], frameCount = Math.max(1, Math.round(length * fps));
  const height = Math.round(width * vi.displayHeight / vi.displayWidth);
  const estimate = useMemo(() => frameCount * width * height * 0.35 * (colors / 256 + 0.3), [frameCount, width, height, colors]);
  const make = async () => {
    if (length > 30) { setError("Keep GIFs under 30 seconds; they get very large. Trim the clip first."); return; }
    setError(""); setProgress(0); setResult(null);
    try {
      const times = Array.from({ length: frameCount }, (_, i) => trim[0] + i / fps);
      const rgba: { data: Uint8ClampedArray; delay: number }[] = [];
      const c = new OffscreenCanvas(width, height), x = c.getContext("2d")!;
      await frames(v.file, times, width, (canvas, _t, i) => { x.clearRect(0, 0, width, height); x.drawImage(canvas as CanvasImageSource, 0, 0, width, height); rgba.push({ data: x.getImageData(0, 0, width, height).data, delay: Math.round(1000 / fps) }); setProgress((i + 1) / frameCount * 0.8); });
      const bytes = await runInWorker("encodeGif", [rgba, width, height, { colors, repeat: repeatFor(plays), transparent: false }], { transfer: rgba.map((frame) => frame.data.buffer) });
      setProgress(1);
      const blob = new Blob([bytes as BlobPart], { type: "image/gif" });
      setResult({ blob, url: URL.createObjectURL(blob) });
    } catch (e) { setError(e instanceof Error ? e.message : "The GIF couldn’t be made."); }
    finally { setProgress(null); }
  };
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel><video ref={video} src={v.url} controls playsInline className="max-h-[45svh] w-full bg-black" /><div className="border-t border-line p-4"><TrimBar dur={dur} trim={trim} setTrim={setTrim} seek={(t) => { if (video.current) video.current.currentTime = t; }} /></div></Panel>
      {result && <Panel>
        <PanelHeader title={`GIF · ${formatBytes(result.blob.size)}`}><button type="button" className={button("primary")} onClick={() => downloadBlob(result.blob, v.file.name.replace(/\.[^.]+$/, "") + ".gif")}><Download aria-hidden="true" />Download GIF</button></PanelHeader>
        {/* eslint-disable-next-line @next/next/no-img-element -- local GIF */}
        <div className="checkerboard grid place-items-center p-3"><img src={result.url} alt="Animated GIF result" className="max-h-[45svh] max-w-full" /></div>
      </Panel>}
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="GIF" />
      <div className="grid gap-3 p-4">
        <RangeField label="Frames per second" value={fps} min={5} max={30} unit="" onChange={setFps} />
        <RangeField label="Width" value={width} min={120} max={Math.min(1080, vi.displayWidth)} step={20} unit=" px" onChange={setWidth} />
        <Segmented label="Colors" value={String(colors)} options={[["64", "64"], ["128", "128"], ["256", "256"]]} onChange={(x) => setColors(Number(x))} />
        <Segmented label="Loop" value={String(plays)} options={[["0", "Forever"], ["1", "Once"], ["3", "3 times"]]} onChange={(x) => setPlays(Number(x))} />
        <p className={subtle}>{frameCount} frames, {width} × {height}. Roughly {formatBytes(estimate)}. Shorter clips, fewer frames, and smaller sizes make lighter GIFs.</p>
        {progress !== null ? <div role="progressbar" aria-label="Making the GIF" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand" style={{ width: `${progress * 100}%` }} /></div>
          : <button type="button" className={button("primary")} onClick={() => { void make(); }}>Make GIF</button>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
