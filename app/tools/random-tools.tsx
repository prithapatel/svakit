"use client";

import { useState } from "react";
import { Coins, Dices, Lock, LockOpen, RefreshCw, Shuffle, Trash2, Trophy, Users } from "lucide-react";
import { CalcError } from "@/lib/calc/engine";
import { makeTeams, pickItems, randomColor, randomInt, randomNames, randomNumbers, rollDice, secureRandom } from "@/lib/utilities/random";
import type { NameGender } from "@/lib/utilities/random";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { CopyButton } from "./common";

const message = (cause: unknown) => cause instanceof CalcError ? cause.message : "Something went wrong.";
const fairness = <p className={subtle}>Uses your browser’s cryptographic random generator, the same kind used for passwords, so every outcome is equally likely.</p>;

// --- Dice and coins ---

const dieFaces = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
type Roll = { label: string; detail: string; total: string; at: number };

export function DiceTool() {
  const [mode, setMode] = useState<"dice" | "coin">("dice");
  const [notation, setNotation] = useState("2d6");
  const [coins, setCoins] = useState(1);
  const [last, setLast] = useState<{ faces: string[]; total: string; sub: string } | null>(null);
  const [history, setHistory] = useState<Roll[]>([]);
  const [error, setError] = useState("");
  const [spin, setSpin] = useState(0);

  const roll = () => {
    setError(""); setSpin((s) => s + 1);
    try {
      if (mode === "coin") {
        const flips = Array.from({ length: coins }, () => (randomInt(0, 1) ? "Heads" : "Tails"));
        const heads = flips.filter((f) => f === "Heads").length;
        const total = coins === 1 ? flips[0] : `${heads} heads, ${coins - heads} tails`;
        setLast({ faces: flips.map((f) => f === "Heads" ? "H" : "T"), total, sub: coins === 1 ? "" : flips.join(", ") });
        setHistory((h) => [{ label: `${coins} coin${coins > 1 ? "s" : ""}`, detail: flips.map((f) => f[0]).join(" "), total, at: Date.now() }, ...h].slice(0, 30));
        return;
      }
      const result = rollDice(notation);
      const faces = result.groups.flatMap((g) => g.rolls.map((r) => g.sides === 6 ? dieFaces[r - 1] : String(r)));
      const detail = result.groups.map((g) => `${g.sign < 0 ? "−" : ""}[${g.rolls.join(", ")}]`).join(" ") + (result.modifier ? ` ${result.modifier > 0 ? "+" : "−"} ${Math.abs(result.modifier)}` : "");
      setLast({ faces, total: String(result.total), sub: `${detail} · range ${result.min}–${result.max}` });
      setHistory((h) => [{ label: notation, detail, total: String(result.total), at: Date.now() }, ...h].slice(0, 30));
    } catch (cause) { setError(message(cause)); }
  };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-5">
        <Segmented label="Roll" value={mode} options={[["dice", <><Dices key="i" aria-hidden="true" />Dice</>], ["coin", <><Coins key="i" aria-hidden="true" />Coin flip</>]]} onChange={(value) => { setMode(value); setLast(null); }} />
        {mode === "dice" ? <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <Field label="Dice" hint="Dice notation: 2d6 is two six-sided dice, d20+3 adds 3, 4d6-1 subtracts 1."><input type="text" value={notation} spellCheck={false} onChange={(event) => setNotation(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") roll(); }} className="font-mono" /></Field>
          <div className="flex flex-wrap gap-1.5">{["d4", "d6", "2d6", "d8", "d10", "d12", "d20", "d100", "4d6", "3d6+2"].map((n) => <button key={n} type="button" className={button(notation === n ? "primary" : "secondary", undefined, "sm")} onClick={() => setNotation(n)}>{n}</button>)}</div>
        </div> : <Field label="Coins"><select value={coins} onChange={(event) => setCoins(Number(event.target.value))}>{[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>}
        <button type="button" className={button("primary", undefined, "xl")} onClick={roll}>{mode === "dice" ? <><Dices aria-hidden="true" />Roll</> : <><Coins aria-hidden="true" />Flip</>}</button>
        {error && <Alert>{error}</Alert>}
        <div aria-live="polite" className="grid min-h-40 place-items-center rounded-2xl bg-surface-2 p-4 text-center">
          {last ? <div key={spin} className="grid grid-cols-[minmax(0,1fr)] gap-3 motion-safe:animate-[pop_0.25s_ease-out]">
            <div className="flex flex-wrap justify-center gap-2" aria-hidden="true">{last.faces.slice(0, 40).map((face, i) => <span key={i} className={cx("grid min-w-12 place-items-center rounded-xl bg-surface px-2 py-1 font-bold shadow-sm", face.length === 1 && /[⚀-⚅]/.test(face) ? "text-5xl leading-none" : "text-2xl")}>{face}</span>)}</div>
            <p className="text-4xl font-bold tabular-nums">{last.total}</p>
            {last.sub && <p className="text-sm text-muted">{last.sub}</p>}
          </div> : <p className="text-muted">Press {mode === "dice" ? "Roll" : "Flip"}.</p>}
        </div>
        {fairness}
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="History">{history.length > 0 && <button type="button" className={linkButton} onClick={() => setHistory([])}><Trash2 aria-hidden="true" />Clear</button>}</PanelHeader>
      {history.length ? <ol className="max-h-[60svh] divide-y divide-line overflow-y-auto">{history.map((h) => <li key={h.at} className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span className="min-w-0"><span className="font-mono text-muted">{h.label}</span> <span className="text-muted [overflow-wrap:anywhere]">{h.detail}</span></span><strong className="tabular-nums">{h.total}</strong></li>)}</ol>
        : <p className={cx(subtle, "p-4")}>Your rolls appear here.</p>}
    </Panel>
  </div>;
}

// --- Random number ---

export function RandomNumberTool() {
  const [o, setO] = useState({ min: "1", max: "100", count: "1", decimals: "0", unique: true, sort: "none" as "none" | "asc" | "desc" });
  const [result, setResult] = useState<number[]>([]);
  const [error, setError] = useState("");
  const generate = () => {
    setError("");
    try { setResult(randomNumbers({ min: Number(o.min), max: Number(o.max), count: Math.round(Number(o.count)), decimals: Math.min(6, Math.max(0, Math.round(Number(o.decimals)))), unique: o.unique, sort: o.sort })); }
    catch (cause) { setResult([]); setError(message(cause)); }
  };
  const text = result.map((n) => n.toFixed(Number(o.decimals))).join(", ");
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Range" />
      <form className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4" onSubmit={(event) => { event.preventDefault(); generate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><input type="number" value={o.min} onChange={(event) => setO({ ...o, min: event.target.value })} /></Field>
          <Field label="To"><input type="number" value={o.max} onChange={(event) => setO({ ...o, max: event.target.value })} /></Field>
          <Field label="How many"><input type="number" min={1} max={10000} value={o.count} onChange={(event) => setO({ ...o, count: event.target.value })} /></Field>
          <Field label="Decimals"><input type="number" min={0} max={6} value={o.decimals} onChange={(event) => setO({ ...o, decimals: event.target.value })} /></Field>
        </div>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={o.unique} onChange={(event) => setO({ ...o, unique: event.target.checked })} />No repeats</label>
        <Field label="Order"><select value={o.sort} onChange={(event) => setO({ ...o, sort: event.target.value as "none" })}><option value="none">As drawn</option><option value="asc">Smallest first</option><option value="desc">Largest first</option></select></Field>
        <div className="flex flex-wrap gap-1.5">{[["1–10", "1", "10"], ["1–100", "1", "100"], ["1–6", "1", "6"], ["Lottery 6 of 49", "1", "49", "6"]].map(([label, min, max, count]) => <button key={label} type="button" className={button("secondary", undefined, "sm")} onClick={() => setO({ ...o, min, max, count: count ?? o.count, unique: count ? true : o.unique, sort: count ? "asc" : o.sort })}>{label}</button>)}</div>
        <button type="submit" className={button("primary")}><RefreshCw aria-hidden="true" />Generate</button>
        {error && <Alert>{error}</Alert>}
      </form>
    </Panel>
    <Panel>
      <PanelHeader title="Result"><CopyButton text={result.length ? text : null} /></PanelHeader>
      <div className="grid min-h-48 place-items-center p-6" aria-live="polite">
        {result.length === 1 ? <p className="text-[clamp(3rem,14vw,6rem)] leading-none font-bold tabular-nums">{text}</p>
          : result.length ? <ul className="flex max-h-[60svh] w-full flex-wrap content-start gap-2 overflow-y-auto">{result.map((n, i) => <li key={i} className="rounded-lg bg-surface-2 px-3 py-1.5 font-semibold tabular-nums">{n.toFixed(Number(o.decimals))}</li>)}</ul>
          : <p className="text-muted">Press Generate.</p>}
      </div>
      <div className="border-t border-line px-4 py-3">{fairness}</div>
    </Panel>
  </div>;
}

// --- Picker and teams ---

export function RandomPickerTool() {
  const [list, setList] = useState("Ana\nBen\nChloé\nDiego\nEmma\nFarid\nGrace\nHiro");
  const [mode, setMode] = useState<"pick" | "teams" | "shuffle">("pick");
  const [count, setCount] = useState(1);
  const [teams, setTeams] = useState(2);
  const [removeWinners, setRemoveWinners] = useState(false);
  const [result, setResult] = useState<string[][] | null>(null);
  const [error, setError] = useState("");
  const items = list.split("\n").map((l) => l.trim()).filter(Boolean);
  const run = () => {
    setError("");
    try {
      if (mode === "pick") {
        const winners = pickItems(items, Math.min(count, items.length || 1));
        setResult([winners]);
        if (removeWinners) setList(items.filter((item) => !winners.includes(item)).join("\n"));
      } else if (mode === "teams") setResult(makeTeams(items, teams));
      else setResult([pickItems(items, items.length)]);
    } catch (cause) { setResult(null); setError(message(cause)); }
  };
  const copy = result ? (mode === "teams" ? result.map((t, i) => `Team ${i + 1}: ${t.join(", ")}`).join("\n") : result[0].join("\n")) : null;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader as="div" title={<label htmlFor="picker-list">Names or items ({items.length})</label>}><button type="button" className={linkButton} disabled={!list} onClick={() => setList("")}>Clear</button></PanelHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <textarea id="picker-list" rows={9} value={list} onChange={(event) => setList(event.target.value)} placeholder="One per line" />
        <Segmented label="Do" value={mode} options={[["pick", <><Trophy key="i" aria-hidden="true" />Pick</>], ["teams", <><Users key="i" aria-hidden="true" />Teams</>], ["shuffle", <><Shuffle key="i" aria-hidden="true" />Shuffle</>]]} onChange={(value) => { setMode(value); setResult(null); }} />
        {mode === "pick" && <><Field label="How many winners"><input type="number" min={1} max={Math.max(1, items.length)} value={count} onChange={(event) => setCount(Math.max(1, Number(event.target.value) || 1))} /></Field>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={removeWinners} onChange={(event) => setRemoveWinners(event.target.checked)} />Remove winners from the list after each draw</label></>}
        {mode === "teams" && <Field label="Number of teams"><input type="number" min={2} max={Math.max(2, items.length)} value={teams} onChange={(event) => setTeams(Math.max(2, Number(event.target.value) || 2))} /></Field>}
        <button type="button" className={button("primary", undefined, "tall")} disabled={!items.length} onClick={run}>{mode === "pick" ? "Pick" : mode === "teams" ? "Make teams" : "Shuffle"}</button>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={mode === "pick" ? "Winner" : mode === "teams" ? "Teams" : "Shuffled order"}><CopyButton text={copy} /></PanelHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4" aria-live="polite">
        {!result && <p className={subtle}>The result appears here.</p>}
        {result && mode === "pick" && <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">{result[0].map((w, i) => <li key={w + i} className="flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3 text-xl font-bold [overflow-wrap:anywhere] motion-safe:animate-[pop_0.25s_ease-out]"><Trophy className="size-5 shrink-0 text-amber-500" aria-hidden="true" />{w}</li>)}</ol>}
        {result && mode === "teams" && <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">{result.map((team, i) => <div key={i} className="rounded-xl bg-surface-2 p-3"><p className="mb-1 font-bold">Team {i + 1} <span className="text-sm font-normal text-muted">({team.length})</span></p><ul className="text-sm">{team.map((m) => <li key={m}>{m}</li>)}</ul></div>)}</div>}
        {result && mode === "shuffle" && <ol className="list-decimal pl-6 text-sm">{result[0].map((item, i) => <li key={item + i} className="py-0.5">{item}</li>)}</ol>}
        {fairness}
      </div>
    </Panel>
  </div>;
}

// --- Random names ---

export function RandomNameTool() {
  const [count, setCount] = useState(10);
  const [gender, setGender] = useState<NameGender>("any");
  const [last, setLast] = useState(true);
  const [names, setNames] = useState<string[]>([]);
  const generate = () => setNames(randomNames(Math.min(500, Math.max(1, count)), gender, last));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Options" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <Field label="How many"><input type="number" min={1} max={500} value={count} onChange={(event) => setCount(Number(event.target.value) || 1)} /></Field>
        <Segmented label="First names" value={gender} options={[["any", "Any"], ["female", "Female"], ["male", "Male"]]} onChange={setGender} />
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={last} onChange={(event) => setLast(event.target.checked)} />Include a last name</label>
        <button type="button" className={button("primary")} onClick={generate}><RefreshCw aria-hidden="true" />Generate names</button>
        <p className={subtle}>Names come from many cultures. They’re for placeholders, characters, and test data, and don’t refer to real people.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={`Names${names.length ? ` (${names.length})` : ""}`}><CopyButton text={names.length ? names.join("\n") : null} /></PanelHeader>
      {names.length ? <ul className="grid max-h-[65svh] gap-x-4 overflow-y-auto p-4 sm:grid-cols-2" aria-live="polite">{names.map((n, i) => <li key={i} className="border-b border-line py-1.5">{n}</li>)}</ul>
        : <p className={cx(subtle, "p-4")}>Press Generate names.</p>}
    </Panel>
  </div>;
}

// --- Random colors ---

type Swatch = { hex: string; locked: boolean };
const textOn = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#111111" : "#ffffff"; };
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ");

export function RandomColorTool() {
  const [style, setStyle] = useState<"any" | "pastel" | "vivid" | "dark" | "muted">("any");
  const [swatches, setSwatches] = useState<Swatch[]>(() => Array.from({ length: 5 }, (_, i) => ({ hex: ["#e76f51", "#f4a261", "#e9c46a", "#2a9d8f", "#264653"][i], locked: false })));
  const shuffleColors = () => setSwatches((list) => list.map((s) => s.locked ? s : { ...s, hex: randomColor(style, secureRandom) }));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <Panel>
      <div className="flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-64 flex-1"><Segmented label="Style" value={style} options={[["any", "Any"], ["pastel", "Pastel"], ["vivid", "Vivid"], ["muted", "Muted"], ["dark", "Dark"]]} onChange={setStyle} /></div>
        <Field label="Colors" className="w-28"><select value={swatches.length} onChange={(event) => { const n = Number(event.target.value); setSwatches((list) => n > list.length ? [...list, ...Array.from({ length: n - list.length }, () => ({ hex: randomColor(style), locked: false }))] : list.slice(0, n)); }}>{[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
        <button type="button" className={button("primary")} onClick={shuffleColors}><RefreshCw aria-hidden="true" />Generate</button>
        <CopyButton text={swatches.map((s) => s.hex).join(", ")} label="Copy all" />
      </div>
    </Panel>
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2" aria-live="polite">
      {swatches.map((s, i) => <li key={i} className="overflow-clip rounded-2xl border border-line bg-surface">
        <div className="grid h-40 place-items-end justify-items-start p-3" style={{ background: s.hex, color: textOn(s.hex) }}>
          <button type="button" aria-pressed={s.locked} aria-label={`${s.locked ? "Unlock" : "Lock"} ${s.hex}`} className="grid size-10 place-items-center rounded-lg bg-black/10 hover:bg-black/20" onClick={() => setSwatches((list) => list.map((x, j) => j === i ? { ...x, locked: !x.locked } : x))}>{s.locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}</button>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5 p-3 text-sm">
          <div className="flex items-center justify-between gap-1"><strong className="font-mono uppercase">{s.hex}</strong><CopyButton text={s.hex} label="" ariaLabel={`Copy ${s.hex}`} /></div>
          <span className="font-mono text-xs text-muted">rgb({rgb(s.hex)})</span>
        </div>
      </li>)}
    </ul>
    <p className={subtle}>Lock the colors you like, then generate again to replace only the others.</p>
  </div>;
}
