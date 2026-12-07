"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Dices, Download, FileUp, Plus, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { chmodFromOctal, chmodFromSymbolic, commitTypes, conventionalCommit, detectFileType, hexDumpLines, mockFieldTypes, mockRecords, parseUserAgent, recordsToCsv } from "@/lib/dev/data";
import type { MockField, MockType } from "@/lib/dev/data";
import { asciiControl, asciiControlNames, buildGitignore, gitCommands, gitignoreTemplates, httpHeaders, httpStatuses, mimeTypes } from "@/lib/dev/reference";
import { rowsToSql } from "@/lib/transforms/json-tools";
import { Alert, Field, Panel, PanelHeader, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadText } from "./workspace-panels";

// ---------- Mock data ----------

const defaultFields: MockField[] = [{ name: "id", type: "id" }, { name: "name", type: "fullName" }, { name: "email", type: "email" }, { name: "company", type: "company" }, { name: "city", type: "city" }, { name: "signed_up", type: "date" }, { name: "active", type: "boolean" }];
export function MockDataTool({ tool }: { tool: Tool }) {
  const [fields, setFields] = useState(defaultFields);
  const [count, setCount] = useState(10);
  const [seed, setSeed] = useState(1);
  const [format, setFormat] = useState<"json" | "csv" | "sql">(tool.slug === "mock-csv" ? "csv" : "json");
  const records = useMemo(() => mockRecords(fields, count, seed), [fields, count, seed]);
  const output = format === "json" ? JSON.stringify(records, null, 2) + "\n" : format === "csv" ? recordsToCsv(records) : rowsToSql(records, { table: "mock_data", dialect: "postgresql", create: true, batch: true });
  const set = (index: number, patch: Partial<MockField>) => setFields(fields.map((field, at) => at === index ? { ...field, ...patch } : field));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Fields"><button type="button" className={linkButton} onClick={() => setFields([...fields, { name: "field_" + (fields.length + 1), type: "word" }])}><Plus aria-hidden="true" />Add</button></PanelHeader>
      <div className="grid gap-2 p-4">
        {fields.map((field, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] gap-2">
          <input type="text" aria-label={`Field ${index + 1} name`} value={field.name} onChange={(event) => set(index, { name: event.target.value })} className="font-mono text-sm" />
          <select aria-label={`Field ${index + 1} type`} value={field.type} onChange={(event) => set(index, { type: event.target.value as MockType })} className="text-sm">{(Object.keys(mockFieldTypes) as MockType[]).map((type) => <option key={type} value={type}>{mockFieldTypes[type]}</option>)}</select>
          <button type="button" aria-label={`Remove ${field.name}`} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" onClick={() => setFields(fields.filter((_, at) => at !== index))}><Trash2 className="size-4" /></button>
        </div>)}
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field label="Rows"><input type="number" min={1} max={10000} value={count} onChange={(event) => setCount(Math.max(1, Math.min(10000, event.target.valueAsNumber || 1)))} /></Field>
          <Field label="Seed" hint="Same seed, same data."><div className="flex gap-1"><input type="number" value={seed} onChange={(event) => setSeed(event.target.valueAsNumber || 1)} /><button type="button" aria-label="New random seed" className={button("secondary", "shrink-0")} onClick={() => setSeed(Math.floor(Math.random() * 1e6))}><Dices aria-hidden="true" /></button></div></Field>
        </div>
        <Segmented label="Format" value={format} options={[["json", "JSON"], ["csv", "CSV"], ["sql", "SQL"]]} onChange={setFormat} />
        <p className={subtle}>Realistic but fake: names, emails (example.com), and addresses are made up.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={`${count.toLocaleString()} ${count === 1 ? "row" : "rows"}`}><CopyButton text={output} /><button type="button" className={button("primary")} onClick={() => downloadText(output, "text/plain", "mock-data." + format)}><Download aria-hidden="true" />Download</button></PanelHeader>
      <pre {...scrollRegion("Generated data")} className="max-h-[70svh] overflow-auto p-4 font-mono text-[0.8rem] leading-relaxed">{output.length > 200_000 ? output.slice(0, 200_000) + "\n… (download for the rest)" : output}</pre>
    </Panel>
  </div>;
}

// ---------- Hex viewer ----------

const ROWS = 64;
export function HexViewerTool({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [page, setPage] = useState(0);
  const [jump, setJump] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "*/*", allows: () => true, onFiles: ([next]) => {
    if (next.size > 512 * 1024 * 1024) return;
    void next.arrayBuffer().then((buffer) => { setFile({ name: next.name, bytes: new Uint8Array(buffer) }); setPage(0); });
  } });
  if (!file) return <FileDrop tool={tool} intake={intake} action="Choose file" title="Drop any file to see its bytes" formats="Offsets, hexadecimal, and ASCII side by side, with the file type detected from its signature." />;
  const pages = Math.max(1, Math.ceil(file.bytes.length / (ROWS * 16)));
  const lines = hexDumpLines(file.bytes, page * ROWS * 16, ROWS);
  const type = detectFileType(file.bytes);
  const go = () => { const offset = parseInt(jump.replace(/^0x/i, ""), /^0x/i.test(jump) || /[a-f]/i.test(jump) ? 16 : 10); if (offset >= 0 && offset < file.bytes.length) setPage(Math.floor(offset / (ROWS * 16))); };
  return <div {...intake.dropTarget}>
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.name} <span className="font-normal text-muted">· {file.bytes.length.toLocaleString()} bytes{type ? " · " + type : ""}</span></span>}><button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open another</button></PanelHeader>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <button type="button" aria-label="Previous page" className={button("secondary")} disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden="true" /></button>
        <span className="text-sm tabular-nums">Page {page + 1} of {pages.toLocaleString()}</span>
        <button type="button" aria-label="Next page" className={button("secondary")} disabled={page >= pages - 1} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden="true" /></button>
        <form className="ml-auto flex gap-1" onSubmit={(event) => { event.preventDefault(); go(); }}><input type="text" aria-label="Go to offset" placeholder="Offset (e.g. 0x400)" value={jump} onChange={(event) => setJump(event.target.value)} className="w-40 font-mono text-sm" /><button type="submit" className={button("secondary")}>Go</button></form>
      </div>
      <div {...scrollRegion("Hex dump")} className="overflow-x-auto"><pre className="min-w-max p-4 font-mono text-[0.8rem] leading-6">{lines.map((line) => <div key={line.offset}><span className="text-muted select-none">{line.offset}  </span>{line.hex}  <span className="text-sky-700 dark:text-sky-400">{line.ascii}</span></div>)}</pre></div>
    </Panel>
  </div>;
}

// ---------- Keyboard inspector ----------

type KeyInfo = { key: string; code: string; keyCode: number; location: number; repeat: boolean; mods: string[] };
const keyboardRows = [["Escape", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"], ["Backquote", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal", "Backspace"], ["Tab", "KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP", "BracketLeft", "BracketRight", "Backslash"], ["CapsLock", "KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon", "Quote", "Enter"], ["ShiftLeft", "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash", "ShiftRight"], ["ControlLeft", "MetaLeft", "AltLeft", "Space", "AltRight", "MetaRight", "ContextMenu", "ControlRight", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"]];
const keyLabel = (code: string) => code.replace(/^Key|^Digit/, "").replace(/(Left|Right)$/, "").replace("Backquote", "`").replace("Minus", "-").replace("Equal", "=").replace("BracketLeft", "[").replace("BracketRight", "]").replace("Backslash", "\\").replace("Semicolon", ";").replace("Quote", "'").replace("Comma", ",").replace("Period", ".").replace("Slash", "/").replace("Control", "Ctrl").replace("Meta", "⌘/Win").replace("Arrow", "").replace("Escape", "Esc").replace("ContextMenu", "Menu");
export function KeyboardTool() {
  const [last, setLast] = useState<KeyInfo | null>(null);
  const [down, setDown] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<KeyInfo[]>([]);
  const [capture, setCapture] = useState(true);
  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (capture && !(event.target instanceof HTMLInputElement)) event.preventDefault();
      const info = { key: event.key, code: event.code, keyCode: event.keyCode, location: event.location, repeat: event.repeat, mods: [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta"].filter(Boolean) as string[] };
      setLast(info); setDown((current) => new Set(current).add(event.code)); setSeen((current) => new Set(current).add(event.code));
      if (!event.repeat) setHistory((current) => [info, ...current].slice(0, 12));
    };
    const onUp = (event: KeyboardEvent) => setDown((current) => { const next = new Set(current); next.delete(event.code); return next; });
    const onBlur = () => setDown(new Set());
    window.addEventListener("keydown", onDown); window.addEventListener("keyup", onUp); window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("keydown", onDown); window.removeEventListener("keyup", onUp); window.removeEventListener("blur", onBlur); };
  }, [capture]);
  const rows: [string, string][] = last ? [["event.key", JSON.stringify(last.key)], ["event.code", JSON.stringify(last.code)], ["keyCode (legacy)", String(last.keyCode)], ["location", ["Standard", "Left", "Right", "Numpad"][last.location] ?? String(last.location)], ["Modifiers", last.mods.join(" + ") || "none"], ["Repeating", last.repeat ? "yes" : "no"]] : [];
  return <div className="grid gap-3">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Panel>
        <PanelHeader title="Last key" />
        <div className="grid gap-3 p-4">
          <p className="text-center font-mono text-5xl font-bold" aria-live="polite">{last ? (last.key === " " ? "Space" : last.key) : "Press a key"}</p>
          {last && <dl className="divide-y divide-line text-sm">{rows.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-2 py-1.5"><dt className="text-muted">{label}</dt><dd className="flex items-center gap-1 font-mono">{value}<CopyButton text={value} label="" ariaLabel={"Copy " + label} /></dd></div>)}</dl>}
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={capture} onChange={(event) => setCapture(event.target.checked)} />Block browser shortcuts while testing (Tab, F5, …)</label>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Recent"><button type="button" className={linkButton} onClick={() => { setHistory([]); setSeen(new Set()); }}>Reset</button></PanelHeader>
        <ol className="divide-y divide-line font-mono text-sm">{history.map((info, index) => <li key={index} className="flex justify-between px-4 py-1.5"><span>{info.mods.length ? info.mods.join("+") + "+" : ""}{info.key === " " ? "Space" : info.key}</span><span className="text-muted">{info.code}</span></li>)}</ol>
        {!history.length && <p className="p-4 text-sm text-muted">Keys you press appear here.</p>}
      </Panel>
    </div>
    <Panel>
      <PanelHeader title={`Keyboard · ${seen.size} keys tested`} />
      <div {...scrollRegion("Keyboard")} className="grid gap-1.5 overflow-x-auto p-4">{keyboardRows.map((row, index) => <div key={index} className="flex min-w-max gap-1.5">{row.map((code) => <span key={code}
        className={cx("grid h-10 place-items-center rounded-md border px-2 font-mono text-xs transition-colors", code === "Space" ? "w-60" : ["Backspace", "Tab", "CapsLock", "Enter", "ShiftLeft", "ShiftRight"].includes(code) ? "w-20" : "w-10", down.has(code) ? "border-brand bg-brand text-brand-ink" : seen.has(code) ? "border-success/50 bg-success-soft" : "border-line bg-surface-2")}>{keyLabel(code)}</span>)}</div>)}</div>
      <p className={subtle + " px-4 pb-4"}>Keys turn green once they’ve been pressed, which helps find dead keys. Layouts differ: <code>code</code> is the physical key, <code>key</code> is the character it types.</p>
    </Panel>
  </div>;
}

// ---------- Browser info ----------

type InfoSections = [string, [string, string][]][];
let browserInfo: InfoSections | null = null;
const noServerInfo: InfoSections = [];
const neverChanges = () => () => {};

/** Reads this browser's details once (the snapshot must stay the same object between renders). */
function readBrowserInfo(): InfoSections {
  if (browserInfo) return browserInfo;
  const ua = parseUserAgent(navigator.userAgent);
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string; downlink?: number; saveData?: boolean } };
  const media = (query: string) => window.matchMedia(query).matches;
  const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl");
  const debug = gl?.getExtension("WEBGL_debug_renderer_info");
  const sections: [string, [string, string][]][] = [
    ["Browser", [["Browser", `${ua.browser} ${ua.version}`], ["Engine", ua.engine], ["System", `${ua.os} ${ua.osVersion}`.trim()], ["Device type", ua.device], ["Language", navigator.languages?.join(", ") || navigator.language], ["Time zone", Intl.DateTimeFormat().resolvedOptions().timeZone], ["Cookies", navigator.cookieEnabled ? "enabled" : "disabled"], ["Do Not Track", navigator.doNotTrack === "1" ? "on" : "off"], ["User agent", navigator.userAgent]]],
    ["Screen", [["Screen", `${screen.width} × ${screen.height}`], ["Window", `${window.innerWidth} × ${window.innerHeight}`], ["Pixel ratio", String(window.devicePixelRatio)], ["Color depth", `${screen.colorDepth}-bit`], ["Orientation", screen.orientation?.type ?? "unknown"], ["Touch", navigator.maxTouchPoints ? `yes (${navigator.maxTouchPoints} points)` : "no"]]],
    ["Preferences", [["Color scheme", media("(prefers-color-scheme: dark)") ? "dark" : "light"], ["Reduced motion", media("(prefers-reduced-motion: reduce)") ? "yes" : "no"], ["Higher contrast", media("(prefers-contrast: more)") ? "yes" : "no"], ["Pointer", media("(pointer: fine)") ? "fine (mouse)" : media("(pointer: coarse)") ? "coarse (touch)" : "none"], ["Hover", media("(hover: hover)") ? "yes" : "no"], ["Wide color (P3)", media("(color-gamut: p3)") ? "yes" : "no"]]],
    ["Hardware", [["CPU threads", String(navigator.hardwareConcurrency ?? "unknown")], ["Memory", nav.deviceMemory ? `≈ ${nav.deviceMemory} GB (rounded by the browser)` : "not shared"], ["GPU", debug && gl ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "not shared"], ["Network", nav.connection?.effectiveType ? `${nav.connection.effectiveType}${nav.connection.downlink ? `, ≈ ${nav.connection.downlink} Mb/s` : ""}` : navigator.onLine ? "online" : "offline"]]],
    ["Features", ([["Service workers", "serviceWorker" in navigator], ["WebGPU", "gpu" in navigator], ["WebAssembly", typeof WebAssembly === "object"], ["Web Share", "share" in navigator], ["Clipboard", "clipboard" in navigator], ["Bluetooth", "bluetooth" in navigator], ["Web USB", "usb" in navigator], ["File System Access", "showOpenFilePicker" in window], ["Notifications", "Notification" in window], ["EyeDropper", "EyeDropper" in window], ["View Transitions", "startViewTransition" in document]] as [string, boolean][]).map(([name, ok]) => [name, ok ? "✓ supported" : "✗ not available"] as [string, string])],
  ];
  browserInfo = sections;
  return browserInfo;
}

export function BrowserInfoTool() {
  // Browser details exist only in the browser: the static HTML renders no rows, and hydration fills them in.
  const info = useSyncExternalStore(neverChanges, readBrowserInfo, () => noServerInfo);
  const all = info.map(([title, rows]) => `## ${title}\n` + rows.map(([key, value]) => `${key}: ${value}`).join("\n")).join("\n\n");
  return <div className="grid gap-3">
    <div className="flex items-center justify-between gap-2"><p className={subtle}>Read from your browser on this device; nothing is sent anywhere. Useful for bug reports.</p><CopyButton text={all || null} label="Copy all" /></div>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">{info.map(([title, rows]) => <Panel key={title}><PanelHeader title={title} /><dl className="divide-y divide-line text-sm">{rows.map(([key, value]) => <div key={key} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 px-4 py-1.5"><dt className="text-muted">{key}</dt><dd className={cx("break-words", value.startsWith("✗") && "text-muted", value.startsWith("✓") && "text-success")}>{value}</dd></div>)}</dl></Panel>)}</div>
  </div>;
}

// ---------- chmod ----------

export function ChmodTool() {
  const [modes, setModes] = useState([7, 5, 5]);
  const [special, setSpecial] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const octal = (special ? String(special) : "") + modes.join("");
  const { symbolic } = chmodFromOctal(octal.padStart(3, "0"));
  const toggle = (who: number, bit: number) => setModes(modes.map((mode, at) => at === who ? mode ^ bit : mode));
  const read = (value: string) => {
    setText(value);
    try {
      const parsed = /^[0-7]{3,4}$/.test(value.trim()) ? chmodFromOctal(value) : chmodFromSymbolic(value);
      setModes(parsed.modes); setSpecial(parsed.special); setError("");
    } catch (cause) { setError(value.trim() ? (cause instanceof Error ? cause.message : "Invalid") : ""); }
  };
  const who = ["Owner", "Group", "Others"];
  const presets: [string, string][] = [["644", "Files (owner writes)"], ["755", "Programs and folders"], ["600", "Private file (SSH keys)"], ["700", "Private folder"], ["775", "Shared group folder"], ["777", "Everyone everything (avoid)"]];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader title="Permissions" />
      <div className="grid gap-4 p-4">
        <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1 font-semibold"><span className="sr-only">Who</span></th><th className="font-semibold">Read</th><th className="font-semibold">Write</th><th className="font-semibold">Execute</th></tr></thead>
          <tbody>{who.map((name, index) => <tr key={name} className="border-t border-line"><th scope="row" className="py-2 text-left font-semibold">{name}</th>{[4, 2, 1].map((bit) => <td key={bit}><input type="checkbox" aria-label={`${name} ${bit === 4 ? "read" : bit === 2 ? "write" : "execute"}`} checked={Boolean(modes[index] & bit)} onChange={() => toggle(index, bit)} className="size-5" /></td>)}</tr>)}</tbody></table>
        <fieldset className="flex flex-wrap gap-x-4"><legend className="mb-1 text-sm font-semibold">Special</legend>{([[4, "setuid"], [2, "setgid"], [1, "sticky"]] as const).map(([bit, name]) => <label key={name} className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(special & bit)} onChange={() => setSpecial(special ^ bit)} />{name}</label>)}</fieldset>
        <Field label="Or type a mode" hint="Octal like 750, or symbolic like rwxr-x---."><input type="text" value={text} onChange={(event) => read(event.target.value)} placeholder="755 or rwxr-xr-x" className="font-mono" /></Field>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap gap-1.5">{presets.map(([value, label]) => <button key={value} type="button" title={label} className={button(octal === value ? "primary" : "secondary", "font-mono")} onClick={() => read(value)}>{value}</button>)}</div>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Result" />
      <dl className="divide-y divide-line">{([["Octal", octal], ["Symbolic", symbolic], ["ls -l shows", "-" + symbolic], ["Command", `chmod ${octal} file`]] as const).map(([label, value]) => <div key={label} className="flex items-center justify-between gap-2 px-4 py-2.5"><dt className="text-sm text-muted">{label}</dt><dd className="flex items-center gap-1 font-mono text-lg font-semibold">{value}<CopyButton text={value} label="" ariaLabel={"Copy " + label} /></dd></div>)}</dl>
      <p className={subtle + " px-4 py-3"}>{presets.find(([value]) => value === octal)?.[1] ?? "Read = 4, write = 2, execute = 1; add them for each group."}</p>
    </Panel>
  </div>;
}

// ---------- Conventional commit ----------

export function CommitTool() {
  const [state, setState] = useState({ type: "feat", scope: "", breaking: false, subject: "add dark mode toggle", body: "", breakingNote: "", issues: "" });
  const set = (patch: Partial<typeof state>) => setState({ ...state, ...patch });
  const { message, problems } = conventionalCommit(state);
  const command = `git commit ${message.trim().split("\n\n").map((part) => "-m " + JSON.stringify(part)).join(" ")}`;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader title="Commit" />
      <div className="grid gap-3 p-4">
        <Field label="Type"><select value={state.type} onChange={(event) => set({ type: event.target.value })}>{commitTypes.map(([type, about]) => <option key={type} value={type}>{type}: {about}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Scope (optional)"><input type="text" value={state.scope} placeholder="api, ui, auth…" onChange={(event) => set({ scope: event.target.value })} /></Field>
          <label className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={state.breaking} onChange={(event) => set({ breaking: event.target.checked })} />Breaking change</label></div>
        <Field label="Description" hint="Imperative mood: “add”, not “added”."><input type="text" value={state.subject} onChange={(event) => set({ subject: event.target.value })} /></Field>
        <Field label="Body (optional)"><textarea rows={3} value={state.body} onChange={(event) => set({ body: event.target.value })} placeholder="Why the change was made." /></Field>
        {state.breaking && <Field label="What breaks"><input type="text" value={state.breakingNote} onChange={(event) => set({ breakingNote: event.target.value })} /></Field>}
        <Field label="Issues (optional)"><input type="text" value={state.issues} placeholder="#123, PROJ-45" onChange={(event) => set({ issues: event.target.value })} /></Field>
      </div>
    </Panel>
    <div className="grid gap-3">
      <Panel><PanelHeader title="Message"><CopyButton text={message} /></PanelHeader><pre className="p-4 font-mono text-sm whitespace-pre-wrap">{message}</pre>
        {problems.length > 0 && <ul className="grid gap-1 border-t border-line px-4 py-3 text-sm text-amber-700 dark:text-amber-400">{problems.map((problem) => <li key={problem}>• {problem}</li>)}</ul>}</Panel>
      <Panel><PanelHeader title="Command"><CopyButton text={command} /></PanelHeader><pre {...scrollRegion("Output")} className="overflow-x-auto p-4 font-mono text-xs">{command}</pre></Panel>
    </div>
  </div>;
}

// ---------- .gitignore ----------

export function GitignoreTool() {
  const [chosen, setChosen] = useState<string[]>(["Node.js", "macOS", "Windows", "VS Code", "Secrets & env"]);
  const [extra, setExtra] = useState("");
  const output = buildGitignore(chosen, extra);
  const groups = [...new Set(Object.values(gitignoreTemplates).map((template) => template.group))];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader title="Templates"><button type="button" className={linkButton} onClick={() => setChosen([])}>Clear</button></PanelHeader>
      <div className="grid gap-4 p-4">
        {groups.map((group) => <fieldset key={group}><legend className="mb-1.5 text-sm font-semibold">{group}</legend><div className="flex flex-wrap gap-1.5">{Object.entries(gitignoreTemplates).filter(([, template]) => template.group === group).map(([name]) => <button key={name} type="button" aria-pressed={chosen.includes(name)} onClick={() => setChosen(chosen.includes(name) ? chosen.filter((item) => item !== name) : [...chosen, name])}
          className={cx("min-h-9 rounded-lg border px-3 text-sm", chosen.includes(name) ? "border-brand bg-brand text-brand-ink" : "border-line hover:bg-surface-2")}>{name}</button>)}</div></fieldset>)}
        <Field label="Extra lines"><textarea rows={3} value={extra} onChange={(event) => setExtra(event.target.value)} placeholder="uploads/&#10;*.tmp" className="font-mono text-sm" /></Field>
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4"><PanelHeader title=".gitignore"><CopyButton text={output || null} /><button type="button" className={button("primary")} disabled={!output} onClick={() => downloadText(output, "text/plain", ".gitignore")}><Download aria-hidden="true" />Download</button></PanelHeader>
      <pre {...scrollRegion(".gitignore file")} className="max-h-[70svh] overflow-auto p-4 font-mono text-[0.82rem] leading-relaxed">{output || <span className="text-muted">Pick templates.</span>}</pre>
      <p className={subtle + " border-t border-line px-4 py-2"}>Already committed files stay tracked; remove them with <code>git rm --cached &lt;file&gt;</code>.</p></Panel>
  </div>;
}

// ---------- References ----------

type Row = { cells: string[]; search: string; copy: string };
function referenceRows(slug: string): { columns: string[]; rows: Row[]; filters?: string[]; filterOf?: (row: Row) => string } {
  switch (slug) {
    case "http-status": return { columns: ["Code", "Name", "Meaning"], rows: httpStatuses.map(([code, name, about]) => ({ cells: [String(code), name, about], search: `${code} ${name} ${about}`, copy: `${code} ${name}` })), filters: ["1xx", "2xx", "3xx", "4xx", "5xx"], filterOf: (row) => row.cells[0][0] + "xx" };
    case "http-headers-reference": return { columns: ["Header", "Sent in", "What it does", "Example"], rows: httpHeaders.map(([name, side, about, example]) => ({ cells: [name, side, about, example], search: `${name} ${about} ${example}`, copy: example })), filters: ["Request", "Response", "Both"], filterOf: (row) => row.cells[1] };
    case "mime-lookup": return { columns: ["Extensions", "MIME type", "Kind"], rows: mimeTypes.map(([extensions, type, about]) => ({ cells: [extensions.split(" ").map((ext) => "." + ext).join(" "), type, about], search: `${extensions} ${type} ${about}`, copy: type })), filters: ["text", "image", "audio", "video", "application", "font"], filterOf: (row) => row.cells[1].split("/")[0] };
    case "git-commands": return { columns: ["Command", "What it does"], rows: gitCommands.map(([group, command, about]) => ({ cells: [command, about, group], search: `${command} ${about} ${group}`, copy: command })), filters: [...new Set(gitCommands.map(([group]) => group))], filterOf: (row) => row.cells[2] };
    default: return { columns: ["Dec", "Hex", "Oct", "Binary", "Char", "Description"], rows: Array.from({ length: 128 }, (_, code) => { const char = code < 32 ? asciiControl[code] : code === 127 ? "DEL" : code === 32 ? "Space" : String.fromCharCode(code); const about = code < 32 ? asciiControlNames[code] : code === 127 ? "Delete" : code === 32 ? "Space" : /[0-9]/.test(char) ? "Digit" : /[A-Z]/.test(char) ? "Uppercase letter" : /[a-z]/.test(char) ? "Lowercase letter" : "Punctuation or symbol"; return { cells: [String(code), code.toString(16).toUpperCase().padStart(2, "0"), code.toString(8).padStart(3, "0"), code.toString(2).padStart(7, "0"), char, about], search: `${code} ${code.toString(16)} ${char} ${about}`, copy: code < 33 || code === 127 ? char : String.fromCharCode(code) }; }), filters: ["Control", "Printable"], filterOf: (row) => Number(row.cells[0]) < 32 || row.cells[0] === "127" ? "Control" : "Printable" };
  }
}
export function ReferenceTool({ tool }: { tool: Tool }) {
  const { columns, rows, filters, filterOf } = useMemo(() => referenceRows(tool.slug), [tool.slug]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const terms = query.toLowerCase().replace(/^\./, "").split(/\s+/).filter(Boolean);
  const shown = rows.filter((row) => (!filter || filterOf?.(row) === filter) && terms.every((term) => row.search.toLowerCase().includes(term)));
  const shownColumns = columns;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Search" className="min-w-64 flex-1"><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tool.slug === "mime-lookup" ? "Extension or type, e.g. webp" : tool.slug === "http-status" ? "Code or words, e.g. 429" : "Search…"} /></Field>
      {filters && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">{["", ...filters].map((value) => <button key={value || "all"} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={cx("min-h-10 rounded-lg border px-3 text-sm", filter === value ? "border-brand bg-brand text-brand-ink" : "border-line hover:bg-surface-2")}>{value || "All"}</button>)}</div>}
    </div>
    <Panel>
      <div className="relative overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="text-xs text-muted"><tr>{shownColumns.map((column) => <th key={column} className="px-4 py-2 font-semibold">{column}</th>)}<th className="w-12"><span className="sr-only">Copy</span></th></tr></thead>
        <tbody>{shown.map((row) => <tr key={row.search} className="border-t border-line align-top">{row.cells.slice(0, shownColumns.length).map((cell, index) => <td key={index} className={cx("px-4 py-2", index === 0 && "font-mono font-semibold whitespace-nowrap", (tool.slug === "http-headers-reference" && index === 3) || (tool.slug === "mime-lookup" && index === 1) ? "font-mono text-xs [overflow-wrap:anywhere]" : "")}>{cell}</td>)}<td className="pr-2"><CopyButton text={row.copy} label="" ariaLabel={"Copy " + row.copy} /></td></tr>)}</tbody>
      </table></div>
      {!shown.length && <p className="p-4 text-sm text-muted">Nothing matches “{query}”.</p>}
      <p className={subtle + " border-t border-line px-4 py-2"}>{shown.length} of {rows.length}</p>
    </Panel>
  </div>;
}
