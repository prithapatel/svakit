"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, FileUp, LoaderCircle, Pause, Play, Plus, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import * as A from "@/lib/media/audio";
import { audioExports, encodeAudio, probe, type AudioExport, type Probe } from "@/lib/media/video";
import { formatBytes } from "@/lib/files/detect";
import { Alert, button, cx, Field, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = "audio-converter" | "audio-fade" | "audio-inspector" | "audio-joiner" | "audio-pitch" | "audio-spectrogram" | "audio-speed" | "audio-tempo" | "audio-trimmer" | "audio-volume" | "audio-waveform" | "normalize-audio" | "remove-silence" | "reverse-audio" | "stereo-to-mono";
const isMedia = (f: File) => /^(audio|video)\//.test(f.type) || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|mp4|mov|mkv|aiff?|wma)$/i.test(f.name);
type Clip = { file: File; pcm: A.Pcm; id: number };
let nextId = 1;

export const clock = (s: number, tenths = true) => { if (!Number.isFinite(s)) return "0:00"; const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${(tenths ? r.toFixed(1) : Math.floor(r).toString()).padStart(tenths ? 4 : 2, "0")}`; };
async function decode(file: File): Promise<A.Pcm> {
  const ctx = new OfflineAudioContext(1, 1, 44100);
  try { const buffer = await ctx.decodeAudioData(await file.arrayBuffer()); return { sampleRate: buffer.sampleRate, channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice()) }; }
  catch { throw new Error(`“${file.name}” couldn’t be decoded. Try MP3, WAV, M4A, OGG, FLAC, or a video with sound.`); }
}

/** Plays PCM through Web Audio, with a moving playhead. */
function usePlayer() {
  const ctx = useRef<AudioContext | null>(null), node = useRef<AudioBufferSourceNode | null>(null);
  const [playing, setPlaying] = useState<{ key: string; start: number; offset: number } | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { if (!playing) return; let raf = 0; const loop = () => { tick((t) => t + 1); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf); }, [playing]);
  useEffect(() => () => { node.current?.stop(); void ctx.current?.close(); }, []);
  const stop = () => { node.current?.stop(); node.current = null; setPlaying(null); };
  const play = (key: string, pcm: A.Pcm, from = 0) => {
    stop();
    ctx.current ??= new AudioContext();
    const c = ctx.current, buffer = c.createBuffer(pcm.channels.length, Math.max(1, A.frames(pcm)), pcm.sampleRate);
    pcm.channels.forEach((ch, i) => buffer.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
    const src = c.createBufferSource(); src.buffer = buffer; src.connect(c.destination);
    src.onended = () => { if (node.current === src) { node.current = null; setPlaying(null); } };
    src.start(0, from); node.current = src;
    setPlaying({ key, start: c.currentTime, offset: from });
  };
  const position = (key: string) => playing?.key === key && ctx.current ? playing.offset + ctx.current.currentTime - playing.start : null;
  return { play, stop, playing: playing?.key ?? null, position };
}

function Waveform({ pcm, height = 120, selection, onSelect, position, label }: { pcm: A.Pcm; height?: number; selection?: [number, number]; onSelect?: (s: [number, number]) => void; position?: number | null; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width)))); ro.observe(el); return () => ro.disconnect(); }, []);
  const peaks = useMemo(() => A.peaks(pcm, width), [pcm, width]);
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = width * dpr; c.height = height * dpr;
    const x = c.getContext("2d")!; x.scale(dpr, dpr); x.clearRect(0, 0, width, height);
    const style = getComputedStyle(c), mid = height / 2;
    x.fillStyle = style.getPropertyValue("--wave") || "#4d6fff";
    for (let i = 0; i < width; i++) { const top = mid - peaks.max[i] * mid * 0.95, bottom = mid - peaks.min[i] * mid * 0.95; x.fillRect(i, top, 1, Math.max(1, bottom - top)); }
  }, [peaks, width, height]);
  const dur = A.duration(pcm);
  const drag = useRef<number | null>(null);
  const at = (clientX: number) => { const r = box.current!.getBoundingClientRect(); return Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur)); };
  return <div ref={box} className={cx("relative select-none touch-none", onSelect && "cursor-crosshair")} style={{ height }}
    onPointerDown={onSelect ? (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = at(e.clientX); onSelect([drag.current, drag.current]); } : undefined}
    onPointerMove={onSelect ? (e) => { if (drag.current === null) return; const t = at(e.clientX); onSelect([Math.min(drag.current, t), Math.max(drag.current, t)]); } : undefined}
    onPointerUp={() => { drag.current = null; }}>
    <canvas ref={canvas} role="img" aria-label={label} className="absolute inset-0 size-full [--wave:var(--brand)]" />
    {selection && selection[1] > selection[0] && <div className="pointer-events-none absolute inset-y-0 border-x-2 border-brand bg-brand/15" style={{ left: `${(selection[0] / dur) * 100}%`, width: `${((selection[1] - selection[0]) / dur) * 100}%` }} />}
    {position !== null && position !== undefined && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${Math.min(100, (position / dur) * 100)}%` }} />}
  </div>;
}

function TimeInput({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  return <Field label={label}><input type="number" step={0.1} min={0} max={Math.round(max * 10) / 10} value={Math.round(value * 100) / 100} className="tabular-nums" onChange={(e) => onChange(Math.min(max, Math.max(0, e.target.valueAsNumber || 0)))} /></Field>;
}

export function AudioTool({ tool }: { tool: Tool }) {
  const slug = tool.slug as Slug;
  const joiner = slug === "audio-joiner";
  const [clips, setClips] = useState<Clip[]>([]);
  const [info, setInfo] = useState<Probe | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "audio/*,video/*,.mp3,.wav,.m4a,.flac,.ogg,.opus,.webm,.mp4,.mov", allows: isMedia, multiple: joiner, onFiles: (files) => {
    setBusy(true); setError("");
    void Promise.all(files.map(async (file) => ({ file, pcm: await decode(file), id: nextId++ }))).then((added) => { setClips((cur) => joiner ? [...cur, ...added] : added); if (!joiner) void probe(added[0].file).then(setInfo, () => setInfo(null)); }, (e: unknown) => setError(e instanceof Error ? e.message : "Couldn’t open that file.")).finally(() => setBusy(false));
  } });
  if (!clips.length) return <>
    <FileDrop tool={tool} intake={intake} title={busy ? "Decoding…" : joiner ? "Add audio files to join" : "Open an audio file"} formats="MP3, WAV, M4A, AAC, OGG, Opus, FLAC, or the sound from a video. Nothing is uploaded." action={joiner ? "Choose files" : "Choose file"} />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  if (slug === "audio-inspector") return <Inspector clip={clips[0]} info={info} intake={intake} />;
  if (slug === "audio-spectrogram") return <Spectrogram clip={clips[0]} intake={intake} />;
  if (slug === "audio-waveform") return <WaveView clip={clips[0]} intake={intake} />;
  return <Editor slug={slug} clips={clips} setClips={setClips} intake={intake} busy={busy} error={error} />;
}

type Intake = ReturnType<typeof useFileIntake>;
function FileBar({ clip, intake }: { clip: Clip; intake: Intake }) {
  return <div className="flex flex-wrap items-center gap-2" {...intake.dropTarget}>{intake.input}
    <p className="mr-auto min-w-0 font-semibold [overflow-wrap:anywhere]">{clip.file.name} <span className="font-normal text-muted">· {clock(A.duration(clip.pcm))} · {clip.pcm.sampleRate / 1000} kHz · {clip.pcm.channels.length === 1 ? "mono" : clip.pcm.channels.length === 2 ? "stereo" : `${clip.pcm.channels.length} channels`} · {formatBytes(clip.file.size)}</span></p>
    <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Open another</button>
  </div>;
}

// ---------------- Editor ----------------
type Settings = {
  sel: [number, number]; keep: "inside" | "outside"; fadeIn: number; fadeOut: number; curve: A.Curve; db: number; norm: "peak" | "loudness"; peakDb: number; lufs: number;
  speed: number; tempo: number; semitones: number; threshold: number; minSilence: number; padding: number; channels: "mono" | "stereo" | "left" | "right" | "swap"; crossfade: number;
};
function Editor({ slug, clips, setClips, intake, busy, error }: { slug: Slug; clips: Clip[]; setClips: (c: Clip[]) => void; intake: Intake; busy: boolean; error: string }) {
  const clip = clips[0], dur = A.duration(clip.pcm);
  const [s, setS] = useState<Settings>({ sel: [Math.min(dur * 0.1, 2), Math.max(dur * 0.9, Math.min(dur, 2.1))], keep: "inside", fadeIn: Math.min(2, dur / 4), fadeOut: Math.min(3, dur / 4), curve: "exponential", db: 3, norm: "loudness", peakDb: -1, lufs: -14, speed: 1.25, tempo: 1.25, semitones: 2, threshold: -40, minSilence: 0.6, padding: 0.15, channels: clip.pcm.channels.length > 1 ? "mono" : "stereo", crossfade: 0 });
  const set = (c: Partial<Settings>) => setS((cur) => ({ ...cur, ...c }));
  const [format, setFormat] = useState<AudioExport>(slug === "audio-converter" ? "wav16" : "mp3");
  const [kbps, setKbps] = useState(192);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const player = usePlayer();
  // Heavy effects (tempo, pitch) wait until the slider settles.
  const [settled, setSettled] = useState(s);
  useEffect(() => { const t = setTimeout(() => setSettled(s), 250); return () => clearTimeout(t); }, [s]);
  const result = useMemo(() => {
    const v = settled, p = clip.pcm;
    try {
      switch (slug) {
        case "audio-trimmer": return { pcm: v.keep === "inside" ? A.trim(p, v.sel[0], v.sel[1]) : A.cut(p, v.sel[0], v.sel[1]), note: "" };
        case "audio-fade": return { pcm: A.fade(p, v.fadeIn, v.fadeOut, v.curve), note: "" };
        case "audio-volume": return { pcm: A.gain(p, v.db), note: v.db > 0 && A.stats(p).peakDb + v.db > 0 ? "Peaks that would clip are softly limited." : "" };
        case "normalize-audio": { const r = A.normalize(p, v.norm === "peak" ? { kind: "peak", db: v.peakDb } : { kind: "loudness", lufs: v.lufs, ceilingDb: -1 }); return { pcm: r.pcm, note: `Changed by ${r.changeDb >= 0 ? "+" : ""}${r.changeDb.toFixed(1)} dB.` }; }
        case "audio-speed": return { pcm: A.speed(p, v.speed), note: "" };
        case "audio-tempo": return { pcm: A.tempo(p, v.tempo), note: "" };
        case "audio-pitch": return { pcm: A.pitch(p, v.semitones), note: "" };
        case "reverse-audio": return { pcm: A.reverse(p), note: "" };
        case "remove-silence": { const r = A.removeSilence(p, v.threshold, v.minSilence, v.padding); return { pcm: r.pcm, note: r.removed.length ? `Removed ${r.removed.length} silent ${r.removed.length === 1 ? "stretch" : "stretches"}, ${clock(dur - A.duration(r.pcm))} in total.` : "No silence long enough was found. Try a higher threshold or a shorter minimum." }; }
        case "stereo-to-mono": return { pcm: v.channels === "mono" ? A.toMono(p) : v.channels === "stereo" ? A.toStereo(p) : v.channels === "swap" ? A.swapChannels(p) : A.pickChannel(p, v.channels === "left" ? 0 : 1), note: "" };
        case "audio-joiner": return { pcm: A.concat(clips.map((c) => c.pcm), v.crossfade), note: "" };
        default: return { pcm: p, note: "" };
      }
    } catch (e) { return { pcm: p, note: e instanceof Error ? e.message : "" }; }
  }, [settled, clip, clips, slug, dur]);
  const out = result.pcm, outDur = A.duration(out);
  const base = (slug === "audio-joiner" ? "joined" : clip.file.name.replace(/\.[^.]+$/, "")) + (slug === "audio-converter" ? "" : "-" + slug.replace(/^audio-/, ""));
  const save = async () => {
    setSaving(true); setSaveError("");
    try {
      if (format === "wav16" || format === "wav24") downloadBlob(new Blob([A.encodeWav(out, format === "wav16" ? 16 : 24) as BlobPart], { type: "audio/wav" }), base + ".wav");
      else downloadBlob(await encodeAudio(out.channels, out.sampleRate, format, kbps), `${base}.${audioExports[format].ext}`);
    } catch (e) { setSaveError(e instanceof Error ? e.message : "Couldn’t save."); }
    finally { setSaving(false); }
  };
  const before = player.position("before"), after = player.position("after");
  return <div className="grid gap-3">
    {slug !== "audio-joiner" && <FileBar clip={clip} intake={intake} />}
    {error && <Alert>{error}</Alert>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
      <div className="grid min-w-0 gap-3">
        {slug === "audio-joiner" ? <Panel {...intake.dropTarget}>{intake.input}
          <PanelHeader title={`Clips · ${clips.length}`}><button type="button" className={button("ghost")} onClick={intake.pick}><Plus aria-hidden="true" />Add</button></PanelHeader>
          <ol className="divide-y divide-line">{clips.map((c, i) => <li key={c.id} className="flex items-center gap-2 px-4 py-2 text-sm">
            <span className="w-6 text-muted tabular-nums">{i + 1}</span><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.file.name}</span><span className="text-muted tabular-nums">{clock(A.duration(c.pcm))}</span>
            <button type="button" aria-label={`Move ${c.file.name} up`} disabled={i === 0} onClick={() => { const n = [...clips]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setClips(n); }} className="grid size-9 place-items-center rounded-md text-muted hover:enabled:bg-surface-2 disabled:opacity-30"><ArrowUp className="size-4" /></button>
            <button type="button" aria-label={`Move ${c.file.name} down`} disabled={i === clips.length - 1} onClick={() => { const n = [...clips]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setClips(n); }} className="grid size-9 place-items-center rounded-md text-muted hover:enabled:bg-surface-2 disabled:opacity-30"><ArrowDown className="size-4" /></button>
            <button type="button" aria-label={`Remove ${c.file.name}`} onClick={() => setClips(clips.filter((x) => x.id !== c.id))} className="grid size-9 place-items-center rounded-md text-muted hover:text-danger"><Trash2 className="size-4" /></button>
          </li>)}</ol>
          {busy && <p className={subtle + " px-4 py-2"}>Decoding…</p>}
        </Panel> : <Panel>
          <PanelHeader title="Original"><button type="button" className={button("ghost")} onClick={() => player.playing === "before" ? player.stop() : player.play("before", clip.pcm, slug === "audio-trimmer" ? s.sel[0] : 0)}>{player.playing === "before" ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{player.playing === "before" ? "Stop" : slug === "audio-trimmer" ? "Play from selection" : "Play"}</button></PanelHeader>
          <div className="p-3"><Waveform pcm={clip.pcm} label="Original waveform" position={before} selection={slug === "audio-trimmer" ? s.sel : undefined} onSelect={slug === "audio-trimmer" ? (sel) => set({ sel }) : undefined} /></div>
          {slug === "audio-trimmer" && <p className={subtle + " border-t border-line px-4 py-2"}>Drag across the waveform to select, or type exact times.</p>}
        </Panel>}
        <Panel>
          <PanelHeader title={`Result · ${clock(outDur)}`}><button type="button" className={button("ghost")} onClick={() => player.playing === "after" ? player.stop() : player.play("after", out)}>{player.playing === "after" ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{player.playing === "after" ? "Stop" : "Play result"}</button></PanelHeader>
          <div className="p-3">{settled !== s ? <div className="grid h-[120px] place-items-center text-sm text-muted"><LoaderCircle className="size-5 animate-spin" aria-label="Updating" /></div> : <Waveform pcm={out} label="Result waveform" position={after} />}</div>
          {result.note && <p className={subtle + " border-t border-line px-4 py-2"} role="status">{result.note}</p>}
        </Panel>
      </div>
      <div className="grid gap-3 lg:sticky lg:top-4">
        <Panel>
          <PanelHeader title="Settings" />
          <div className="grid gap-3 p-4">
            {slug === "audio-trimmer" && <>
              <div className="grid grid-cols-2 gap-2"><TimeInput label="Start (s)" value={s.sel[0]} max={dur} onChange={(v) => set({ sel: [Math.min(v, s.sel[1]), s.sel[1]] })} /><TimeInput label="End (s)" value={s.sel[1]} max={dur} onChange={(v) => set({ sel: [s.sel[0], Math.max(v, s.sel[0])] })} /></div>
              <Segmented label="Keep" value={s.keep} options={[["inside", "Selection"], ["outside", "Everything else"]]} onChange={(keep) => set({ keep })} />
              {s.sel[1] - s.sel[0] > 0.01 ? <p className={subtle}>Selected: {clock(s.sel[1] - s.sel[0])}.</p>
                : <p className="text-sm text-danger">Nothing is selected. Drag across the waveform, or make End later than Start.</p>}
            </>}
            {slug === "audio-fade" && <>
              <RangeField label="Fade in" value={Math.round(s.fadeIn * 10)} min={0} max={Math.min(300, Math.floor(dur * 5))} unit="" format={(v) => `${(v / 10).toFixed(1)} s`} onChange={(v) => set({ fadeIn: v / 10 })} />
              <RangeField label="Fade out" value={Math.round(s.fadeOut * 10)} min={0} max={Math.min(300, Math.floor(dur * 5))} unit="" format={(v) => `${(v / 10).toFixed(1)} s`} onChange={(v) => set({ fadeOut: v / 10 })} />
              <Segmented label="Curve" value={s.curve} options={[["linear", "Linear"], ["exponential", "Smooth"], ["logarithmic", "Fast"]]} onChange={(curve) => set({ curve })} />
            </>}
            {slug === "audio-volume" && <RangeField label="Volume" value={s.db} min={-30} max={20} unit=" dB" onChange={(db) => set({ db })} />}
            {slug === "normalize-audio" && <>
              <Segmented label="Normalize to" value={s.norm} options={[["loudness", "Loudness"], ["peak", "Peak"]]} onChange={(norm) => set({ norm })} />
              {s.norm === "loudness" ? <Field label="Target"><select value={s.lufs} onChange={(e) => set({ lufs: Number(e.target.value) })}><option value={-14}>−14 LUFS (Spotify, YouTube)</option><option value={-16}>−16 LUFS (Apple Music, podcasts)</option><option value={-19}>−19 LUFS (mono podcasts)</option><option value={-23}>−23 LUFS (EBU R128 broadcast)</option><option value={-9}>−9 LUFS (loud)</option></select></Field>
                : <RangeField label="Peak level" value={s.peakDb} min={-12} max={0} unit=" dBFS" onChange={(peakDb) => set({ peakDb })} />}
              <p className={subtle}>Now: {A.stats(clip.pcm).lufs.toFixed(1)} LUFS, peak {A.stats(clip.pcm).peakDb.toFixed(1)} dBFS. Loudness keeps peaks under −1 dBFS.</p>
            </>}
            {slug === "audio-speed" && <><RangeField label="Speed" value={Math.round(s.speed * 100)} min={25} max={400} step={5} unit="" format={(v) => `${(v / 100).toFixed(2)}×`} onChange={(v) => set({ speed: v / 100 })} /><p className={subtle}>Like a tape: faster is higher, slower is deeper. To keep the pitch, use Change Tempo.</p></>}
            {slug === "audio-tempo" && <><RangeField label="Tempo" value={Math.round(s.tempo * 100)} min={50} max={200} step={5} unit="" format={(v) => `${(v / 100).toFixed(2)}×`} onChange={(v) => set({ tempo: v / 100 })} /><p className={subtle}>Faster or slower without changing pitch. Good for speech and practice tracks.</p></>}
            {slug === "audio-pitch" && <><RangeField label="Pitch" value={s.semitones} min={-12} max={12} unit="" format={(v) => `${v > 0 ? "+" : ""}${v} semitones`} onChange={(semitones) => set({ semitones })} /><p className={subtle}>The length stays the same. 12 semitones is one octave.</p></>}
            {slug === "remove-silence" && <>
              <RangeField label="Silence below" value={s.threshold} min={-70} max={-20} unit=" dB" onChange={(threshold) => set({ threshold })} />
              <RangeField label="Shortest pause to cut" value={Math.round(s.minSilence * 10)} min={2} max={50} unit="" format={(v) => `${(v / 10).toFixed(1)} s`} onChange={(v) => set({ minSilence: v / 10 })} />
              <RangeField label="Keep around speech" value={Math.round(s.padding * 100)} min={0} max={50} step={5} unit="" format={(v) => `${(v / 100).toFixed(2)} s`} onChange={(v) => set({ padding: v / 100 })} />
            </>}
            {slug === "stereo-to-mono" && <Field label="Channels"><select value={s.channels} onChange={(e) => set({ channels: e.target.value as Settings["channels"] })}><option value="mono">Mix to mono</option><option value="stereo">Mono to stereo (same on both sides)</option><option value="left">Use the left channel on both sides</option><option value="right">Use the right channel on both sides</option><option value="swap">Swap left and right</option></select></Field>}
            {slug === "audio-joiner" && <RangeField label="Crossfade" value={Math.round(s.crossfade * 10)} min={0} max={50} unit="" format={(v) => v ? `${(v / 10).toFixed(1)} s` : "None"} onChange={(v) => set({ crossfade: v / 10 })} />}
            {slug === "audio-converter" && <p className={subtle}>Converts to WAV by default, which every editor and DAW opens. MP3, M4A, and OGG are smaller.</p>}
            {slug === "reverse-audio" && <p className={subtle}>The whole clip plays backwards.</p>}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Save" />
          <div className="grid gap-3 p-4">
            <Field label="Format"><select value={format} onChange={(e) => setFormat(e.target.value as AudioExport)}>{(Object.keys(audioExports) as AudioExport[]).map((k) => <option key={k} value={k}>{audioExports[k].label}</option>)}</select></Field>
            {!format.startsWith("wav") && <Field label="Bitrate"><select value={kbps} onChange={(e) => setKbps(Number(e.target.value))}>{[96, 128, 192, 256, 320].map((k) => <option key={k} value={k}>{k} kbps{k === 192 ? " (good)" : k === 320 ? " (best)" : ""}</option>)}</select></Field>}
            <button type="button" className={button("primary")} disabled={saving || settled !== s || !A.frames(out)} onClick={() => { void save(); }}>{saving ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}{saving ? "Encoding…" : `Download ${audioExports[format].ext.toUpperCase()}`}</button>
            {saveError && <Alert>{saveError}</Alert>}
            <p className={subtle}>{format.startsWith("wav") ? `About ${formatBytes(A.frames(out) * out.channels.length * (format === "wav16" ? 2 : 3))}, uncompressed.` : `About ${formatBytes(outDur * kbps * 125)}.`}</p>
          </div>
        </Panel>
      </div>
    </div>
  </div>;
}

// ---------------- Inspector ----------------
function Inspector({ clip, info, intake }: { clip: Clip; info: Probe | null; intake: Intake }) {
  const st = useMemo(() => A.stats(clip.pcm), [clip]);
  const freq = useMemo(() => A.dominantFrequency(clip.pcm), [clip]);
  const player = usePlayer();
  const rows: [string, string][] = [
    ["Duration", clock(A.duration(clip.pcm))], ["Format", info ? `${info.container}${info.audio ? ` · ${info.audio.codec.toUpperCase()}` : ""}` : "…"],
    ["Bitrate", info?.audio?.bitrate ? `${Math.round(info.audio.bitrate / 1000)} kbps` : info ? `${Math.round((clip.file.size * 8) / A.duration(clip.pcm) / 1000)} kbps (average)` : "…"],
    ["Sample rate", `${clip.pcm.sampleRate.toLocaleString()} Hz`], ["Channels", String(clip.pcm.channels.length)],
    ["Loudness", `${st.lufs.toFixed(1)} LUFS`], ["Peak", `${st.peakDb.toFixed(1)} dBFS`], ["RMS", `${st.rmsDb.toFixed(1)} dBFS`],
    ["Dynamic range (peak − RMS)", `${(st.peakDb - st.rmsDb).toFixed(1)} dB`], ["Silence", `${Math.round(st.silentShare * 100)}%`], ["Strongest frequency", `${Math.round(freq)} Hz`],
    ...Object.entries(info?.tags ?? {}).slice(0, 12).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v] as [string, string]),
  ];
  const warnings = [st.clipped > 10 && `${st.clipped.toLocaleString()} samples are clipped (at full scale), which sounds harsh. Lower the volume at the source.`, Math.abs(st.dcOffset) > 0.01 && "There’s a DC offset (the wave isn’t centered), which wastes headroom.", st.peakDb < -12 && "This is very quiet; Normalize Audio can bring it up.", st.lufs > -9 && "This is mastered very loud; streaming services will turn it down."].filter(Boolean) as string[];
  return <div className="grid gap-3">
    <FileBar clip={clip} intake={intake} />
    <Panel><PanelHeader title="Waveform"><button type="button" className={button("ghost")} onClick={() => player.playing ? player.stop() : player.play("a", clip.pcm)}>{player.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{player.playing ? "Stop" : "Play"}</button></PanelHeader><div className="p-3"><Waveform pcm={clip.pcm} label="Waveform" position={player.position("a")} /></div></Panel>
    {warnings.map((w) => <Alert key={w}>{w}</Alert>)}
    <Panel><dl className="grid grid-cols-[minmax(0,1fr)] gap-px bg-line sm:grid-cols-2 lg:grid-cols-3">{rows.map(([k, v]) => <div key={k} className="grid gap-0.5 bg-surface p-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-sm font-semibold [overflow-wrap:anywhere]">{v}</dd></div>)}</dl></Panel>
  </div>;
}

// ---------------- Waveform viewer ----------------
function WaveView({ clip, intake }: { clip: Clip; intake: Intake }) {
  const [zoom, setZoom] = useState(1);
  const [color, setColor] = useState("#4d6fff");
  const player = usePlayer();
  const svg = () => {
    const w = 1600, h = 300, p = A.peaks(clip.pcm, w);
    const bars = Array.from(p.max, (mx, i) => `<rect x="${i}" y="${(h / 2 - mx * h / 2 * 0.95).toFixed(1)}" width="1" height="${Math.max(1, (mx - p.min[i]) * h / 2 * 0.95).toFixed(1)}"/>`).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g fill="${/^#[0-9a-f]{6}$/i.test(color) ? color : "#4d6fff"}">${bars}</g></svg>`;
  };
  const png = () => { const c = document.createElement("canvas"), w = 3200, h = 600, p = A.peaks(clip.pcm, w); c.width = w; c.height = h; const x = c.getContext("2d")!; x.fillStyle = color; for (let i = 0; i < w; i++) { const t = h / 2 - p.max[i] * h / 2 * 0.95; x.fillRect(i, t, 1, Math.max(1, (p.max[i] - p.min[i]) * h / 2 * 0.95)); } c.toBlob((b) => b && downloadBlob(b, clip.file.name.replace(/\.[^.]+$/, "") + "-waveform.png")); };
  return <div className="grid gap-3">
    <FileBar clip={clip} intake={intake} />
    <Panel>
      <PanelHeader title="Waveform">
        <button type="button" className={button("ghost")} onClick={() => player.playing ? player.stop() : player.play("a", clip.pcm)}>{player.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{player.playing ? "Stop" : "Play"}</button>
      </PanelHeader>
      <div className="relative overflow-x-auto p-3"><div style={{ width: `${zoom * 100}%`, ["--viz-1" as string]: color }}><Waveform pcm={clip.pcm} height={220} label="Waveform" position={player.position("a")} /></div></div>
      <div className="flex flex-wrap items-end gap-3 border-t border-line p-4">
        <div className="w-56"><RangeField label="Zoom" value={zoom} min={1} max={20} unit="×" onChange={setZoom} /></div>
        <label className="grid gap-1 text-sm font-semibold">Color<input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="size-11 rounded-lg border border-line-strong bg-surface p-1" /></label>
        <button type="button" className={button("secondary")} onClick={png}><Download aria-hidden="true" />PNG</button>
        <button type="button" className={button("secondary")} onClick={() => downloadBlob(new Blob([svg()], { type: "image/svg+xml" }), clip.file.name.replace(/\.[^.]+$/, "") + "-waveform.svg")}><Download aria-hidden="true" />SVG</button>
      </div>
    </Panel>
  </div>;
}

// ---------------- Spectrogram ----------------
const ramp = (t: number) => { const s = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]]; const x = Math.min(0.9999, Math.max(0, t)) * (s.length - 1), i = Math.floor(x), f = x - i; return s[i].map((v, k) => Math.round(v + (s[i + 1][k] - v) * f)); };
function Spectrogram({ clip, intake }: { clip: Clip; intake: Intake }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState<"log" | "linear">("log");
  const [range, setRange] = useState(90);
  const nyquist = clip.pcm.sampleRate / 2, maxHz = Math.min(nyquist, 20000), minHz = 30;
  const spec = useMemo(() => A.spectrogram(clip.pcm, 900, 2048), [clip]);
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const w = spec.data.length, h = 400; c.width = w; c.height = h;
    const x = c.getContext("2d")!, img = x.createImageData(w, h);
    for (let row = 0; row < h; row++) {
      const t = 1 - row / (h - 1), hz = scale === "log" ? minHz * (maxHz / minHz) ** t : t * maxHz, bin = Math.min(spec.data[0].length - 1, Math.round(hz / spec.binHz));
      for (let col = 0; col < w; col++) { const [r, g, b] = ramp((spec.data[col][bin] + range) / range); const o = (row * w + col) * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255; }
    }
    x.putImageData(img, 0, 0);
  }, [spec, scale, range, maxHz]);
  const ticks = (scale === "log" ? [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] : [0, 2000, 5000, 10000, 15000, 20000]).filter((f) => f <= maxHz && f >= (scale === "log" ? minHz : 0));
  const pos = (f: number) => scale === "log" ? 1 - Math.log(f / minHz) / Math.log(maxHz / minHz) : 1 - f / maxHz;
  return <div className="grid gap-3">
    <FileBar clip={clip} intake={intake} />
    <Panel>
      <PanelHeader title="Spectrogram"><button type="button" className={button("ghost")} onClick={() => canvas.current?.toBlob((b) => b && downloadBlob(b, clip.file.name.replace(/\.[^.]+$/, "") + "-spectrogram.png"))}><Download aria-hidden="true" />PNG</button></PanelHeader>
      <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] p-3">
        <div className="relative text-right text-[11px] text-muted" aria-hidden="true">{ticks.map((f) => <span key={f} className="absolute right-2 -translate-y-1/2 tabular-nums" style={{ top: `${pos(f) * 100}%` }}>{f >= 1000 ? `${f / 1000}k` : f}</span>)}</div>
        <canvas ref={canvas} role="img" aria-label={`Spectrogram from ${minHz} Hz to ${Math.round(maxHz / 1000)} kHz over ${clock(A.duration(clip.pcm))}`} className="h-[min(400px,55svh)] w-full rounded" style={{ imageRendering: "auto" }} />
        <span />
        <div className="flex justify-between pt-1 text-[11px] text-muted tabular-nums" aria-hidden="true"><span>0:00</span><span>{clock(A.duration(clip.pcm) / 2, false)}</span><span>{clock(A.duration(clip.pcm), false)}</span></div>
      </div>
      <div className="flex flex-wrap items-end gap-3 border-t border-line p-4">
        <div className="w-60"><Segmented label="Frequency scale" value={scale} options={[["log", "Log (musical)"], ["linear", "Linear"]]} onChange={setScale} /></div>
        <div className="w-60"><RangeField label="Range" value={range} min={40} max={140} unit=" dB" onChange={setRange} /></div>
        <p className={subtle}>Brighter is louder. Time runs left to right, pitch bottom to top.</p>
      </div>
    </Panel>
  </div>;
}


