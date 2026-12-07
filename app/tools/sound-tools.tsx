"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Hand, Minus, Pause, Play, Plus, Timer, Volume2 } from "lucide-react";
import { fillNoise, nearestNote, noteFrequency, noteName, scheduleBeats, tapTempo, tempoName } from "@/lib/utilities/audio";
import type { NoiseColor } from "@/lib/utilities/audio";
import { button, cx, Field, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { fromControl } from "./timer-tools";

function useAudioContext() {
  const ref = useRef<AudioContext | null>(null);
  useEffect(() => () => { void ref.current?.close(); }, []);
  return useCallback(() => {
    if (!ref.current || ref.current.state === "closed") ref.current = new AudioContext();
    if (ref.current.state === "suspended") void ref.current.resume();
    return ref.current;
  }, []);
}

/** A moment `minutes` from now (kept outside components: reading the clock is a side effect). */
const minutesFromNow = (minutes: number) => Date.now() + minutes * 60000;
const volumeGain = (percent: number) => (percent / 100) ** 2; // perceived loudness is closer to the square

// --- Metronome ---

export function MetronomeTool() {
  const getContext = useAudioContext();
  const [bpm, setBpm] = useState(100);
  const [beats, setBeats] = useState(4);
  const [subdivision, setSubdivision] = useState(1);
  const [volume, setVolume] = useState(70);
  const [accent, setAccent] = useState(true);
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState(-1);
  const taps = useRef<number[]>([]);
  const settings = useRef({ bpm, beats, subdivision, volume, accent });
  useEffect(() => { settings.current = { bpm, beats, subdivision, volume, accent }; }, [bpm, beats, subdivision, volume, accent]);

  useEffect(() => {
    if (!running) return;
    const context = getContext();
    let state = { nextTime: context.currentTime + 0.1, nextBeat: 0 };
    const visual: number[] = [];
    // Look ahead 120 ms every 25 ms and schedule clicks on the audio clock, which never drifts.
    const timer = setInterval(() => {
      const s = settings.current;
      const window = scheduleBeats(context.currentTime, context.currentTime + 0.12, state.nextTime, state.nextBeat, s.bpm, s.beats, s.subdivision);
      for (const beat of window.beats) {
        const osc = context.createOscillator(), gain = context.createGain();
        const strong = s.accent && beat.beat === 0 && beat.sub === 0;
        osc.frequency.value = strong ? 1500 : beat.sub ? 600 : 1000;
        const level = volumeGain(s.volume) * (beat.sub ? 0.45 : 1);
        gain.gain.setValueAtTime(level, beat.time); gain.gain.exponentialRampToValueAtTime(0.0001, beat.time + 0.05);
        osc.connect(gain).connect(context.destination); osc.start(beat.time); osc.stop(beat.time + 0.06);
        if (beat.sub === 0) visual.push(beat.time, beat.beat);
      }
      state = { nextTime: window.nextTime, nextBeat: window.nextBeat };
      while (visual.length && visual[0] <= context.currentTime) { setCurrent(visual[1]); visual.splice(0, 2); }
    }, 25);
    return () => { clearInterval(timer); setCurrent(-1); };
  }, [running, getContext]);

  const tap = () => {
    const now = performance.now();
    if (taps.current.length && now - taps.current.at(-1)! > 2000) taps.current = [];
    taps.current.push(now);
    const tempo = tapTempo(taps.current);
    if (tempo) setBpm(Math.min(300, Math.max(20, tempo)));
  };
  const setTempo = (value: number) => setBpm(Math.min(300, Math.max(20, Math.round(value))));
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (fromControl(event)) return;
      if (event.code === "Space") { event.preventDefault(); setRunning((r) => !r); }
      if (event.key.toLowerCase() === "t") tap();
      if (event.key === "ArrowUp") setBpm((b) => Math.min(300, b + 1));
      if (event.key === "ArrowDown") setBpm((b) => Math.max(20, b - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-6">
        <div className="flex justify-center gap-2" aria-hidden="true">
          {Array.from({ length: beats }, (_, i) => <span key={i} className={cx("size-5 rounded-full transition-transform duration-75", current === i ? (i === 0 && accent ? "scale-125 bg-danger" : "scale-125 bg-brand dark:bg-accent") : "bg-surface-3")} />)}
        </div>
        <div className="text-center">
          <p className="text-[clamp(3rem,12vw,5.5rem)] leading-none font-bold tabular-nums" aria-live="polite">{bpm}</p>
          <p className="mt-1 text-sm text-muted">BPM · {tempoName(bpm)}</p>
        </div>
        <div className="flex items-center justify-center gap-2">
          <button type="button" className={button("secondary")} aria-label="Slower" onClick={() => setTempo(bpm - 1)}><Minus aria-hidden="true" /></button>
          <input type="range" aria-label="Tempo" min={20} max={300} value={bpm} onChange={(event) => setTempo(Number(event.target.value))} className="range w-full max-w-sm" style={{ "--fill": (bpm - 20) / 280 * 100 + "%" } as React.CSSProperties} />
          <button type="button" className={button("secondary")} aria-label="Faster" onClick={() => setTempo(bpm + 1)}><Plus aria-hidden="true" /></button>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className={button("primary", "min-w-32")} onClick={() => setRunning(!running)}>{running ? <><Pause aria-hidden="true" />Stop</> : <><Play aria-hidden="true" />Start</>}</button>
          <button type="button" className={button("secondary")} onClick={tap}><Hand aria-hidden="true" />Tap tempo</button>
        </div>
        <p className={cx(subtle, "text-center")}>Space starts and stops · T taps the tempo · ↑ ↓ change it by 1.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Settings" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <Field label="Beats per bar"><select value={beats} onChange={(event) => setBeats(Number(event.target.value))}>{[1, 2, 3, 4, 5, 6, 7, 9, 12].map((n) => <option key={n} value={n}>{n} ({n === 4 ? "4/4" : n === 3 ? "3/4 waltz" : n === 6 ? "6/8" : n + " beats"})</option>)}</select></Field>
        <Segmented label="Clicks per beat" value={String(subdivision)} options={[["1", "♩"], ["2", "♪♪"], ["3", "Triplets"], ["4", "♬♬"]]} onChange={(value) => setSubdivision(Number(value))} />
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={accent} onChange={(event) => setAccent(event.target.checked)} />Accent the first beat</label>
        <RangeField label="Volume" value={volume} min={0} max={100} unit="%" onChange={setVolume} />
        <div className="flex flex-wrap gap-2">{[60, 80, 100, 120, 140].map((preset) => <button key={preset} type="button" className={button("secondary")} onClick={() => setBpm(preset)}>{preset}</button>)}</div>
      </div>
    </Panel>
  </div>;
}

// --- Noise ---

const colors: { id: NoiseColor; name: string; note: string }[] = [
  { id: "white", name: "White", note: "Bright hiss, like TV static. Masks speech well." },
  { id: "pink", name: "Pink", note: "Softer and balanced, like steady rain. Popular for sleep." },
  { id: "brown", name: "Brown", note: "Deep rumble, like a waterfall or distant thunder." },
];

export function NoiseTool() {
  const getContext = useAudioContext();
  const [color, setColor] = useState<NoiseColor>("pink");
  const [volume, setVolume] = useState(40);
  const [playing, setPlaying] = useState(false);
  const [sleep, setSleep] = useState(0);
  const [sleepEnd, setSleepEnd] = useState<number | null>(null);
  const [left, setLeft] = useState("");
  const nodes = useRef<{ source: AudioBufferSourceNode; gain: GainNode } | null>(null);

  const stop = () => {
    const current = nodes.current;
    if (current) { const t = current.gain.context.currentTime; current.gain.gain.setTargetAtTime(0, t, 0.3); current.source.stop(t + 1.5); nodes.current = null; }
    setPlaying(false); setSleepEnd(null);
  };
  const start = (which = color) => {
    const context = getContext();
    nodes.current?.source.stop();
    const buffer = context.createBuffer(1, context.sampleRate * 8, context.sampleRate);
    fillNoise(buffer.getChannelData(0), which);
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer; source.loop = true;
    gain.gain.setValueAtTime(0, context.currentTime); gain.gain.setTargetAtTime(volumeGain(volume), context.currentTime, 0.4); // fade in
    source.connect(gain).connect(context.destination); source.start();
    nodes.current = { source, gain };
    setPlaying(true);
    setSleepEnd(sleep ? minutesFromNow(sleep) : null);
  };
  useEffect(() => { const n = nodes.current; if (n) n.gain.gain.setTargetAtTime(volumeGain(volume), n.gain.context.currentTime, 0.1); }, [volume]);
  useEffect(() => () => { nodes.current?.source.stop(); }, []);
  useEffect(() => {
    if (!sleepEnd) return;
    const timer = setInterval(() => {
      const remaining = sleepEnd - Date.now();
      if (remaining <= 0) { stop(); setLeft(""); return; }
      setLeft(`${Math.floor(remaining / 60000)}:${String(Math.floor(remaining % 60000 / 1000)).padStart(2, "0")}`);
    }, 500);
    return () => clearInterval(timer);
  });

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-5">
        <div role="radiogroup" aria-label="Noise color" className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-3">
          {colors.map((c) => <button key={c.id} type="button" role="radio" aria-checked={color === c.id} onClick={() => { setColor(c.id); if (playing) start(c.id); }}
            className={cx("grid grid-cols-[minmax(0,1fr)] gap-1 rounded-2xl border-2 p-4 text-left", color === c.id ? "border-brand bg-surface-2 dark:border-accent" : "border-line hover:border-line-strong")}>
            <span className="font-bold">{c.name} noise</span><span className="text-sm text-muted">{c.note}</span>
          </button>)}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button type="button" className={button("primary", "min-w-36")} onClick={() => playing ? stop() : start()}>{playing ? <><Pause aria-hidden="true" />Stop</> : <><Play aria-hidden="true" />Play</>}</button>
          {playing && <p role="status" className="inline-flex items-center gap-1.5 text-sm text-muted"><Volume2 className="size-4" aria-hidden="true" />Playing {color} noise{left && ` · stops in ${left}`}</p>}
        </div>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Settings" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <RangeField label="Volume" value={volume} min={0} max={100} unit="%" onChange={setVolume} />
        <Field label="Sleep timer" hint="Fades out and stops after this long."><select value={sleep} onChange={(event) => { setSleep(Number(event.target.value)); setSleepEnd(playing && Number(event.target.value) ? minutesFromNow(Number(event.target.value)) : null); }}>
          <option value={0}>Off</option>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
        </select></Field>
        <p className={subtle + " flex gap-2"}><Timer className="mt-0.5 size-4 shrink-0" aria-hidden="true" />Keep the volume low for long listening. Noise is generated on this device, so it works offline.</p>
      </div>
    </Panel>
  </div>;
}

// --- Tone generator ---

export function ToneTool() {
  const getContext = useAudioContext();
  const [frequency, setFrequency] = useState(440);
  const [wave, setWave] = useState<OscillatorType>("sine");
  const [volume, setVolume] = useState(30);
  const [playing, setPlaying] = useState(false);
  const [balance, setBalance] = useState(0);
  const nodes = useRef<{ osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode } | null>(null);

  const start = () => {
    const context = getContext();
    const osc = context.createOscillator(), gain = context.createGain(), pan = context.createStereoPanner();
    osc.type = wave; osc.frequency.value = frequency; pan.pan.value = balance;
    gain.gain.setValueAtTime(0, context.currentTime); gain.gain.linearRampToValueAtTime(volumeGain(volume), context.currentTime + 0.03);
    osc.connect(gain).connect(pan).connect(context.destination); osc.start();
    nodes.current = { osc, gain, pan }; setPlaying(true);
  };
  const stop = () => {
    const n = nodes.current;
    if (n) { const t = n.gain.context.currentTime; n.gain.gain.setTargetAtTime(0, t, 0.02); n.osc.stop(t + 0.2); nodes.current = null; }
    setPlaying(false);
  };
  useEffect(() => { const n = nodes.current; if (n) n.osc.frequency.setTargetAtTime(frequency, n.osc.context.currentTime, 0.01); }, [frequency]);
  useEffect(() => { if (nodes.current) nodes.current.osc.type = wave; }, [wave]);
  useEffect(() => { const n = nodes.current; if (n) n.gain.gain.setTargetAtTime(volumeGain(volume), n.gain.context.currentTime, 0.02); }, [volume]);
  useEffect(() => { const n = nodes.current; if (n) n.pan.pan.value = balance; }, [balance]);
  useEffect(() => () => { nodes.current?.osc.stop(); }, []);

  // A logarithmic slider: equal steps feel like equal changes in pitch.
  const toSlider = (f: number) => Math.log(f / 20) / Math.log(20000 / 20) * 1000;
  const fromSlider = (v: number) => Math.round(20 * (20000 / 20) ** (v / 1000) * 10) / 10;
  const note = nearestNote(frequency);
  const notes = [48, 55, 57, 60, 64, 67, 69, 72, 81];

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-6">
        <div className="text-center">
          <p className="text-[clamp(2.6rem,10vw,4.5rem)] leading-none font-bold tabular-nums">{frequency.toLocaleString("en-US", { maximumFractionDigits: 1 })} <span className="text-[0.45em] text-muted">Hz</span></p>
          <p className="mt-1 text-sm text-muted">Nearest note {note.name}{note.cents ? ` (${note.cents > 0 ? "+" : ""}${note.cents} cents)` : ""}</p>
        </div>
        <input type="range" aria-label="Frequency" className="range" min={0} max={1000} step={0.1} value={toSlider(frequency)} style={{ "--fill": toSlider(frequency) / 10 + "%" } as React.CSSProperties} onChange={(event) => setFrequency(fromSlider(Number(event.target.value)))} />
        <div className="flex flex-wrap items-end justify-center gap-2">
          <Field label="Exact frequency (Hz)" className="w-40"><input type="number" min={1} max={22000} step={0.1} value={frequency} onChange={(event) => setFrequency(Math.min(22000, Math.max(1, Number(event.target.value) || 1)))} /></Field>
          <button type="button" className={button("secondary")} aria-label="÷2, down an octave" onClick={() => setFrequency(Math.max(1, Math.round(frequency / 2 * 10) / 10))}>÷2</button>
          <button type="button" className={button("secondary")} aria-label="×2, up an octave" onClick={() => setFrequency(Math.min(22000, frequency * 2))}>×2</button>
          <button type="button" className={button("primary", "min-w-32")} onClick={() => playing ? stop() : start()}>{playing ? <><Pause aria-hidden="true" />Stop</> : <><Play aria-hidden="true" />Play</>}</button>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">{notes.map((midi) => <button key={midi} type="button" className={button("secondary")} onClick={() => setFrequency(Math.round(noteFrequency(midi) * 100) / 100)}>{noteName(midi)}</button>)}</div>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Sound" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <Segmented label="Waveform" value={wave} options={[["sine", "Sine"], ["square", "Square"], ["sawtooth", "Saw"], ["triangle", "Triangle"]]} onChange={setWave} />
        <RangeField label="Volume" value={volume} min={0} max={100} unit="%" onChange={setVolume} />
        <RangeField label="Left ↔ right" value={Math.round(balance * 100)} min={-100} max={100} unit="" onChange={(value) => setBalance(value / 100)} />
        <p className={subtle}>Start quietly: very high and very low tones can be uncomfortable, and many speakers can’t play below about 60 Hz.</p>
      </div>
    </Panel>
  </div>;
}
