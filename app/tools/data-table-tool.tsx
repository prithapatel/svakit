"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, FileUp, Plus, Table2, Trash2, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { delimiters } from "@/lib/tabular-data";
import type { Delimiter } from "@/lib/tabular-data";
import * as T from "@/lib/data/table";
import type { Filter, FillStrategy, Profile, SortKey, Table, WriteOptions } from "@/lib/data/table";
import { Alert, Field, Panel, PanelHeader, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton, editorClasses } from "./common";
import { useFileIntake } from "./file-intake";
import { downloadText } from "./workspace-panels";
import { ChartView } from "./data-chart";

const sample = `order_id,date,region,product,units,price,customer
1001,2026-01-05,North,Notebook,12,4.50,Ana Silva
1002,2026-01-05,South,Pen,40,1.20,Ben Okafor
1003,2026-01-07,North,Backpack,3,39.00,
1004,2026-01-09,East,Notebook,8,4.50,Chloé Martin
1005,2026-01-09,West,Pen,,1.20,Diego López
1002,2026-01-05,South,Pen,40,1.20,Ben Okafor
1006,2026-02-02,East,Backpack,5,39.00,Emma Wilson
1007,2026-02-03,South,Notebook,15,4.50,Farid Rahman
1008,2026-02-10,North,Pen,25,1.20, grace  kim
1009,2026-02-14,West,Backpack,2,N/A,Hiro Tanaka
1010,2026-03-01,East,Pen,60,1.20,Ana Silva
1011,2026-03-03,North,Notebook,20,4.50,Ben Okafor`;

const isTextFile = (file: File) => /\.(csv|tsv|txt|tab)$/i.test(file.name) || /csv|tab-separated|text\/plain/.test(file.type);

/** The CSV input every data tool shares: paste, open, or drop a file; header and delimiter options. */
function useTableInput(slug: Tool["slug"], defaultDelimiter: Delimiter | "auto" = "auto") {
  const [text, setText] = useState(sample);
  const [header, setHeader] = useState(true);
  const [delimiter, setDelimiter] = useState<Delimiter | "auto">(defaultDelimiter);
  const [name, setName] = useState("data");
  const intake = useFileIntake({ slug, accept: ".csv,.tsv,.txt,.tab,text/csv", allows: isTextFile, onFiles: ([file]) => { setName(file.name.replace(/\.[^.]+$/, "")); void file.text().then(setText); } });
  const parsed = useMemo(() => text.trim() ? T.parseTable(text, { delimiter, header }) : null, [text, delimiter, header]);
  const panel = <Panel>
    <PanelHeader as="div" title={<label htmlFor={slug + "-csv"}>Your data</label>}>
      <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open file</button>
      <button type="button" className={linkButton} onClick={() => setText(sample)}>Sample</button>
      <button type="button" className={linkButton} disabled={!text} onClick={() => setText("")}>Clear</button>
    </PanelHeader>
    <textarea id={slug + "-csv"} className={cx(editorClasses({ height: "h-[clamp(9rem,26svh,18rem)]" }), "whitespace-pre")} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste CSV or TSV, or open a file. Cells copied from a spreadsheet paste as tab-separated text." />
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-t border-line px-4 py-3">
      <Field label="Delimiter" className="w-44"><select value={delimiter} onChange={(event) => setDelimiter(event.target.value as Delimiter | "auto")}><option value="auto">Detect{parsed && delimiter === "auto" ? ` (${delimiters[parsed.delimiter]})` : ""}</option>{(Object.keys(delimiters) as Delimiter[]).map((d) => <option key={d} value={d}>{delimiters[d]}</option>)}</select></Field>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={header} onChange={(event) => setHeader(event.target.checked)} />First row is the header</label>
      {parsed && <p className={subtle + " ml-auto"}>{parsed.rows.length.toLocaleString()} rows × {parsed.headers.length} columns</p>}
    </div>
    {parsed && parsed.problems > 0 && <p className="border-t border-line px-4 py-2 text-sm text-amber-700 dark:text-amber-400">{parsed.problems} {parsed.problems === 1 ? "row doesn’t" : "rows don’t"} have the expected number of fields (first: {parsed.firstProblem}). Short rows are padded with empty cells.</p>}
  </Panel>;
  return { intake, parsed, panel, name, header };
}

function PreviewTable({ table, caption, highlight, limit = 200 }: { table: Table; caption?: string; highlight?: (row: number, col: number) => boolean; limit?: number }) {
  const types = useMemo(() => table.headers.map((_, i) => T.columnType(table.rows.slice(0, 500).map((r) => r[i] ?? ""))), [table]);
  return <div {...scrollRegion(caption ?? "Table preview")} className="relative max-h-[60svh] overflow-auto">
    <table className="w-full border-separate border-spacing-0 text-sm">
      {caption && <caption className="sr-only">{caption}</caption>}
      <thead className="sticky top-0 z-10 bg-surface"><tr>
        <th scope="col" className="border-b border-line px-2 py-2 text-right text-xs font-normal text-muted">#</th>
        {table.headers.map((h, i) => <th key={i} scope="col" className={cx("border-b border-line px-3 py-2 font-semibold whitespace-nowrap", T.numeric(types[i]) ? "text-right" : "text-left")}>{h || <span className="text-muted">(blank)</span>}</th>)}
      </tr></thead>
      <tbody>{table.rows.slice(0, limit).map((row, r) => <tr key={r} className="hover:bg-surface-2">
        <td className="border-b border-line px-2 py-1.5 text-right text-xs text-muted tabular-nums">{r + 1}</td>
        {table.headers.map((_, c) => { const v = row[c] ?? ""; return <td key={c} className={cx("max-w-72 truncate border-b border-line px-3 py-1.5", T.numeric(types[c]) && "text-right tabular-nums", T.isMissing(v) && "text-muted italic", highlight?.(r, c) && "bg-amber-100 dark:bg-amber-400/15")} title={v.length > 40 ? v : undefined}>{v === "" ? "—" : v}</td>; })}
      </tr>)}</tbody>
    </table>
    {table.rows.length > limit && <p className={subtle + " p-3"}>Showing the first {limit} of {table.rows.length.toLocaleString()} rows. Downloads include every row.</p>}
    {!table.rows.length && <p className={subtle + " p-4"}>No rows.</p>}
  </div>;
}

/** Download and copy controls with the output format options used by every tool. */
function Output({ table, name, suffix, defaults, children }: { table: Table; name: string; suffix: string; defaults?: Partial<WriteOptions>; children?: React.ReactNode }) {
  const [options, setOptions] = useState<WriteOptions>({ ...T.defaultWrite, ...defaults });
  const text = useMemo(() => T.writeTable(table, options), [table, options]);
  const ext = options.delimiter === "\t" ? "tsv" : "csv";
  return <Panel>
    <PanelHeader title={`Result · ${table.rows.length.toLocaleString()} rows × ${table.headers.length} columns`}>
      <CopyButton text={text} />
      <button type="button" className={button("primary")} onClick={() => downloadText(text, ext === "tsv" ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8", `${name}-${suffix}.${ext}`)}><Download aria-hidden="true" />Download .{ext}</button>
    </PanelHeader>
    {children}
    <PreviewTable table={table} caption="Result" />
    <details className="border-t border-line px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">File options</summary>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        <Field label="Delimiter"><select value={options.delimiter} onChange={(event) => setOptions({ ...options, delimiter: event.target.value })}>{(Object.keys(delimiters) as Delimiter[]).map((d) => <option key={d} value={d}>{delimiters[d]}</option>)}</select></Field>
        <Field label="Quotes"><select value={options.quote} onChange={(event) => setOptions({ ...options, quote: event.target.value as WriteOptions["quote"] })}><option value="needed">Only when needed</option><option value="text">Around text</option><option value="all">Around everything</option></select></Field>
        <Field label="Line endings"><select value={options.lineEnding} onChange={(event) => setOptions({ ...options, lineEnding: event.target.value as "\n" })}><option value={"\n"}>LF (Mac, Linux, web)</option><option value={"\r\n"}>CRLF (Windows)</option></select></Field>
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={options.bom} onChange={(event) => setOptions({ ...options, bom: event.target.checked })} />Add BOM (so Excel reads accents)</label>
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={options.protectFormulas} onChange={(event) => setOptions({ ...options, protectFormulas: event.target.checked })} />Protect against formula injection</label>
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={options.header} onChange={(event) => setOptions({ ...options, header: event.target.checked })} />Include header row</label>
      </div>
    </details>
  </Panel>;
}

function ColumnPicker({ headers, selected, onChange, label }: { headers: string[]; selected: number[]; onChange: (cols: number[]) => void; label: string }) {
  return <fieldset className="grid gap-1.5">
    <legend className="text-sm font-semibold">{label}</legend>
    <div className="flex flex-wrap gap-1.5">{headers.map((h, i) => <button key={i} type="button" aria-pressed={selected.includes(i)} onClick={() => onChange(selected.includes(i) ? selected.filter((c) => c !== i) : [...selected, i].sort((a, b) => a - b))}
      className={cx("min-h-9 rounded-lg border px-3 text-sm", selected.includes(i) ? "border-brand bg-brand text-brand-ink" : "border-line hover:bg-surface-2")}>{h || `column ${i + 1}`}</button>)}</div>
  </fieldset>;
}
const ColumnSelect = ({ headers, value, onChange, label }: { headers: string[]; value: number; onChange: (v: number) => void; label: string }) =>
  <Field label={label}><select value={value} onChange={(event) => onChange(Number(event.target.value))}>{headers.map((h, i) => <option key={i} value={i}>{h || `column ${i + 1}`}</option>)}</select></Field>;

const typeLabel: Record<T.ColumnType, string> = { empty: "Empty", integer: "Whole numbers", number: "Numbers", percent: "Percent", currency: "Money", date: "Dates", boolean: "Yes / no", text: "Text" };
const fmt = (n: number | undefined) => n === undefined || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function ProfileCard({ p, rows }: { p: Profile; rows: number }) {
  const filled = rows ? (rows - p.missing) / rows : 0;
  return <li className="grid content-start gap-2 rounded-xl border border-line p-3">
    <div className="flex items-baseline justify-between gap-2"><p className="truncate font-bold" title={p.name}>{p.name || "(blank)"}</p><span className="shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-semibold">{typeLabel[p.type]}</span></div>
    <div className="grid gap-1">
      <div className="h-1.5 overflow-clip rounded-full bg-surface-3" role="img" aria-label={`${Math.round(filled * 100)}% filled`}><div className="h-full rounded-full bg-brand dark:bg-accent" style={{ width: filled * 100 + "%" }} /></div>
      <p className="text-xs text-muted">{p.missing ? `${p.missing} missing (${Math.round(p.missing / rows * 100)}%)` : "No missing values"} · {p.unique} unique</p>
    </div>
    {T.numeric(p.type) ? <dl className="grid grid-cols-3 gap-x-2 gap-y-1 text-xs tabular-nums">
      {([["Min", p.min], ["Median", p.median], ["Max", p.max], ["Mean", p.mean], ["Sum", p.sum], ["Std dev", p.sd]] as const).map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="font-semibold">{fmt(v)}</dd></div>)}
    </dl> : <ul className="grid gap-0.5 text-xs">{p.top.slice(0, 3).map(([v, c]) => <li key={v} className="flex justify-between gap-2"><span className="truncate">{v}</span><span className="text-muted tabular-nums">{c}×</span></li>)}</ul>}
    {(p.outliers ?? 0) > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{p.outliers} possible {p.outliers === 1 ? "outlier" : "outliers"} (1.5 × IQR)</p>}
  </li>;
}

export function DataTableTool({ tool }: { tool: Tool }) {
  const slug = tool.slug;
  const input = useTableInput(slug, slug === "tsv-to-csv" ? "\t" : slug === "csv-to-tsv" ? "," : "auto");
  const { parsed } = input;
  return <div {...input.intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3">
    {input.intake.input}
    {input.panel}
    {!parsed ? <Panel><p className="p-6 text-center text-sm text-muted"><Table2 className="mx-auto mb-2 size-6" aria-hidden="true" />Paste data or open a CSV file to start.</p></Panel>
      : <Body key={slug + parsed.headers.join("|")} slug={slug} table={parsed} name={input.name} />}
  </div>;
}

function Body({ slug, table, name }: { slug: Tool["slug"]; table: Table; name: string }) {
  const profiles = useMemo(() => slug === "csv-analyzer" || slug === "csv-missing" ? T.profileColumns(table) : [], [slug, table]);
  const [cols, setCols] = useState<number[]>([]);
  const [error, setError] = useState("");

  if (slug === "csv-analyzer") {
    const missing = profiles.reduce((s, p) => s + p.missing, 0), dupes = T.findDuplicates(table, { columns: [], ignoreCase: false, trim: true }).duplicateRows;
    return <>
      <Panel>
        <dl className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-4">
          {([["Rows", table.rows.length], ["Columns", table.headers.length], ["Missing cells", missing], ["Duplicate rows", dupes]] as const).map(([k, v]) => <div key={k} className="rounded-xl bg-surface-2 p-3"><dt className="text-sm text-muted">{k}</dt><dd className="text-2xl font-bold">{v.toLocaleString()}</dd></div>)}
        </dl>
      </Panel>
      <Panel><PanelHeader title="Columns" /><ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2 p-4">{profiles.map((p) => <ProfileCard key={p.index} p={p} rows={table.rows.length} />)}</ul></Panel>
      <Panel><PanelHeader title="Data" /><PreviewTable table={table} /></Panel>
    </>;
  }
  if (slug === "csv-chart") return <ChartView table={table} name={name} />;
  if (slug === "csv-studio") return <Studio table={table} name={name} />;
  if (slug === "csv-cleaner") return <Cleaner table={table} name={name} />;
  if (slug === "csv-duplicates") {
    const result = T.findDuplicates(table, { columns: cols, ignoreCase: true, trim: true });
    const dupeRows = new Set(result.groups.flatMap((g) => g.slice(1)));
    return <>
      <Panel><div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <ColumnPicker headers={table.headers} selected={cols} onChange={setCols} label="Compare these columns (none selected = whole row)" />
        <p className="text-sm" role="status"><strong>{result.duplicateRows}</strong> duplicate {result.duplicateRows === 1 ? "row" : "rows"} in {result.groups.length} {result.groups.length === 1 ? "group" : "groups"}. Matching ignores case and spaces at the ends. The first copy of each is kept.</p>
      </div></Panel>
      <Panel><PanelHeader title="Duplicates highlighted" /><PreviewTable table={table} highlight={(r) => dupeRows.has(r)} /></Panel>
      <Output table={result.unique} name={name} suffix="deduplicated" />
    </>;
  }
  if (slug === "csv-missing") return <Missing table={table} profiles={profiles} name={name} />;
  if (slug === "csv-sort-filter") return <SortFilter table={table} name={name} />;
  if (slug === "csv-split-column") return <Splitter table={table} name={name} />;
  if (slug === "csv-merge-columns") return <Merger table={table} name={name} />;
  if (slug === "csv-formatter") return <Formatter table={table} name={name} />;
  // Delimiter converters
  const target = slug === "tsv-to-csv" ? "," : slug === "csv-to-tsv" ? "\t" : ";";
  return <>{error && <Alert>{error}</Alert>}<Converter table={table} name={name} initial={target} onError={setError} fixed={slug !== "csv-delimiter-converter"} /></>;
}

function Converter({ table, name, initial, fixed }: { table: Table; name: string; initial: string; onError: (e: string) => void; fixed: boolean }) {
  const [delimiter, setDelimiter] = useState(initial);
  return <>
    {!fixed && <Panel><div className="p-4"><Segmented label="Convert to" value={delimiter} options={[[",", "Comma ,"], [";", "Semicolon ;"], ["\t", "Tab"], ["|", "Pipe |"]]} onChange={setDelimiter} /></div></Panel>}
    <Output key={delimiter} table={table} name={name} suffix={delimiter === "\t" ? "tabs" : delimiter === ";" ? "semicolons" : delimiter === "|" ? "pipes" : "commas"} defaults={{ delimiter }} />
  </>;
}

function Cleaner({ table, name }: { table: Table; name: string }) {
  const [o, setO] = useState<T.CleanOptions>({ trim: true, collapseSpaces: true, emptyRows: true, emptyColumns: true, invisible: true, headers: "keep", numbers: false, missingAs: null });
  const { table: cleaned, changes } = useMemo(() => T.cleanTable(table, o), [table, o]);
  const toggle = (key: keyof T.CleanOptions, label: string) => <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={o[key] === true} onChange={(event) => setO({ ...o, [key]: event.target.checked })} />{label}</label>;
  return <>
    <Panel><div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 p-4 sm:grid-cols-2 lg:grid-cols-3">
      {toggle("trim", "Trim spaces at the start and end")}{toggle("collapseSpaces", "Collapse repeated spaces")}{toggle("invisible", "Remove invisible characters")}
      {toggle("emptyRows", "Remove empty rows")}{toggle("emptyColumns", "Remove empty columns")}{toggle("numbers", "Turn 1,234.50 into 1234.5")}
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={o.missingAs !== null} onChange={(event) => setO({ ...o, missingAs: event.target.checked ? "" : null })} />Blank out N/A, null, and -</label>
      <Field label="Column names"><select value={o.headers} onChange={(event) => setO({ ...o, headers: event.target.value as T.CleanOptions["headers"] })}><option value="keep">Keep as they are</option><option value="snake">snake_case</option><option value="lower">lowercase</option><option value="title">Title Case</option></select></Field>
    </div>
      <p role="status" className={subtle + " border-t border-line px-4 py-2.5"}>{changes.cells} {changes.cells === 1 ? "cell" : "cells"} changed · {changes.rows} empty rows and {changes.columns} empty columns removed.</p></Panel>
    <Output table={cleaned} name={name} suffix="clean" />
  </>;
}

function Missing({ table, profiles, name }: { table: Table; profiles: Profile[]; name: string }) {
  const withGaps = profiles.filter((p) => p.missing > 0);
  const [cols, setCols] = useState<number[]>(withGaps.map((p) => p.index));
  const [strategy, setStrategy] = useState<FillStrategy>("value");
  const [value, setValue] = useState("");
  const result = useMemo(() => T.fillMissing(table, cols, strategy, value), [table, cols, strategy, value]);
  const rows = table.rows.length, totalMissing = profiles.reduce((s, p) => s + p.missing, 0), completeRows = table.rows.filter((r) => r.every((c) => !T.isMissing(c))).length;
  return <>
    <Panel>
      <PanelHeader title="Missing values by column" />
      <p className="px-4 pt-3 text-sm"><strong>{totalMissing}</strong> missing {totalMissing === 1 ? "cell" : "cells"}. <strong>{completeRows}</strong> of {rows} rows are complete. Empty cells and N/A, null, none, and - count as missing.</p>
      <ul className="grid gap-2 p-4">{profiles.map((p) => <li key={p.index} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm">
        <span className="truncate font-semibold" title={p.name}>{p.name}</span>
        <div className="h-2 overflow-clip rounded-full bg-surface-3"><div className={cx("h-full rounded-full", p.missing ? "bg-danger" : "bg-transparent")} style={{ width: (rows ? p.missing / rows * 100 : 0) + "%" }} /></div>
        <span className="text-right tabular-nums text-muted">{p.missing} ({rows ? Math.round(p.missing / rows * 100) : 0}%)</span>
      </li>)}</ul>
    </Panel>
    <Panel><PanelHeader title="Fill the gaps" /><div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
      <ColumnPicker headers={table.headers} selected={cols} onChange={setCols} label="Columns" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        <Field label="Replace missing values with"><select value={strategy} onChange={(event) => setStrategy(event.target.value as FillStrategy)}>
          <option value="value">A fixed value</option><option value="mean">The column’s average</option><option value="median">The column’s median</option><option value="mode">The most common value</option><option value="previous">The value above (fill down)</option><option value="next">The value below (fill up)</option><option value="drop-rows">Nothing: remove those rows</option>
        </select></Field>
        {strategy === "value" && <Field label="Value"><input type="text" value={value} placeholder="e.g. 0 or Unknown" onChange={(event) => setValue(event.target.value)} /></Field>}
      </div>
    </div></Panel>
    <Output table={result} name={name} suffix="filled" />
  </>;
}

function SortFilter({ table, name }: { table: Table; name: string }) {
  const [keys, setKeys] = useState<SortKey[]>([{ column: 0, direction: "asc" }]);
  const [filters, setFilters] = useState<Filter[]>([]);
  const [mode, setMode] = useState<"all" | "any">("all");
  const [search, setSearch] = useState("");
  let result: Table = table, error = "";
  try {
    result = T.filterTable(table, filters.filter((f) => f.op === "empty" || f.op === "not-empty" || f.value !== ""), mode);
    if (search.trim()) result = { headers: result.headers, rows: result.rows.filter((r) => r.some((c) => c.toLowerCase().includes(search.trim().toLowerCase()))) };
    result = T.sortTable(result, keys);
  } catch (cause) { error = cause instanceof Error ? cause.message : "This filter can’t be used."; }
  return <>
    <Panel><div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
      <Field label="Search all columns"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Type to keep rows that contain this text" /></Field>
      <fieldset className="grid gap-2"><legend className="text-sm font-semibold">Sort by</legend>
        {keys.map((k, i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
          <select aria-label={`Sort column ${i + 1}`} value={k.column} onChange={(event) => setKeys(keys.map((x, j) => j === i ? { ...x, column: Number(event.target.value) } : x))}>{table.headers.map((h, c) => <option key={c} value={c}>{i ? "then by " : ""}{h}</option>)}</select>
          <button type="button" className={button("secondary")} aria-label={k.direction === "asc" ? "A→Z, ascending (switch to Z→A)" : "Z→A, descending (switch to A→Z)"} onClick={() => setKeys(keys.map((x, j) => j === i ? { ...x, direction: x.direction === "asc" ? "desc" : "asc" } : x))}>{k.direction === "asc" ? <><ArrowUp aria-hidden="true" />A→Z</> : <><ArrowDown aria-hidden="true" />Z→A</>}</button>
          <button type="button" className={button("ghost")} aria-label="Remove this sort" disabled={keys.length === 1} onClick={() => setKeys(keys.filter((_, j) => j !== i))}><X aria-hidden="true" /></button>
        </div>)}
        {keys.length < 3 && <button type="button" className={cx(linkButton, "justify-self-start")} onClick={() => setKeys([...keys, { column: Math.min(1, table.headers.length - 1), direction: "asc" }])}><Plus aria-hidden="true" />Add a sort level</button>}
      </fieldset>
      <fieldset className="grid gap-2"><legend className="text-sm font-semibold">Keep rows where</legend>
        {filters.length > 1 && <div className="w-64"><Segmented label="Match" value={mode} options={[["all", "All filters"], ["any", "Any filter"]]} onChange={setMode} /></div>}
        {filters.map((f, i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,1fr)_auto] sm:items-center">
          <select aria-label="Column" value={f.column} onChange={(event) => setFilters(filters.map((x, j) => j === i ? { ...x, column: Number(event.target.value) } : x))}>{table.headers.map((h, c) => <option key={c} value={c}>{h}</option>)}</select>
          <select aria-label="Condition" value={f.op} onChange={(event) => setFilters(filters.map((x, j) => j === i ? { ...x, op: event.target.value as Filter["op"] } : x))}>{T.filterOps.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          {f.op !== "empty" && f.op !== "not-empty" ? <input type="text" aria-label="Value" value={f.value} onChange={(event) => setFilters(filters.map((x, j) => j === i ? { ...x, value: event.target.value } : x))} /> : <span />}
          <button type="button" className={button("ghost")} aria-label="Remove this filter" onClick={() => setFilters(filters.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" /></button>
        </div>)}
        <button type="button" className={cx(linkButton, "justify-self-start")} onClick={() => setFilters([...filters, { column: 0, op: "contains", value: "" }])}><Plus aria-hidden="true" />Add a filter</button>
      </fieldset>
      {error && <Alert>{error}</Alert>}
    </div></Panel>
    <Output table={result} name={name} suffix="sorted" />
  </>;
}

function Splitter({ table, name }: { table: Table; name: string }) {
  const guess = Math.max(0, table.headers.findIndex((_, i) => table.rows.some((r) => /[ ,;|/-]/.test(r[i] ?? "")) && T.columnType(table.rows.map((r) => r[i] ?? "")) === "text"));
  const [column, setColumn] = useState(guess);
  const [separator, setSeparator] = useState(" ");
  const [custom, setCustom] = useState("");
  const [limit, setLimit] = useState(2);
  const [names, setNames] = useState("");
  const [keep, setKeep] = useState(false);
  const sep = separator === "custom" ? custom : separator;
  const result = T.splitColumn(table, column, { separator: sep, limit, names: names.split(",").map((n) => n.trim()), keepOriginal: keep, trim: true });
  return <>
    <Panel><div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <ColumnSelect headers={table.headers} value={column} onChange={setColumn} label="Column to split" />
      <Field label="Split at"><select value={separator} onChange={(event) => setSeparator(event.target.value)}><option value=" ">Space</option><option value=",">Comma</option><option value=";">Semicolon</option><option value="-">Hyphen</option><option value="/">Slash</option><option value="|">Pipe</option><option value="@">@ (emails)</option><option value="custom">Other…</option></select></Field>
      {separator === "custom" && <Field label="Separator"><input type="text" value={custom} onChange={(event) => setCustom(event.target.value)} /></Field>}
      <Field label="Into at most" hint="The last column keeps the rest, so “Chloé de la Cruz” splits into Chloé + de la Cruz."><select value={limit} onChange={(event) => setLimit(Number(event.target.value))}><option value={0}>As many parts as needed</option>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} columns</option>)}</select></Field>
      <Field label="New column names (optional)"><input type="text" value={names} placeholder="first_name, last_name" onChange={(event) => setNames(event.target.value)} /></Field>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} />Keep the original column</label>
    </div></Panel>
    <Output table={result.table} name={name} suffix="split" />
  </>;
}

function Merger({ table, name }: { table: Table; name: string }) {
  const [cols, setCols] = useState<number[]>(table.headers.length > 1 ? [table.headers.length - 2, table.headers.length - 1] : [0]);
  const [separator, setSeparator] = useState(" ");
  const [template, setTemplate] = useState("");
  const [newName, setNewName] = useState("merged");
  const [remove, setRemove] = useState(false);
  const result = T.mergeColumns(table, cols, { separator, template, name: newName, removeOriginal: remove, skipEmpty: true });
  return <>
    <Panel><div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
      <ColumnPicker headers={table.headers} selected={cols} onChange={setCols} label="Columns to join, in table order" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        <Field label="Separator"><select value={separator} onChange={(event) => setSeparator(event.target.value)}><option value=" ">Space</option><option value=", ">Comma and space</option><option value="-">Hyphen</option><option value="_">Underscore</option><option value=" / ">Slash</option><option value="">Nothing</option></select></Field>
        <Field label="Or a template" hint={`Use column names in braces: {${table.headers[0] ?? "name"}} – {${table.headers[1] ?? "city"}}`}><input type="text" value={template} placeholder="{region} – {product}" onChange={(event) => setTemplate(event.target.value)} /></Field>
        <Field label="New column name"><input type="text" value={newName} onChange={(event) => setNewName(event.target.value)} /></Field>
      </div>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={remove} onChange={(event) => setRemove(event.target.checked)} />Remove the original columns</label>
    </div></Panel>
    <Output table={result} name={name} suffix="merged" />
  </>;
}

function Formatter({ table, name }: { table: Table; name: string }) {
  const [view, setView] = useState<"csv" | "aligned" | "markdown">("csv");
  const pretty = view === "csv" ? "" : T.prettyTable(table, view);
  return <>
    <Panel><div className="p-4"><Segmented label="Format as" value={view} options={[["csv", "Clean CSV"], ["aligned", "Aligned text"], ["markdown", "Markdown table"]]} onChange={setView} /></div></Panel>
    {view === "csv" ? <Output table={table} name={name} suffix="formatted" />
      : <Panel>
        <PanelHeader title={view === "markdown" ? "Markdown table" : "Aligned columns"}><CopyButton text={pretty} /><button type="button" className={button("primary")} onClick={() => downloadText(pretty, view === "markdown" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8", `${name}.${view === "markdown" ? "md" : "txt"}`)}><Download aria-hidden="true" />Download</button></PanelHeader>
        <pre {...scrollRegion("Table text")} className="max-h-[60svh] overflow-auto p-4 font-mono text-xs leading-relaxed">{pretty}</pre>
      </Panel>}
  </>;
}

// --- Studio: an editable grid ---

function Studio({ table: initial, name }: { table: Table; name: string }) {
  const [table, setTable] = useState<Table>(initial);
  const [sort, setSort] = useState<SortKey | null>(null);
  const [search, setSearch] = useState("");
  const [history, setHistory] = useState<Table[]>([]);
  const edit = (next: Table) => { setHistory((h) => [...h.slice(-30), table]); setTable(next); };
  const undo = () => { const last = history.at(-1); if (last) { setTable(last); setHistory(history.slice(0, -1)); } };
  const view = useMemo(() => {
    let rows = table.rows.map((row, index) => ({ row, index }));
    if (search.trim()) rows = rows.filter(({ row }) => row.some((c) => c.toLowerCase().includes(search.trim().toLowerCase())));
    if (sort) { const order = T.sortTable({ headers: table.headers, rows: rows.map((r) => [...r.row, String(r.index)]) }, [sort]).rows; rows = order.map((r) => ({ row: r.slice(0, -1), index: Number(r.at(-1)) })); }
    return rows;
  }, [table, sort, search]);
  const types = useMemo(() => table.headers.map((_, i) => T.columnType(table.rows.slice(0, 500).map((r) => r[i] ?? ""))), [table]);
  const setCell = (r: number, c: number, v: string) => { if (table.rows[r][c] === v) return; edit({ headers: table.headers, rows: table.rows.map((row, i) => i === r ? row.map((x, j) => j === c ? v : x) : row) }); };
  const grid = useRef<HTMLTableElement>(null);
  // Arrow keys and Enter move between cells like a spreadsheet.
  const move = (event: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    const delta = event.key === "ArrowDown" || event.key === "Enter" ? [1, 0] : event.key === "ArrowUp" ? [-1, 0] : null;
    if (!delta) return;
    event.preventDefault();
    grid.current?.querySelector<HTMLInputElement>(`[data-cell="${r + delta[0]}:${c}"]`)?.focus();
  };
  return <>
    <Panel><div className="flex flex-wrap items-end gap-2 p-3">
      <Field label="Search" className="min-w-48 flex-1"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter rows" /></Field>
      <button type="button" className={button("secondary")} onClick={() => edit({ headers: table.headers, rows: [...table.rows, table.headers.map(() => "")] })}><Plus aria-hidden="true" />Row</button>
      <button type="button" className={button("secondary")} onClick={() => edit({ headers: T.dedupeHeaders([...table.headers, "new_column"]), rows: table.rows.map((r) => [...r, ""]) })}><Plus aria-hidden="true" />Column</button>
      <button type="button" className={button("secondary")} disabled={!history.length} onClick={undo}>Undo</button>
    </div></Panel>
    <Panel>
      <PanelHeader title={`${table.rows.length.toLocaleString()} rows × ${table.headers.length} columns${search ? ` · ${view.length} shown` : ""}`}>
        <CopyButton text={T.writeTable(table)} />
        <button type="button" className={button("primary")} onClick={() => downloadText(T.writeTable(table), "text/csv;charset=utf-8", `${name}-edited.csv`)}><Download aria-hidden="true" />Download .csv</button>
      </PanelHeader>
      <div className="relative max-h-[65svh] overflow-auto">
        <table ref={grid} className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-surface"><tr>
            <th className="border-b border-line px-2 text-xs font-normal text-muted">#</th>
            {table.headers.map((h, c) => <th key={c} className="min-w-36 border-b border-l border-line p-0 font-semibold">
              <div className="flex items-center">
                <input aria-label={`Column ${c + 1} name`} defaultValue={h} onBlur={(event) => { const v = event.target.value; if (v !== h) edit({ headers: T.dedupeHeaders(table.headers.map((x, j) => j === c ? v : x)), rows: table.rows }); }} className="min-w-0 flex-1 rounded-none border-0 bg-transparent px-2 py-2 font-semibold" />
                <button type="button" className="grid size-8 shrink-0 place-items-center text-muted hover:text-ink" aria-label={`Sort by ${h}`} onClick={() => setSort(sort?.column === c ? (sort.direction === "asc" ? { column: c, direction: "desc" } : null) : { column: c, direction: "asc" })}>{sort?.column === c ? (sort.direction === "asc" ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />) : <ArrowDown className="size-4 opacity-30" />}</button>
                <button type="button" className="grid size-8 shrink-0 place-items-center text-muted hover:text-danger" aria-label={`Delete column ${h}`} onClick={() => edit({ headers: table.headers.filter((_, j) => j !== c), rows: table.rows.map((r) => r.filter((_, j) => j !== c)) })}><X className="size-4" /></button>
              </div>
            </th>)}
            <th className="border-b border-line"><span className="sr-only">Row actions</span></th>
          </tr></thead>
          <tbody>{view.slice(0, 500).map(({ row, index }, at) => <tr key={index} className="group">
            <td className="border-b border-line px-2 text-right text-xs text-muted tabular-nums">{index + 1}</td>
            {row.map((cell, c) => <td key={c} className="border-b border-l border-line p-0">
              <input data-cell={`${at}:${c}`} aria-label={`Row ${index + 1}, ${table.headers[c]}`} key={cell} defaultValue={cell} onBlur={(event) => setCell(index, c, event.target.value)} onKeyDown={(event) => move(event, at, c)}
                className={cx("w-full rounded-none border-0 bg-transparent px-2 py-1.5 focus:bg-surface-2", T.numeric(types[c]) && "text-right tabular-nums")} />
            </td>)}
            <td className="border-b border-line px-1"><button type="button" className="grid size-8 place-items-center text-muted opacity-60 group-hover:opacity-100 hover:text-danger" aria-label={`Delete row ${index + 1}`} onClick={() => edit({ headers: table.headers, rows: table.rows.filter((_, i) => i !== index) })}><Trash2 className="size-4" /></button></td>
          </tr>)}</tbody>
        </table>
        {view.length > 500 && <p className={subtle + " p-3"}>Showing 500 of {view.length.toLocaleString()} rows. Search to find others; downloads include every row.</p>}
      </div>
      <p className={subtle + " border-t border-line px-4 py-2"}>Click a cell to edit it. Enter and the arrow keys move down and up. Sorting and search change only the view.</p>
    </Panel>
  </>;
}
