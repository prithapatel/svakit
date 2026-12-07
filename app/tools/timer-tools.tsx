"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, Flag, Pause, Play, Plus, RotateCcw, SkipForward } from "lucide-react";
import { formatClock } from "@/lib/utilities/audio";
import { button, cx, Field, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { CopyButton } from "./common";

/** True when a key press belongs to a form field or button rather than the page shortcut. */
export const fromControl = (event: Event, selector = "input, select, textarea, button") => event.target instanceof Element && Boolean(event.target.closest(selector));

/** Three short beeps through Web Audio (no sound file needed offline). */
function playAlarm(repeats = 3) {
  try {
    const context = new AudioContext();
    let last: OscillatorNode | null = null;
    for (let r = 0; r < repeats; r++) for (let i = 0; i < 3; i++) {
      const start = context.currentTime + r * 1 + i * 0.22, osc = context.createOscillator(), gain = context.createGain();
      osc.type = "sine"; osc.frequency.value = 880;
      gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(0.35, start + 0.01); gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      osc.connect(gain).connect(context.destination); osc.start(start); osc.stop(start + 0.2);
      last = osc;
    }
    // The beeps are scheduled ahead; release the audio device once the last one has played.
    if (last) last.onended = () => void context.close();
  } catch { /* No audio available */ }
}
function notify(title: string, body: string) {
  try { if ("Notification" in window && Notification.permission === "granted" && document.hidden) new Notification(title, { body }); } catch { /* ignore */ }
}

/** Re-renders about 10 times a second while active. */
function useTicker(active: boolean, interval = 100) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [active, interval]);
  return now;
}

/** Shows remaining time in the tab title, restoring it afterwards. */
function useTitle(text: string | null) {
  useEffect(() => {
    if (!text) return;
    const original = document.title;
    document.title = text;
    return () => { document.title = original; };
  }, [text]);
}

function Ring({ fraction, children, alert }: { fraction: number; children: React.ReactNode; alert?: boolean }) {
  const r = 46, c = 2 * Math.PI * r;
  return <div className="relative mx-auto aspect-square w-full max-w-80">
    <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth="5" className="stroke-surface-3" />
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, fraction)))} className={cx("transition-[stroke-dashoffset] duration-200", alert ? "stroke-danger" : "stroke-brand dark:stroke-accent")} />
    </svg>
    <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
  </div>;
}

function NotifyToggle() {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() => typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  if (permission === "unsupported") return null;
  // A full-width row that wraps, aligned with the controls above it.
  const row = "flex w-full items-start gap-3 rounded-xl border border-line px-3.5 py-3 text-left text-sm";
  if (permission === "granted") return <p className={cx(row, "bg-surface-2")}><Bell className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /><span>Notifications are on. You’ll be told when time is up, even in another tab.</span></p>;
  if (permission === "denied") return <p className={cx(row, "text-muted")}><BellOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>Notifications are blocked for this site. You’ll still hear the alarm while this tab is open.</span></p>;
  return <button type="button" className={cx(row, "font-semibold hover:border-line-strong hover:bg-surface-2")} onClick={() => { void Notification.requestPermission().then(setPermission); }}>
    <Bell className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span className="grid gap-0.5">Notify me when time is up<span className="font-normal text-muted">Works even when you’re in another tab.</span></span>
  </button>;
}

// --- Countdown timer (minutes) ---

const presets = [1, 3, 5, 10, 15, 25, 30, 45, 60];
export function TimerTool() {
  const [duration, setDuration] = useState(5 * 60000);
  const [end, setEnd] = useState<number | null>(null);
  const [pausedLeft, setPausedLeft] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);
  const [custom, setCustom] = useState({ h: "0", m: "5", s: "0" });
  const now = useTicker(end !== null);
  const left = end !== null ? Math.max(0, end - now) : pausedLeft ?? duration;
  const running = end !== null;

  // The timer ends at a known moment: schedule it on the clock instead of watching the countdown reach zero.
  useEffect(() => {
    if (end === null) return;
    const timer = setTimeout(() => { setEnd(null); setPausedLeft(null); setFinished(true); playAlarm(); notify("Time’s up", "Your timer has finished."); }, Math.max(0, end - Date.now()));
    return () => clearTimeout(timer);
  }, [end]);
  useTitle(running || pausedLeft !== null ? `${formatClock(left)} · Timer` : finished ? "⏰ Time’s up" : null);

  const choose = (ms: number) => { setDuration(ms); setEnd(null); setPausedLeft(null); setFinished(false); };
  const start = () => { setFinished(false); setEnd(Date.now() + (pausedLeft ?? duration)); setPausedLeft(null); };
  const pause = () => { setPausedLeft(left); setEnd(null); };
  const reset = () => { setEnd(null); setPausedLeft(null); setFinished(false); };
  const addMinute = () => { if (end !== null) setEnd(end + 60000); else if (pausedLeft !== null) setPausedLeft(pausedLeft + 60000); else setDuration(duration + 60000); };
  const applyCustom = () => { const ms = ((Number(custom.h) || 0) * 3600 + (Number(custom.m) || 0) * 60 + (Number(custom.s) || 0)) * 1000; if (ms > 0) choose(Math.min(ms, 100 * 3600000)); };

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (fromControl(event)) return;
      if (event.code === "Space") { event.preventDefault(); if (running) pause(); else start(); }
      if (event.key.toLowerCase() === "r") reset();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-5">
        <Ring fraction={left / (duration || 1)} alert={finished}>
          <div>
            <p role="timer" aria-live="off" className="text-[clamp(2.5rem,9vw,4.5rem)] font-bold tabular-nums">{finished ? "00:00" : formatClock(left)}</p>
            <p className="text-sm text-muted" aria-live="polite">{finished ? "Time’s up!" : running ? "Running" : pausedLeft !== null ? "Paused" : "Ready"}</p>
          </div>
        </Ring>
        <div className="flex flex-wrap justify-center gap-2">
          {running ? <button type="button" className={button("primary", "min-w-32")} onClick={pause}><Pause aria-hidden="true" />Pause</button>
            : <button type="button" className={button("primary", "min-w-32")} onClick={start}><Play aria-hidden="true" />{pausedLeft !== null ? "Resume" : finished ? "Restart" : "Start"}</button>}
          <button type="button" className={button("secondary")} onClick={addMinute}><Plus aria-hidden="true" />1 min</button>
          <button type="button" className={button("secondary")} onClick={reset}><RotateCcw aria-hidden="true" />Reset</button>
        </div>
        <p className={cx(subtle, "text-center")}>Space starts and pauses · R resets. The timer keeps time even if the tab sleeps.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Set the time" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <div className="grid grid-cols-3 gap-2">
          {presets.map((minutes) => <button key={minutes} type="button" aria-pressed={duration === minutes * 60000 && !running && pausedLeft === null} className={button(duration === minutes * 60000 ? "primary" : "secondary")} onClick={() => choose(minutes * 60000)}>{minutes} min</button>)}
        </div>
        <form className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] items-end gap-2" onSubmit={(event) => { event.preventDefault(); applyCustom(); }}>
          {(["h", "m", "s"] as const).map((unit) => <Field key={unit} label={{ h: "Hours", m: "Minutes", s: "Seconds" }[unit]}><input type="number" min={0} max={unit === "h" ? 99 : 59} value={custom[unit]} onChange={(event) => setCustom({ ...custom, [unit]: event.target.value })} /></Field>)}
          <button type="submit" className={button("secondary")}>Set</button>
        </form>
        <NotifyToggle />
      </div>
    </Panel>
  </div>;
}

// --- Countdown to a date ---

const pad = (n: number) => String(n).padStart(2, "0");
export function CountdownTool() {
  const [saved] = useState(() => { try { return JSON.parse(localStorage.getItem("svakit-countdown") ?? "null") as { title: string; target: string } | null; } catch { return null; } });
  const [title, setTitle] = useState(saved?.title ?? "New Year");
  const [target, setTarget] = useState(saved?.target ?? `${new Date().getFullYear() + 1}-01-01T00:00`);
  const now = useTicker(true, 250);
  useEffect(() => { try { localStorage.setItem("svakit-countdown", JSON.stringify({ title, target })); } catch { /* ignore */ } }, [title, target]);
  const when = new Date(target).getTime();
  const diff = Number.isNaN(when) ? 0 : when - now;
  const past = diff < 0, abs = Math.abs(diff);
  const parts: [string, number][] = [["days", Math.floor(abs / 86400000)], ["hours", Math.floor(abs % 86400000 / 3600000)], ["minutes", Math.floor(abs % 3600000 / 60000)], ["seconds", Math.floor(abs % 60000 / 1000)]];
  useTitle(Number.isNaN(when) ? null : `${parts[0][1]}d ${pad(parts[1][1])}:${pad(parts[2][1])}:${pad(parts[3][1])} · ${title}`);
  const quick: [string, () => string][] = [
    ["New Year", () => `${new Date().getFullYear() + 1}-01-01T00:00`],
    ["In 1 hour", () => { const d = new Date(Date.now() + 3600000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }],
    ["Friday 5 pm", () => { const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || (d.getHours() >= 17 ? 7 : 0))); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T17:00`; }],
  ];

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-6 text-center">
        <p className="text-xl font-bold [overflow-wrap:anywhere]">{title || "Countdown"}</p>
        <div role="timer" aria-label={`${past ? "Since" : "Until"} ${title}: ${parts.map(([u, v]) => `${v} ${u}`).join(", ")}`} className="grid grid-cols-4 gap-2 sm:gap-4">
          {parts.map(([unit, value]) => <div key={unit} className="rounded-2xl bg-surface-2 px-1 py-4">
            <p className="text-[clamp(1.8rem,7vw,3.5rem)] leading-none font-bold tabular-nums">{unit === "days" ? value.toLocaleString() : pad(value)}</p>
            <p className="mt-2 text-xs font-semibold tracking-wide text-muted uppercase">{unit}</p>
          </div>)}
        </div>
        <p className="text-sm text-muted">{Number.isNaN(when) ? "Pick a date and time." : past ? `${title || "The event"} was ${new Date(when).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}. Counting time since.` : `Until ${new Date(when).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}`}</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Event" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <Field label="Name"><input type="text" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} /></Field>
        <Field label="Date and time" hint="In your time zone. Saved on this device."><input type="datetime-local" value={target} onChange={(event) => setTarget(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">{quick.map(([label, make]) => <button key={label} type="button" className={button("secondary")} onClick={() => { setTarget(make()); if (label === "New Year") setTitle("New Year"); }}>{label}</button>)}</div>
      </div>
    </Panel>
  </div>;
}

// --- Stopwatch ---

export function StopwatchTool() {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [banked, setBanked] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const now = useTicker(startedAt !== null, 33);
  const elapsed = banked + (startedAt !== null ? now - startedAt : 0);
  const running = startedAt !== null;
  const toggle = useCallback(() => {
    if (startedAt !== null) { setBanked((b) => b + Date.now() - startedAt); setStartedAt(null); } else setStartedAt(Date.now());
  }, [startedAt]);
  const lap = useCallback(() => { if (startedAt !== null) setLaps((l) => [...l, banked + Date.now() - startedAt]); }, [startedAt, banked]);
  const reset = () => { setStartedAt(null); setBanked(0); setLaps([]); };
  useTitle(running ? `${formatClock(elapsed)} · Stopwatch` : null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (fromControl(event)) return;
      if (event.code === "Space") { event.preventDefault(); toggle(); }
      else if (event.key.toLowerCase() === "l") lap();
      else if (event.key.toLowerCase() === "r" && !running) reset();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [toggle, lap, running]);

  const splits = laps.map((t, i) => t - (i ? laps[i - 1] : 0));
  const best = splits.length > 1 ? Math.min(...splits) : -1, worst = splits.length > 1 ? Math.max(...splits) : -1;
  const csv = ["Lap,Lap time,Total", ...laps.map((t, i) => `${i + 1},${formatClock(splits[i], true)},${formatClock(t, true)}`)].join("\n");

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-6">
        <p role="timer" aria-live="off" className="text-center text-[clamp(2.8rem,11vw,5.5rem)] leading-none font-bold tabular-nums">{formatClock(elapsed, true)}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className={button("primary", "min-w-32")} onClick={toggle}>{running ? <><Pause aria-hidden="true" />Stop</> : <><Play aria-hidden="true" />{elapsed ? "Resume" : "Start"}</>}</button>
          <button type="button" className={button("secondary")} disabled={!running} onClick={lap}><Flag aria-hidden="true" />Lap</button>
          <button type="button" className={button("secondary")} disabled={running || !elapsed} onClick={reset}><RotateCcw aria-hidden="true" />Reset</button>
        </div>
        <p className={cx(subtle, "text-center")}>Space starts and stops · L records a lap · R resets.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={`Laps (${laps.length})`}><CopyButton text={laps.length ? csv : null} label="Copy CSV" /></PanelHeader>
      {laps.length ? <ol className="max-h-[60svh] divide-y divide-line overflow-y-auto" aria-label="Laps, newest first">
        {[...laps].map((total, i) => ({ total, i })).reverse().map(({ total, i }) => <li key={i} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-sm tabular-nums">
          <span className="text-muted">#{i + 1}</span>
          <span className={cx("font-semibold", splits[i] === best && "text-success", splits[i] === worst && "text-danger")}>{formatClock(splits[i], true)}{splits[i] === best ? " · fastest" : splits[i] === worst ? " · slowest" : ""}</span>
          <span className="text-muted">{formatClock(total, true)}</span>
        </li>)}
      </ol> : <p className={cx(subtle, "p-4")}>Press Lap while running to record split times.</p>}
    </Panel>
  </div>;
}

// --- Pomodoro ---

type Phase = "focus" | "short" | "long";
export function PomodoroTool() {
  const [lengths, setLengths] = useState({ focus: 25, short: 5, long: 15, every: 4 });
  const [phase, setPhase] = useState<Phase>("focus");
  const [end, setEnd] = useState<number | null>(null);
  const [pausedLeft, setPausedLeft] = useState<number | null>(null);
  const [done, setDone] = useState(0);
  const [auto, setAuto] = useState(true);
  const [task, setTask] = useState("");
  const now = useTicker(end !== null, 250);
  const total = lengths[phase] * 60000;
  const left = end !== null ? Math.max(0, end - now) : pausedLeft ?? total;

  const next = useCallback((completed: boolean) => {
    const count = completed && phase === "focus" ? done + 1 : done;
    if (completed && phase === "focus") setDone(count);
    const upcoming: Phase = phase === "focus" ? (count > 0 && count % lengths.every === 0 ? "long" : "short") : "focus";
    setPhase(upcoming); setPausedLeft(null);
    setEnd(auto && completed ? Date.now() + lengths[upcoming] * 60000 : null);
  }, [phase, done, lengths, auto]);

  // The phase ends at a known moment: schedule it on the clock instead of watching the countdown reach zero.
  useEffect(() => {
    if (end === null) return;
    const timer = setTimeout(() => {
      playAlarm(2);
      notify(phase === "focus" ? "Focus session done" : "Break’s over", phase === "focus" ? "Time for a break." : "Back to focus.");
      next(true);
    }, Math.max(0, end - Date.now()));
    return () => clearTimeout(timer);
  }, [end, phase, next]);
  useTitle(end !== null || pausedLeft !== null ? `${formatClock(left)} · ${phase === "focus" ? "Focus" : "Break"}` : null);

  const label: Record<Phase, string> = { focus: "Focus", short: "Short break", long: "Long break" };
  const running = end !== null;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-5">
        <Segmented label="Session" value={phase} options={[["focus", "Focus"], ["short", "Short break"], ["long", "Long break"]]} onChange={(value) => { setPhase(value); setEnd(null); setPausedLeft(null); }} />
        <Ring fraction={left / total}>
          <div>
            <p className="text-sm font-semibold text-muted">{label[phase]}{task && phase === "focus" ? ` · ${task}` : ""}</p>
            <p role="timer" className="text-[clamp(2.5rem,9vw,4.5rem)] font-bold tabular-nums">{formatClock(left)}</p>
            <p className="text-sm text-muted" aria-live="polite">{done} {done === 1 ? "session" : "sessions"} done today</p>
          </div>
        </Ring>
        <div className="flex flex-wrap justify-center gap-2">
          {running ? <button type="button" className={button("primary", "min-w-32")} onClick={() => { setPausedLeft(left); setEnd(null); }}><Pause aria-hidden="true" />Pause</button>
            : <button type="button" className={button("primary", "min-w-32")} onClick={() => { setEnd(Date.now() + left); setPausedLeft(null); }}><Play aria-hidden="true" />{pausedLeft !== null ? "Resume" : "Start"}</button>}
          <button type="button" className={button("secondary")} onClick={() => next(false)}><SkipForward aria-hidden="true" />Skip</button>
          <button type="button" className={button("secondary")} onClick={() => { setEnd(null); setPausedLeft(null); }}><RotateCcw aria-hidden="true" />Reset</button>
        </div>
        <div role="img" className="flex justify-center gap-1.5" aria-label={`${done % lengths.every} of ${lengths.every} focus sessions before a long break`}>
          {Array.from({ length: lengths.every }, (_, i) => <span key={i} className={cx("size-3 rounded-full", i < done % lengths.every ? "bg-brand dark:bg-accent" : "bg-surface-3")} />)}
        </div>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Settings" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <Field label="Working on (optional)"><input type="text" value={task} maxLength={60} placeholder="Write the report" onChange={(event) => setTask(event.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          {([["focus", "Focus (min)"], ["short", "Short break"], ["long", "Long break"], ["every", "Long break every"]] as const).map(([key, text]) =>
            <Field key={key} label={text}><input type="number" min={1} max={key === "every" ? 12 : 180} value={lengths[key]} onChange={(event) => { const v = Math.max(1, Math.min(key === "every" ? 12 : 180, Number(event.target.value) || 1)); setLengths({ ...lengths, [key]: v }); if (!running && key === phase) setPausedLeft(null); }} /></Field>)}
        </div>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} />Start the next session automatically</label>
        <NotifyToggle />
        <p className={subtle}>The Pomodoro technique: focus for 25 minutes, rest for 5, and take a longer break after four rounds.</p>
      </div>
    </Panel>
  </div>;
}
