"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Circle, Download, Headphones, Mic, Monitor, Pause, Play, Square, Volume2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import * as A from "@/lib/media/audio";
import { convert } from "@/lib/media/video";
import { formatBytes } from "@/lib/files/detect";
import { Alert, button, cx, Field, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { downloadBlob } from "./workspace-panels";
import { clock } from "./media-audio-tool";

// ---------------- Generators: binaural beats, DTMF, frequency sweep ----------------
type Live = { carrier: number; beat: number; noise: number; volume: number; mode: "log" | "linear" };

export function SignalTool({ tool }: { tool: Tool }) {
  const slug = tool.slug as "binaural-beats" | "dtmf-generator" | "frequency-sweep";
  // Settings that take effect immediately while a sound is playing.
  const [live, setLive] = useState<Live>({ carrier: 200, beat: 10, noise: 0, volume: 30, mode: "log" });
  const { carrier, beat, noise, volume, mode } = live;
  const [digits, setDigits] = useState("555-0123");
  const [toneMs, setToneMs] = useState(150);
  const [from, setFrom] = useState(20);
  const [to, setTo] = useState(20000);
  const [seconds, setSeconds] = useState(slug === "binaural-beats" ? 300 : 10);
  const [playing, setPlaying] = useState(false);
  const ctx = useRef<AudioContext | null>(null), src = useRef<AudioBufferSourceNode | null>(null);
  useEffect(() => () => { src.current?.stop(); void ctx.current?.close(); }, []);
  const make = (forPlay: boolean, { carrier, beat, noise, volume, mode }: Live = live): A.Pcm => {
    const amp = volume / 100;
    if (slug === "binaural-beats") return A.binaural(carrier, beat, forPlay ? Math.min(seconds, 60) : seconds, 44100, amp, noise / 400);
    if (slug === "dtmf-generator") return A.gain(A.dtmf(digits.replace(/[^0-9*#A-Da-d]/g, ","), toneMs, Math.round(toneMs * 0.6), 44100), 20 * Math.log10(Math.max(0.01, amp / 0.3)), true);
    return A.gain(A.sweep(Math.max(1, from), Math.max(1, to), seconds, mode, 48000, 0.5), 20 * Math.log10(Math.max(0.01, amp / 0.5)), true);
  };
  const stop = () => { src.current?.stop(); src.current = null; setPlaying(false); };
  const play = (settings: Live = live) => {
    stop();
    ctx.current ??= new AudioContext();
    const pcm = make(true, settings), c = ctx.current, buf = c.createBuffer(pcm.channels.length, Math.max(1, A.frames(pcm)), pcm.sampleRate);
    pcm.channels.forEach((ch, i) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
    const node = c.createBufferSource(); node.buffer = buf; node.loop = slug === "binaural-beats"; node.connect(c.destination);
    node.onended = () => { if (src.current === node) stop(); };
    node.start(); src.current = node; setPlaying(true);
  };
  /** Changes live settings; a playing sound restarts with them right away (in the event, not in an effect). */
  const change = (patch: Partial<Live>) => {
    const next = { ...live, ...patch };
    setLive(next);
    if (playing) play(next);
  };
  const save = () => { const pcm = make(false); downloadBlob(new Blob([A.encodeWav(pcm, 16) as BlobPart], { type: "audio/wav" }), slug === "dtmf-generator" ? `dtmf-${digits.replace(/[^0-9*#A-D]/gi, "")}.wav` : slug === "frequency-sweep" ? `sweep-${from}-${to}Hz-${seconds}s.wav` : `binaural-${carrier}Hz-${beat}Hz.wav`); };
  const bands: [string, number, string][] = [["Delta", 2, "deep sleep"], ["Theta", 6, "meditation"], ["Alpha", 10, "relaxed focus"], ["Beta", 18, "alertness"], ["Gamma", 40, "concentration"]];
  const pressKey = (k: string) => { ctx.current ??= new AudioContext(); const pcm = A.dtmf(k, 160, 0, 44100), c = ctx.current, buf = c.createBuffer(1, A.frames(pcm), 44100); buf.copyToChannel(pcm.channels[0] as Float32Array<ArrayBuffer>, 0); const n = c.createBufferSource(); n.buffer = buf; n.connect(c.destination); n.start(); setDigits((d) => d + k); };
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <Panel>
      <div className="grid gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button("primary", "min-w-32")} onClick={() => playing ? stop() : play()}>{playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{playing ? "Stop" : "Play"}</button>
          <button type="button" className={button("secondary")} onClick={save}><Download aria-hidden="true" />Save WAV</button>
          <span className="ml-auto inline-flex items-center gap-1.5 text-sm text-muted"><Volume2 className="size-4" aria-hidden="true" />Start quietly; loud tones can damage hearing and speakers.</span>
        </div>
        {slug === "binaural-beats" && <>
          <p className="flex items-center gap-2 rounded-xl bg-surface-2 p-3 text-sm"><Headphones className="size-5 shrink-0" aria-hidden="true" />Use headphones: the left ear hears {carrier - beat / 2} Hz and the right {carrier + beat / 2} Hz, and your brain perceives a {beat} Hz beat.</p>
          <fieldset><legend className="mb-1.5 text-sm font-semibold">Beat presets</legend><div className="flex flex-wrap gap-1.5">{bands.map(([name, hz, use]) => <button key={name} type="button" aria-pressed={beat === hz} onClick={() => change({ beat: hz })} className={button(beat === hz ? "primary" : "secondary", "flex-col leading-tight")}><span>{name} · {hz} Hz</span><span className="font-normal opacity-80">{use}</span></button>)}</div></fieldset>
          <p className={subtle}>The labels are traditional associations; research on their effects is mixed.</p>
        </>}
        {slug === "dtmf-generator" && <div className="grid max-w-72 grid-cols-4 gap-2" role="group" aria-label="Keypad">{["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"].map((k) => <button key={k} type="button" onClick={() => pressKey(k)} className="grid aspect-square place-items-center rounded-xl border border-line bg-surface-2 text-lg font-bold hover:bg-surface-3 active:scale-95">{k}<span className="text-[0.6rem] font-normal text-muted">{A.dtmfFrequencies[k].join("+")}</span></button>)}</div>}
        {slug === "frequency-sweep" && <p className={subtle}>A sweep plays every frequency from {from.toLocaleString()} to {to.toLocaleString()} Hz. Use it to test speakers and headphones, find room resonances, or check your hearing range; most adults stop hearing somewhere between 14 and 17 kHz.</p>}
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Settings" />
      <div className="grid gap-3 p-4">
        {slug === "binaural-beats" && <>
          <RangeField label="Carrier tone" value={carrier} min={60} max={600} step={10} unit=" Hz" onChange={(value) => change({ carrier: value })} />
          <RangeField label="Beat" value={beat} min={1} max={40} unit=" Hz" onChange={(value) => change({ beat: value })} />
          <RangeField label="Soft noise bed" value={noise} min={0} max={100} unit="%" onChange={(value) => change({ noise: value })} />
          <Field label="Length when saved"><select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{[60, 300, 600, 900, 1800].map((s) => <option key={s} value={s}>{s / 60} min ({formatBytes(s * 44100 * 4)})</option>)}</select></Field>
        </>}
        {slug === "dtmf-generator" && <>
          <Field label="Digits" hint="0–9, *, #, A–D. Anything else is a short pause."><input type="text" value={digits} onChange={(e) => setDigits(e.target.value)} className="font-mono" /></Field>
          <RangeField label="Tone length" value={toneMs} min={50} max={500} step={10} unit=" ms" onChange={setToneMs} />
        </>}
        {slug === "frequency-sweep" && <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From (Hz)"><input type="number" min={1} max={24000} value={from} onChange={(e) => setFrom(Math.max(1, e.target.valueAsNumber || 1))} /></Field>
            <Field label="To (Hz)"><input type="number" min={1} max={24000} value={to} onChange={(e) => setTo(Math.max(1, e.target.valueAsNumber || 1))} /></Field>
          </div>
          <Segmented label="Sweep" value={mode} options={[["log", "Logarithmic"], ["linear", "Linear"]]} onChange={(value) => change({ mode: value })} />
          <RangeField label="Length" value={seconds} min={1} max={60} unit=" s" onChange={setSeconds} />
        </>}
        <RangeField label="Volume" value={volume} min={1} max={100} unit="%" onChange={(value) => change({ volume: value })} />
      </div>
    </Panel>
  </div>;
}

// ---------------- Recorders: screen, webcam, voice ----------------
const now = () => performance.now();
const pickMime = (video: boolean) => (video ? ["video/mp4;codecs=avc1,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"] : ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"]).find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";

export function RecorderTool({ tool }: { tool: Tool }) {
  const kind = tool.slug === "screen-recorder" ? "screen" : tool.slug === "webcam-recorder" ? "webcam" : "voice";
  const [mic, setMic] = useState(true);
  const [systemAudio, setSystemAudio] = useState(true);
  const [mirror, setMirror] = useState(true);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const noScreen = kind === "screen" && !navigator.mediaDevices?.getDisplayMedia;
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [clip, setClip] = useState<{ blob: Blob; url: string; seconds: number; base: string } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");
  const recorder = useRef<MediaRecorder | null>(null), chunks = useRef<Blob[]>([]), started = useRef(0), preview = useRef<HTMLVideoElement>(null), meterRaf = useRef(0);
  useEffect(() => () => { stream?.getTracks().forEach((t) => t.stop()); cancelAnimationFrame(meterRaf.current); }, [stream]);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);
  useEffect(() => { if (!recording) return; const t = setInterval(() => setElapsed((now() - started.current) / 1000), 100); return () => clearInterval(t); }, [recording]);
  useEffect(() => { if (preview.current && stream) preview.current.srcObject = stream; }, [stream]);
  const meter = (s: MediaStream) => {
    if (!s.getAudioTracks().length) return;
    const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 512; ac.createMediaStreamSource(s).connect(an);
    const data = new Float32Array(an.fftSize);
    const loop = () => { an.getFloatTimeDomainData(data); let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v)); setLevel(peak); meterRaf.current = requestAnimationFrame(loop); };
    loop();
  };
  const getStream = async () => {
    if (kind === "screen") {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: systemAudio });
      if (!mic) return display;
      try {
        // Mix the microphone with any tab or system sound into one audio track.
        const voice = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        const ac = new AudioContext(), dest = ac.createMediaStreamDestination();
        for (const s of [display, voice]) if (s.getAudioTracks().length) ac.createMediaStreamSource(s).connect(dest);
        return new MediaStream([...display.getVideoTracks(), ...dest.stream.getAudioTracks()]);
      } catch { return display; }
    }
    if (kind === "webcam") return navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: mic });
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  };
  const prepare = async () => {
    setError("");
    try { const s = await getStream(); setStream(s); meter(s); s.getVideoTracks()[0]?.addEventListener("ended", () => stopRecording()); return s; }
    catch (e) { setError((e as Error)?.name === "NotAllowedError" ? "Permission was denied. Allow access in the browser’s address bar and try again." : (e as Error)?.name === "NotFoundError" ? `No ${kind === "voice" ? "microphone" : kind === "webcam" ? "camera" : "screen"} was found.` : "Recording couldn’t start in this browser."); return null; }
  };
  const start = async () => {
    const s = stream ?? await prepare(); if (!s) return;
    if (clip) { URL.revokeObjectURL(clip.url); setClip(null); }
    const mimeType = pickMime(kind !== "voice");
    const r = new MediaRecorder(s, mimeType ? { mimeType, videoBitsPerSecond: kind === "screen" ? 6_000_000 : 4_000_000 } : undefined);
    chunks.current = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    r.onstop = () => {
      const blob = new Blob(chunks.current, { type: r.mimeType || mimeType || "video/webm" });
      setClip({ blob, url: URL.createObjectURL(blob), seconds: (now() - started.current) / 1000, base: `${kind === "screen" ? "screen-recording" : kind === "webcam" ? "webcam" : "voice"}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}` });
      setRecording(false);
      if (kind === "screen") { s.getTracks().forEach((t) => t.stop()); setStream(null); }
    };
    r.start(1000); recorder.current = r; started.current = now(); setElapsed(0); setRecording(true);
  };
  const stopRecording = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  const ext = (clip?.blob.type ?? "").includes("mp4") ? (kind === "voice" ? "m4a" : "mp4") : kind === "voice" && clip?.blob.type.includes("ogg") ? "ogg" : "webm";
  const base = clip?.base ?? "recording";
  const saveAs = async (container: "mp4" | "mp3" | "wav") => {
    if (!clip) return;
    setSaving(container); setError("");
    try {
      if (container === "wav") {
        const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await clip.blob.arrayBuffer());
        downloadBlob(new Blob([A.encodeWav({ sampleRate: buf.sampleRate, channels: Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)) }) as BlobPart], { type: "audio/wav" }), base + ".wav");
      } else downloadBlob(await convert(new File([clip.blob], base + "." + ext, { type: clip.blob.type }), { container }), `${base}.${container}`);
    } catch (e) { setError(e instanceof Error ? e.message : "That format couldn’t be made in this browser."); }
    finally { setSaving(""); }
  };
  const Icon = kind === "screen" ? Monitor : kind === "webcam" ? Camera : Mic;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <div className={cx("relative grid place-items-center bg-black", kind === "voice" ? "min-h-40" : "aspect-video")}>
          {kind !== "voice" && stream && <video ref={preview} autoPlay muted playsInline className="size-full object-contain" style={kind === "webcam" && mirror ? { transform: "scaleX(-1)" } : undefined} />}
          {!stream && !clip && <div className="grid justify-items-center gap-2 p-6 text-center text-white/80"><Icon className="size-10" aria-hidden="true" /><p className="text-sm">{kind === "screen" ? "Press Record, then choose a screen, window, or tab." : kind === "webcam" ? "The camera is off." : "Press Record to start; your browser will ask for the microphone."}</p></div>}
          {kind === "voice" && stream && <div className="w-2/3"><div className="h-3 overflow-hidden rounded-full bg-white/15"><div className={cx("h-full rounded-full transition-[width] duration-75", level > 0.9 ? "bg-danger" : "bg-success")} style={{ width: `${Math.min(100, level * 110)}%` }} /></div><p className="mt-2 text-center text-xs text-white/70">Input level{level > 0.9 ? " · too loud, move back a little" : ""}</p></div>}
          {recording && <span className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-sm font-semibold text-white"><Circle className="size-3 animate-pulse fill-red-500 text-red-500" aria-hidden="true" />{clock(elapsed)}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line p-3">
          {recording ? <button type="button" className={button("primary")} onClick={stopRecording}><Square aria-hidden="true" />Stop</button>
            : <button type="button" className={button("primary")} disabled={noScreen} onClick={() => { void start(); }}><Circle className="fill-current" aria-hidden="true" />Record</button>}
          {/* Phones and tablets have no screen capture; say so up front instead of failing after a tap. (Rendered on the client only.) */}
          {noScreen && <p className="text-sm text-muted">This browser can’t record the screen. Use Chrome, Edge, Firefox, or Safari on a computer.</p>}
          {kind === "webcam" && !stream && !recording && <button type="button" className={button("secondary")} onClick={() => { void prepare(); }}><Camera aria-hidden="true" />Start camera</button>}
          {kind === "voice" && !stream && !recording && <button type="button" className={button("secondary")} onClick={() => { void prepare(); }}><Mic aria-hidden="true" />Test microphone</button>}
          {stream && !recording && kind !== "screen" && <button type="button" className={button("ghost")} onClick={() => { stream.getTracks().forEach((t) => t.stop()); setStream(null); cancelAnimationFrame(meterRaf.current); }}>Turn off</button>}
        </div>
      </Panel>
      {error && <Alert>{error}</Alert>}
      {clip && <Panel>
        <PanelHeader title={`Recording · ${clock(clip.seconds)} · ${formatBytes(clip.blob.size)}`}><button type="button" className={button("primary")} onClick={() => downloadBlob(clip.blob, `${base}.${ext}`)}><Download aria-hidden="true" />Download {ext.toUpperCase()}</button></PanelHeader>
        {kind === "voice" ? <audio src={clip.url} controls className="w-full p-3" /> : <video src={clip.url} controls playsInline className="max-h-[50svh] w-full bg-black" />}
        <div className="flex flex-wrap items-center gap-2 border-t border-line p-3 text-sm">
          <span className="text-muted">Also save as:</span>
          {kind !== "voice" && ext !== "mp4" && <button type="button" className={button("secondary")} disabled={!!saving} onClick={() => { void saveAs("mp4"); }}>{saving === "mp4" ? "Converting…" : "MP4"}</button>}
          {kind === "voice" && <button type="button" className={button("secondary")} disabled={!!saving} onClick={() => { void saveAs("mp3"); }}>{saving === "mp3" ? "Converting…" : "MP3"}</button>}
          {kind === "voice" && <button type="button" className={button("secondary")} disabled={!!saving} onClick={() => { void saveAs("wav"); }}>{saving === "wav" ? "Converting…" : "WAV"}</button>}
        </div>
      </Panel>}
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Options" />
      <div className="grid gap-2 p-4">
        {kind === "screen" && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={systemAudio} disabled={recording} onChange={(e) => setSystemAudio(e.target.checked)} />Include tab or system sound</label>}
        {kind !== "voice" && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={mic} disabled={recording || !!stream} onChange={(e) => setMic(e.target.checked)} />Record the microphone</label>}
        {kind === "webcam" && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />Mirror the preview (the recording isn’t mirrored)</label>}
        <p className={subtle}>{kind === "screen" ? "Works in desktop browsers. Stop from here or with the browser’s “Stop sharing” button." : kind === "voice" ? "Echo cancellation and noise suppression are on." : "Your camera’s best resolution up to 1080p is used."} Recordings stay in this tab until you download them; closing the tab discards them.</p>
      </div>
    </Panel>
  </div>;
}
