"use client";

import { useMemo, useState } from "react";
import { ChevronRight, FileUp } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { describeJsonIssue } from "@/lib/json-issue";
import { diffJson, diffLines, diffWords, queryJsonPath } from "@/lib/dev/data";
import { markdownToPlain } from "@/lib/text/markdown";
import { Alert, Panel, PanelHeader, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton, editorClasses, editorClass } from "./common";
import { useFileIntake } from "./file-intake";
import { downloadText } from "./workspace-panels";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const sampleJson = JSON.stringify({ id: 42, name: "Ana Silva", active: true, roles: ["admin", "editor"], address: { city: "Lisbon", country: "PT", geo: { lat: 38.72, lng: -9.14 } }, orders: [{ id: "A-1", total: 19.9, items: 2 }, { id: "A-2", total: 5, items: 1 }], manager: null }, null, 2);

function parse(text: string): { value: Json | undefined; error: string } {
  if (!text.trim()) return { value: undefined, error: "" };
  try { return { value: JSON.parse(text), error: "" }; }
  catch { const issue = describeJsonIssue(text); return { value: undefined, error: issue ? `Line ${issue.line}, column ${issue.column}: ${issue.message}` : "This isn’t valid JSON." }; }
}
const pathFor = (path: string, key: string | number) => typeof key === "number" ? `${path}[${key}]` : /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;

/** One collapsible node. Containers below `openDepth` start expanded. */
function Node({ name, value, path, depth, openDepth, filter, onSelect, selected }: { name: string | number | null; value: Json; path: string; depth: number; openDepth: number; filter: string; onSelect: (path: string, value: Json) => void; selected: string }) {
  const container = value !== null && typeof value === "object";
  const [open, setOpen] = useState(depth < openDepth);
  const entries = container ? (Array.isArray(value) ? value.map((child, index) => [index, child] as const) : Object.entries(value)) : [];
  const matches = !filter || JSON.stringify(name ?? "").toLowerCase().includes(filter) || (!container && JSON.stringify(value).toLowerCase().includes(filter)) || (container && JSON.stringify(value).toLowerCase().includes(filter));
  if (!matches) return null;
  // While filtering, branches that contain a match open so the match is visible.
  const expanded = filter ? container : open;
  const label = name === null ? null : <span className={cx("font-semibold", typeof name === "number" ? "text-muted" : "text-violet-700 dark:text-violet-300")}>{typeof name === "number" ? name : JSON.stringify(name)}<span className="text-muted">: </span></span>;
  const scalar = (v: Json) => <span className={typeof v === "string" ? "text-emerald-700 dark:text-emerald-400" : typeof v === "number" ? "text-sky-700 dark:text-sky-400" : "text-amber-700 dark:text-amber-400"}>{JSON.stringify(v)}</span>;
  return <li>
    <div className={cx("flex min-h-7 items-center gap-1 rounded px-1 hover:bg-surface-2", selected === path && "bg-surface-2 ring-1 ring-brand")}>
      {container ? <button type="button" aria-expanded={expanded} aria-label={(expanded ? "Collapse " : "Expand ") + (name ?? "root")} onClick={() => setOpen(!open)} disabled={Boolean(filter)} className="grid size-6 place-items-center rounded text-muted"><ChevronRight className={cx("size-4 transition-transform", expanded && "rotate-90")} /></button> : <span className="w-6" />}
      <button type="button" className="min-w-0 truncate text-left" onClick={() => onSelect(path, value)} title={path}>
        {label}{container ? <span className="text-muted">{Array.isArray(value) ? `[${value.length}]` : `{${entries.length}}`}{!expanded && <span className="ml-1 text-xs">{Array.isArray(value) ? "items" : "keys"}</span>}</span> : scalar(value)}
      </button>
    </div>
    {container && expanded && <ul className="ml-3 border-l border-line pl-2">{entries.map(([key, child]) => <Node key={key} name={key} value={child} path={pathFor(path, key)} depth={depth + 1} openDepth={openDepth} filter={filter} onSelect={onSelect} selected={selected} />)}</ul>}
  </li>;
}

function Tree({ value, height = "max-h-[70svh]" }: { value: Json; height?: string }) {
  const [filter, setFilter] = useState("");
  const [openDepth, setOpenDepth] = useState(2);
  const [treeKey, setTreeKey] = useState(0);
  const [selected, setSelected] = useState<{ path: string; value: Json }>({ path: "$", value });
  const expand = (depth: number) => { setOpenDepth(depth); setTreeKey((key) => key + 1); };
  return <div className="grid gap-0">
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
      <input type="search" aria-label="Filter keys and values" placeholder="Filter keys and values…" value={filter} onChange={(event) => setFilter(event.target.value.toLowerCase())} className="min-w-0 flex-1 text-sm" />
      <button type="button" className={linkButton} onClick={() => expand(99)}>Expand all</button>
      <button type="button" className={linkButton} onClick={() => expand(1)}>Collapse</button>
    </div>
    <ul key={treeKey} className={cx(height, "overflow-auto p-2 font-mono text-[0.85rem]")}><Node name={null} value={value} path="$" depth={0} openDepth={openDepth} filter={filter} onSelect={(path, v) => setSelected({ path, value: v })} selected={selected.path} /></ul>
    <div className="grid gap-1 border-t border-line px-3 py-2 text-sm">
      <div className="flex items-center gap-2"><span className="text-muted">Path</span><code className="min-w-0 flex-1 truncate font-mono">{selected.path}</code><CopyButton text={selected.path} label="" ariaLabel="Copy path" /><CopyButton text={JSON.stringify(selected.value, null, 2)} label="Value" /></div>
    </div>
  </div>;
}

function useJsonFile(slug: Tool["slug"], onText: (text: string) => void) {
  return useFileIntake({ slug, accept: ".json,application/json,text/plain", allows: (file) => /json|text/.test(file.type) || /\.(json|txt|geojson)$/i.test(file.name), onFiles: ([file]) => { void file.text().then(onText); } });
}

export function JsonViewerTool({ tool }: { tool: Tool }) {
  const [text, setText] = useState(sampleJson);
  const intake = useJsonFile(tool.slug, setText);
  const { value, error } = useMemo(() => parse(text), [text]);
  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader as="div" title={<label htmlFor="json-viewer-input">JSON</label>}><button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open file</button><button type="button" className={linkButton} onClick={() => setText("")}>Clear</button></PanelHeader>
      <textarea id="json-viewer-input" className={editorClass} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste JSON or open a file." />
      {error && <Alert className="m-3">{error}</Alert>}
    </Panel>
    <Panel className="lg:sticky lg:top-4"><PanelHeader title="Tree" />{value !== undefined ? <Tree key={text.length} value={value} /> : <p className="p-6 text-sm text-muted">{error ? "Fix the JSON to see the tree." : "Paste JSON to explore it."}</p>}</Panel>
  </div>;
}

export function JsonStudioTool({ tool }: { tool: Tool }) {
  const [text, setText] = useState(sampleJson);
  const [query, setQuery] = useState("$.orders[*].total");
  const intake = useJsonFile(tool.slug, setText);
  const { value, error } = useMemo(() => parse(text), [text]);
  const queryResult = useMemo(() => {
    if (value === undefined || !query.trim()) return null;
    try { return { matches: queryJsonPath(value, query), error: "" }; } catch (cause) { return { matches: [], error: cause instanceof Error ? cause.message : "Invalid JSONPath." }; }
  }, [value, query]);
  const sortKeys = (input: Json): Json => Array.isArray(input) ? input.map(sortKeys) : input && typeof input === "object" ? Object.fromEntries(Object.keys(input).sort().map((key) => [key, sortKeys(input[key])])) : input;
  const apply = (action: "format" | "minify" | "sort") => { if (value === undefined) return; setText(action === "minify" ? JSON.stringify(value) : JSON.stringify(action === "sort" ? sortKeys(value) : value, null, 2)); };
  const stats = useMemo(() => { if (value === undefined) return ""; let nodes = 0, depth = 0; const walk = (v: Json, d: number) => { nodes++; depth = Math.max(depth, d); if (v && typeof v === "object") Object.values(v).forEach((child) => walk(child, d + 1)); }; walk(value, 0); return `${nodes.toLocaleString()} values · depth ${depth} · ${new TextEncoder().encode(text).length.toLocaleString()} bytes`; }, [value, text]);
  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <Panel>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button type="button" className={button("secondary")} disabled={value === undefined} onClick={() => apply("format")}>Format</button>
        <button type="button" className={button("secondary")} disabled={value === undefined} onClick={() => apply("minify")}>Minify</button>
        <button type="button" className={button("secondary")} disabled={value === undefined} onClick={() => apply("sort")}>Sort keys</button>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open</button>
        <button type="button" className={linkButton} disabled={!text} onClick={() => downloadText(text, "application/json", "data.json")}>Save</button>
        <CopyButton text={text || null} />
        <span className={cx("ml-auto text-sm", error ? "text-danger" : "text-muted")} role="status">{error ? "Invalid JSON" : value !== undefined ? "✓ Valid · " + stats : ""}</span>
      </div>
    </Panel>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
      <Panel>
        <PanelHeader as="div" title={<label htmlFor="json-studio-input">Editor</label>} />
        <textarea id="json-studio-input" className={editorClass} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
        {error && <Alert className="m-3">{error}</Alert>}
      </Panel>
      <div className="grid gap-3">
        <Panel><PanelHeader title="Tree" />{value !== undefined ? <Tree key={text.length} value={value} height="max-h-[40svh]" /> : <p className="p-6 text-sm text-muted">Fix the JSON to see the tree.</p>}</Panel>
        <Panel>
          <PanelHeader title="Query (JSONPath)" />
          <div className="grid gap-2 p-3">
            <input type="text" aria-label="JSONPath" value={query} onChange={(event) => setQuery(event.target.value)} className="font-mono text-sm" spellCheck={false} />
            {queryResult?.error ? <p className="text-sm text-danger">{queryResult.error}</p> : queryResult && <pre {...scrollRegion("Query result")} className="max-h-48 overflow-auto rounded-lg bg-surface-2 p-2 font-mono text-xs">{queryResult.matches.length ? JSON.stringify(queryResult.matches.length === 1 ? queryResult.matches[0].value : queryResult.matches.map((match) => match.value), null, 2) : "No matches."}</pre>}
            <p className={subtle}>Examples: <code>$..city</code>, <code>$.orders[0]</code>, <code>$.orders[?(@.total &gt; 10)]</code></p>
          </div>
        </Panel>
      </div>
    </div>
  </div>;
}

export function JsonDiffTool() {
  const [left, setLeft] = useState(JSON.stringify({ name: "Ana", plan: "pro", seats: 5, tags: ["a", "b"], billing: { cycle: "monthly" } }, null, 2));
  const [right, setRight] = useState(JSON.stringify({ name: "Ana", plan: "team", seats: 8, tags: ["a", "b", "c"], billing: { cycle: "yearly", vat: true } }, null, 2));
  const a = useMemo(() => parse(left), [left]), b = useMemo(() => parse(right), [right]);
  const changes = a.value !== undefined && b.value !== undefined ? diffJson(a.value, b.value) : null;
  const show = (value: Json | undefined) => JSON.stringify(value);
  const icon = { added: "+", removed: "−", changed: "~" }, tone = { added: "text-success", removed: "text-danger", changed: "text-amber-700 dark:text-amber-400" };
  return <div className="grid gap-3">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
      {([["Original", left, setLeft, a.error], ["Changed", right, setRight, b.error]] as const).map(([label, text, set, error]) => <Panel key={label}>
        <PanelHeader as="div" title={<label htmlFor={"json-diff-" + label}>{label}</label>} />
        <textarea id={"json-diff-" + label} className={editorClasses({ height: "h-[clamp(12rem,35svh,24rem)]" })} spellCheck={false} value={text} onChange={(event) => set(event.target.value)} />
        {error && <Alert className="m-3">{error}</Alert>}
      </Panel>)}
    </div>
    <Panel>
      <PanelHeader title={changes ? (changes.length ? `${changes.length} difference${changes.length === 1 ? "" : "s"}` : "No differences") : "Differences"}>{changes && <CopyButton text={changes.map((change) => `${icon[change.kind]} ${change.path}: ${change.kind === "added" ? show(change.after) : change.kind === "removed" ? show(change.before) : `${show(change.before)} → ${show(change.after)}`}`).join("\n")} />}</PanelHeader>
      {!changes ? <p className="p-4 text-sm text-muted">Both sides must be valid JSON.</p> : !changes.length ? <p className="p-4 text-sm text-success">The two documents are equal (key order is ignored).</p>
        : <ul className="divide-y divide-line font-mono text-sm">{changes.map((change, index) => <li key={index} className="grid grid-cols-[1.5rem_minmax(0,auto)_minmax(0,1fr)] gap-2 px-4 py-1.5">
          <span role="img" className={cx("font-bold", tone[change.kind])} aria-label={change.kind}>{icon[change.kind]}</span><span className="break-all">{change.path}</span>
          <span className="[overflow-wrap:anywhere] text-muted">{change.kind === "added" ? <span className="text-success">{show(change.after)}</span> : change.kind === "removed" ? <span className="text-danger line-through">{show(change.before)}</span> : <><span className="text-danger line-through">{show(change.before)}</span> → <span className="text-success">{show(change.after)}</span></>}</span>
        </li>)}</ul>}
    </Panel>
  </div>;
}

const diffSamples: Record<string, [string, string]> = {
  "markdown-diff": ["# Setup\n\nInstall the **CLI** and run it:\n\n- Download the app\n- Run `atlas init`\n\nSee the [guide](https://example.com).", "# Setup\n\nInstall the *CLI* and run it:\n\n* Download the app\n* Run `atlas init --yes`\n\nSee the [guide](https://example.com/start)."],
};
const defaultSample: [string, string] = ["The quick brown fox\njumps over the lazy dog.\nIt was a sunny day.\nThe end.", "The quick red fox\njumps over the lazy dog.\nIt was a sunny day,\nand everyone smiled.\nThe end."];

export function DiffCheckerTool({ tool }: { tool: Tool }) {
  const markdown = tool.slug === "markdown-diff";
  const [left, setLeft] = useState((diffSamples[tool.slug] ?? defaultSample)[0]);
  const [right, setRight] = useState((diffSamples[tool.slug] ?? defaultSample)[1]);
  // Two columns are too narrow to read on a phone; start unified there. (Rendered on the client only, so this can read the width.)
  const [mode, setMode] = useState<"split" | "unified">(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches ? "unified" : "split");
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [textOnly, setTextOnly] = useState(false);
  // "Text only" compares what a reader sees, so changing * to - or **bold** to *italic* doesn't count.
  const ops = useMemo(() => {
    const plain = markdown && textOnly;
    return diffLines(plain ? markdownToPlain(left) : left, plain ? markdownToPlain(right) : right, { ignoreWhitespace, ignoreCase });
  }, [left, right, ignoreWhitespace, ignoreCase, markdown, textOnly]);
  // Pair adjacent removed/added lines so changed lines can show word-level differences.
  const rows = useMemo(() => {
    const out: { left?: string; right?: string; type: "same" | "change" | "add" | "remove"; leftNo?: number; rightNo?: number }[] = [];
    let l = 1, r = 1;
    for (let i = 0; i < ops.length;) {
      if (ops[i].type === "same") { out.push({ left: ops[i].text, right: ops[i].text, type: "same", leftNo: l++, rightNo: r++ }); i++; continue; }
      const removed: string[] = [], added: string[] = [];
      while (i < ops.length && ops[i].type === "remove") removed.push(ops[i++].text);
      while (i < ops.length && ops[i].type === "add") added.push(ops[i++].text);
      for (let k = 0; k < Math.max(removed.length, added.length); k++) {
        const a = removed[k], b = added[k];
        out.push({ left: a, right: b, type: a !== undefined && b !== undefined ? "change" : a !== undefined ? "remove" : "add", leftNo: a !== undefined ? l++ : undefined, rightNo: b !== undefined ? r++ : undefined });
      }
    }
    return out;
  }, [ops]);
  const added = ops.filter((op) => op.type === "add").length, removed = ops.filter((op) => op.type === "remove").length;
  const words = (a: string, b: string, side: "left" | "right") => diffWords(a, b).filter((op) => side === "left" ? op.type !== "add" : op.type !== "remove").map((op, index) => op.type === "same" ? <span key={index}>{op.text}</span> : <mark key={index} className={side === "left" ? "rounded-sm bg-danger/25 text-inherit" : "rounded-sm bg-success/30 text-inherit"}>{op.text}</mark>);
  const unified = ops.map((op) => (op.type === "add" ? "+ " : op.type === "remove" ? "- " : "  ") + op.text).join("\n");
  const cell = "px-2 py-0.5 font-mono text-[0.82rem] whitespace-pre-wrap [overflow-wrap:anywhere]";
  return <div className="grid gap-3">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
      {([[markdown ? "Original Markdown" : "Original", left, setLeft], [markdown ? "Changed Markdown" : "Changed", right, setRight]] as const).map(([label, text, set]) => <Panel key={label}>
        <PanelHeader as="div" title={<label htmlFor={"diff-" + label.replace(/\W+/g, "-")}>{label}</label>}><button type="button" className={linkButton} onClick={() => set("")}>Clear</button></PanelHeader>
        <textarea id={"diff-" + label.replace(/\W+/g, "-")} className={editorClasses({ height: "h-[clamp(10rem,30svh,22rem)]" })} spellCheck={false} value={text} onChange={(event) => set(event.target.value)} />
      </Panel>)}
    </div>
    <Panel>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-line px-4 py-2">
        <p className="mr-auto text-sm" role="status"><span className="font-semibold text-success">+{added}</span> <span className="font-semibold text-danger">−{removed}</span> lines{!added && !removed ? " · identical" : ""}</p>
        {markdown && <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={textOnly} onChange={(event) => setTextOnly(event.target.checked)} />Ignore formatting (compare text only)</label>}
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={ignoreWhitespace} onChange={(event) => setIgnoreWhitespace(event.target.checked)} />Ignore whitespace</label>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={ignoreCase} onChange={(event) => setIgnoreCase(event.target.checked)} />Ignore case</label>
        <div className="w-56"><Segmented label="View" value={mode} options={[["split", "Side by side"], ["unified", "Unified"]]} onChange={setMode} /></div>
        <CopyButton text={unified} label="Copy diff" />
      </div>
      {mode === "unified" ? <div {...scrollRegion("Differences")} className="max-h-[70svh] overflow-auto">{ops.map((op, index) => <div key={index} className={cx(cell, op.type === "add" ? "bg-success-soft" : op.type === "remove" ? "bg-danger-soft" : "")}><span className="mr-2 select-none text-muted">{op.type === "add" ? "+" : op.type === "remove" ? "−" : " "}</span>{op.text || " "}</div>)}</div>
        : <div {...scrollRegion("Differences")} className="max-h-[70svh] overflow-auto"><table className="w-full table-fixed border-collapse"><tbody>{rows.map((row, index) => <tr key={index} className="align-top">
          <td className="w-10 px-1 text-right text-xs text-muted select-none">{row.leftNo}</td>
          <td className={cx(cell, "border-r border-line", (row.type === "remove" || row.type === "change") && "bg-danger-soft")}>{row.type === "change" ? words(row.left!, row.right!, "left") : row.left ?? ""}</td>
          <td className="w-10 px-1 text-right text-xs text-muted select-none">{row.rightNo}</td>
          <td className={cx(cell, (row.type === "add" || row.type === "change") && "bg-success-soft")}>{row.type === "change" ? words(row.left!, row.right!, "right") : row.right ?? ""}</td>
        </tr>)}</tbody></table></div>}
    </Panel>
  </div>;
}

