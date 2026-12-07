import { useEffect, useRef, useState } from "react";
import { describeJsonIssue } from "@/lib/json-issue";
import { analyzeCsv, csvAsJson, delimiters, issuePosition, jsonAsCsv } from "@/lib/tabular-data";
import type { CsvOptions, DataIssue } from "@/lib/tabular-data";
import type { Tool } from "@/lib/tools";
import { useWorkspace } from "../shell";
import { ArrowRight, CircleCheck, Download, FileUp } from "lucide-react";
import { Alert, button, cx, dangerLinkButton, Field, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton, editorClass } from "./common";
import { downloadText, WorkspacePanels } from "./workspace-panels";

type DataSlug = Extract<Tool, { kind: "data" }>["slug"];
type Draft = CsvOptions & { input: string; infer: boolean; nest: boolean };
type Csv = ReturnType<typeof analyzeCsv>;
type Result = {
  csv?: Csv;
  output: string | null;
  issues: DataIssue[];
  issueCount: number;
  rows: number;
};

const samples = {
  csv: 'name,city,score\n"Lovelace, Ada",London,98\nGrace Hopper,"New York, NY",97',
  json: '[\n  {"name": "Ada Lovelace", "city": "London", "score": 98},\n  {"name": "Grace Hopper", "city": "New York, NY", "score": 97}\n]',
};

function evaluate(draft: Draft, slug: DataSlug): Result {
  if (slug === "json-to-csv") {
    const result = jsonAsCsv(draft.input, draft.delimiter === "auto" ? "," : draft.delimiter);
    const issue = result.issue;
    const issues = issue ? ["message" in issue ? issue : describeJsonIssue(draft.input) ??
      { ...issue, message: "Check the JSON syntax at this position." }] : [];
    return { output: result.output, issues, issueCount: issues.length, rows: result.rows };
  }
  const csv = analyzeCsv(draft.input, draft, draft.nest);
  const output = !csv.issueCount && slug === "csv-to-json" ? csvAsJson(csv, draft.infer, draft.nest) : null;
  return { csv, output, issues: csv.issues, issueCount: csv.issueCount, rows: csv.rows.length };
}

export function DataTool({ slug }: { slug: DataSlug }) {
  const validator = slug === "csv-validator";
  const jsonInput = slug === "json-to-csv";
  const inputFormat = jsonInput ? "JSON" : "CSV";
  const outputFormat = jsonInput ? "CSV" : "JSON";
  const { pending, dismissFile, openToolFile } = useWorkspace();
  const routed = pending?.slug === slug ? pending : null;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft>({ input: "", delimiter: jsonInput ? "," : "auto", header: true, infer: false, nest: false });
  const [picked, setPicked] = useState<File | null>(null);
  const [filename, setFilename] = useState("");
  const [fileError, setFileError] = useState("");
  const [evaluated, setEvaluated] = useState<{ draft: Draft; result: Result } | null>(null);
  const file = picked ?? routed?.file;
  const result = evaluated?.draft === draft && !file ? evaluated.result : null;
  const issue = result?.issues[0];
  const position = issue && issuePosition(draft.input, issue.offset);
  const output = result?.output ?? null;
  const hasInput = Boolean(draft.input.trim());
  const working = hasInput && !file && !result;
  const convertedName = (filename.replace(/\.[^.]+$/, "") || "converted") + "." + outputFormat.toLowerCase();
  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFileError("");
  };

  useEffect(() => {
    if (!file) return;
    let current = true;
    void file.text().then((text) => {
      if (!current) return;
      setDraft((previous) => ({ ...previous, ...routed?.csvOptions, input: text }));
      setFilename(file.name);
      setFileError("");
      }).catch(() => {
      if (current) setFileError("The file could not be read. Open another file or paste the text.");
    }).finally(() => {
      if (current) {
        if (picked) setPicked(null);
        dismissFile();
      }
    });
    return () => { current = false; };
  }, [file, picked, routed, dismissFile]);

  useEffect(() => {
    if (file || !draft.input.trim()) return;
    const timer = setTimeout(() => {
      try {
        setEvaluated({ draft, result: evaluate(draft, slug) });
      } catch {
        setEvaluated({ draft, result: {
          output: null, rows: 0, issueCount: 1,
          issues: [{ offset: 0, length: 0, message: "This input could not be processed. Try a smaller file or simplify deeply nested values." }],
        } });
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [draft, file, slug]);

  const choose = (newFile?: File) => {
    if (!newFile) return;
    dismissFile();
    setPicked(newFile);
    update({ input: "" });
    setFilename("");
  };
  const jumpToIssue = (item: DataIssue) => {
    const editor = inputRef.current;
    if (!editor) return;
    editor.focus();
    // Native text areas normalize CRLF and CR to LF when placing the caret.
    const before = draft.input.slice(0, item.offset).replace(/\r\n?/g, "\n");
    const selected = draft.input.slice(item.offset, item.offset + item.length).replace(/\r\n?/g, "\n");
    editor.setSelectionRange(before.length, before.length + selected.length);
  };
  const transfer = () => {
    if (!result || result.issueCount) return;
    const next = validator || jsonInput ? "csv-to-json" : "json-to-csv";
    const text = validator ? draft.input : output;
    if (!text?.trim()) return;
    const extension = next === "csv-to-json" ? "csv" : "json";
    const nextFile = new File([text], validator ? filename || "validated.csv" : convertedName, { type: extension === "csv" ? "text/csv" : "application/json" });
    openToolFile(next, nextFile, { delimiter: result.csv?.delimiter ?? draft.delimiter, header: validator ? draft.header : true });
  };
  const report = result && validator ? [
    result.issueCount ? result.issueCount + (result.issueCount === 1 ? " problem" : " problems") : "No CSV problems found.",
    ...result.issues.map((item) => {
      const { line, column } = issuePosition(draft.input, item.offset);
      return "Line " + line + ", column " + column + ". " + item.message;
    }),
    ...(result.issueCount > result.issues.length ? ["Showing the first " + result.issues.length + " problems."] : []),
  ].join("\n") + "\n" : null;
  const artifact = validator ? report : output;
  const download = () => {
    if (artifact === null) return;
    const type = validator ? "text/plain;charset=utf-8" : jsonInput ? "text/csv;charset=utf-8" : "application/json";
    downloadText(artifact, type, validator ? "csv-validation.txt" : convertedName);
  };

  return <WorkspacePanels ready={Boolean(result)} busy={working} resultLabel={validator ? "Report" : "Result"}>
    <Panel onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); choose(event.dataTransfer.files[0]); } }}>
      <PanelHeader as="div" title={<label htmlFor="data-input">{inputFormat} input</label>}>
        <input ref={picker} type="file" hidden accept={jsonInput ? ".json,application/json" : ".csv,.tsv,.txt,text/csv,text/plain"}
          onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
        <button type="button" className={linkButton} onClick={() => picker.current?.click()}><FileUp aria-hidden="true" />Open file</button>
        <button type="button" className={linkButton} disabled={Boolean(file)} onClick={() => { setFilename(""); update({ input: jsonInput ? samples.json : samples.csv }); }}>Sample</button>
        <button type="button" className={linkButton} disabled={!draft.input || Boolean(file)} onClick={() => { setFilename(""); update({ input: "" }); inputRef.current?.focus(); }}>Clear</button>
      </PanelHeader>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-line px-4 py-3">
        <Field label="Delimiter" className="w-52"><select value={draft.delimiter} onChange={(event) => update({ delimiter: event.target.value as CsvOptions["delimiter"] })}>
          {!jsonInput && <option value="auto">{result?.csv ? "Detect (" + delimiters[result.csv.delimiter] + ")" : "Detect automatically"}</option>}
          {Object.entries(delimiters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></Field>
        {!jsonInput && <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={draft.header} onChange={(event) => update({ header: event.target.checked })} />First row is a header</label>}
        {slug === "csv-to-json" && <details className="basis-full text-sm">
          <summary className="inline-flex min-h-11 items-center font-semibold text-brand dark:text-accent">Conversion options</summary>
          <div className="grid gap-1 pb-1">
            <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.infer} onChange={(event) => update({ infer: event.target.checked })} />Detect numbers, booleans, and nulls</label>
            <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.nest} onChange={(event) => update({ nest: event.target.checked })} />Nest dotted headers (a.b)</label>
          </div>
        </details>}
        {jsonInput && <p className={subtle + " basis-full"}>Nested objects become dotted column names. Array values are joined with semicolons.</p>}
      </div>
      {(file || filename || fileError) && <div className="border-b border-line px-4 py-2 text-sm">
        {file && <p className="text-muted" role="status">Opening {file.name}…</p>}
        {filename && !file && <p className="font-semibold [overflow-wrap:anywhere]">{filename}</p>}
        {fileError && <p className="text-danger" role="alert">{fileError}</p>}
      </div>}
      {result && issue && position && <div className="border-b border-line p-3"><Alert>
        <p id="data-error"><strong>Line {position.line}, column {position.column}. </strong>{issue.message}</p>
        {result.issues.length === 1 ? <button type="button" className={button("secondary", "mt-2")} onClick={() => jumpToIssue(issue)}>Go to error</button>
          : <details className="mt-1">
            <summary className="inline-flex min-h-11 items-center font-semibold">Show {result.issues.length} problems{result.issueCount > result.issues.length ? " of " + result.issueCount : ""}</summary>
            <ul className="grid gap-1">{result.issues.map((item) => {
              const { line, column } = issuePosition(draft.input, item.offset);
              return <li key={item.offset + item.message} className="grid text-ink"><button type="button" className={cx(dangerLinkButton, "justify-self-start")} onClick={() => jumpToIssue(item)}>Line {line}, column {column}</button><span>{item.message}</span></li>;
            })}</ul>
          </details>}
      </Alert></div>}
      <textarea ref={inputRef} id="data-input" className={editorClass} value={draft.input}
        disabled={Boolean(file)} spellCheck={false} aria-invalid={Boolean(issue)} aria-describedby={issue ? "data-error" : undefined}
        placeholder={"Paste " + inputFormat + ", drop a file, or open one"}
        onChange={(event) => update({ input: event.target.value })} />
      {working && <p className="border-t border-line px-4 py-2 text-sm text-muted" role="status">{validator ? "Checking CSV…" : "Converting…"}</p>}
    </Panel>
    <Panel>
      <PanelHeader title={validator ? "Validation report" : outputFormat + " preview"}>
        <CopyButton text={artifact} />
        <button type="button" className={button("primary")} disabled={artifact === null} onClick={download}><Download aria-hidden="true" />{validator ? "Download report" : "Download " + outputFormat}</button>
      </PanelHeader>
      {result && !result.issueCount && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-sm">
        <span role="status" className="inline-flex items-center gap-1.5">{validator && <CircleCheck className="size-4 text-success" aria-hidden="true" />}{validator ? "No problems found · " : ""}{result.rows.toLocaleString()} {result.rows === 1 ? "row" : "rows"}{result.csv ? " · " + result.csv.headers.length + " columns" : ""}</span>
        <button type="button" className={linkButton} disabled={!validator && !output?.trim()} onClick={transfer}>
          {validator ? "Convert to JSON" : jsonInput ? "Open in CSV to JSON" : "Open in JSON to CSV"}<ArrowRight aria-hidden="true" />
        </button>
      </div>}
      {validator && result?.csv && !result.issueCount ? <CsvPreview csv={result.csv} />
        : <textarea className={editorClass} readOnly aria-label={validator ? "CSV validation report" : outputFormat + " preview"} value={artifact ?? ""}
          placeholder={result?.issueCount ? "Fix the highlighted problem to see the result." : validator ? "Paste or open a CSV to check it." : "The converted result appears here as you type."} />}
    </Panel>
  </WorkspacePanels>;
}

function CsvPreview({ csv }: { csv: Csv }) {
  const headers = csv.headers.slice(0, 20);
  const rows = csv.rows.slice(0, 8);
  return <div className="grid grid-cols-[minmax(0,1fr)] min-w-0 gap-2 p-4">
    <p className={subtle}>{csv.rows.length > rows.length || csv.headers.length > headers.length
      ? "Preview of the first " + rows.length + " rows and " + headers.length + " columns." : "Table preview"}</p>
    <div className="max-w-full min-w-0 overflow-auto rounded-xl border border-line" tabIndex={0} role="region" aria-label="CSV table preview">
      <table className="w-full border-collapse text-sm"><thead><tr>{headers.map((header) => <th key={header} scope="col" className="sticky top-0 bg-surface-2 px-3 py-2 text-start font-semibold whitespace-nowrap">{header}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.start} className="border-t border-line">
          {row.fields.slice(0, headers.length).map((field) => <td key={field.start} className="px-3 py-2 align-top whitespace-nowrap">{field.value}</td>)}
        </tr>)}</tbody></table>
    </div>
  </div>;
}
