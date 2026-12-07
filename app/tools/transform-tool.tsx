"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownUp, Download, FileUp, LoaderCircle } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { transforms, TransformError } from "@/lib/transforms";
import type { Option, Values } from "@/lib/transforms";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton, editorClass } from "./common";
import { useFileIntake } from "./file-intake";
import { downloadText, WorkspacePanels } from "./workspace-panels";

type Problem = { message: string; line?: number; column?: number };

/** Character offset of a 1-based line and column, for selecting an error in the input. */
const offsetOf = (text: string, line: number, column: number) => {
  const lines = text.split("\n");
  return lines.slice(0, line - 1).reduce((sum, value) => sum + value.length + 1, 0) + Math.max(0, column - 1);
};
const isTextual = (file: File) => file.type.startsWith("text/") || file.type.includes("json") || file.type.includes("xml") || file.type.includes("yaml") || /\.(txt|md|json|csv|tsv|xml|ya?ml|sql|css|html?|js|ts|svg|log|ini|toml)$/i.test(file.name);

function OptionField({ option, value, onChange }: { option: Option; value: Values[string]; onChange: (value: Values[string]) => void }) {
  if (option.type === "toggle") return <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} />{option.label}</label>;
  if (option.type === "select") return <Field label={option.label}><select value={String(value)} onChange={(event) => onChange(event.target.value)}>{option.choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>;
  if (option.type === "number") return <Field label={option.label}><input type="number" min={option.min} max={option.max} value={Number(value)} onChange={(event) => onChange(Math.min(option.max, Math.max(option.min, event.target.valueAsNumber || 0)))} /></Field>;
  return <Field label={option.label}><input type="text" value={String(value)} placeholder={option.placeholder} onChange={(event) => onChange(event.target.value)} /></Field>;
}

export function TransformTool({ tool }: { tool: Tool }) {
  const spec = transforms[tool.slug];
  const [input, setInput] = useState("");
  const [values, setValues] = useState<Values>(() => Object.fromEntries((spec.options ?? []).map((option) => [option.id, option.default])));
  const [result, setResult] = useState<{ output: string; problem: Problem | null }>({ output: "", problem: null });
  // An empty input shows nothing, without waiting for (or storing) a result.
  const output = input ? result.output : "";
  const problem = input ? result.problem : null;
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const ticket = useRef(0);
  const intake = useFileIntake({ slug: tool.slug, accept: ".txt,.json,.csv,.xml,.yaml,.yml,.sql,.css,.html,.md,text/*", allows: isTextual, onFiles: ([file]) => { void file.text().then(setInput); } });

  useEffect(() => {
    const current = ++ticket.current;
    if (!input) return;
    const timer = setTimeout(() => {
      setBusy(true);
      void Promise.resolve().then(() => spec.run(input, values)).then((text) => {
        if (current === ticket.current) setResult({ output: text, problem: null });
      }).catch((cause: unknown) => {
        if (current !== ticket.current) return;
        setResult({ output: "", problem: cause instanceof TransformError ? { message: cause.message, line: cause.line, column: cause.column } : { message: cause instanceof Error ? cause.message : "This input could not be converted." } });
      }).finally(() => { if (current === ticket.current) setBusy(false); });
    }, input.length > 200_000 ? 400 : 120);
    return () => clearTimeout(timer);
  }, [input, values, spec]);

  const jump = () => {
    if (!problem?.line || !inputRef.current) return;
    const at = offsetOf(input, problem.line, problem.column ?? 1);
    inputRef.current.focus();
    inputRef.current.setSelectionRange(at, Math.min(input.length, at + 1));
  };
  const swap = () => {
    if (!spec.direction) return;
    const { option, forward, back } = spec.direction;
    setValues((current) => ({ ...current, [option]: current[option] === forward ? back : forward }));
    if (output) setInput(output);
  };
  const extension = spec.extension ?? (spec.report ? "txt" : "txt");
  const options = spec.options ?? [];
  const directionOption = spec.direction?.option;

  return <div {...intake.dropTarget} className="flex flex-col gap-3">
    {intake.input}
    {/* On phones the input comes first and the options follow it; on wide screens the options sit above both panels. */}
    {options.length > 0 && <Panel className="max-lg:order-last">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] items-end gap-x-4 gap-y-2 px-4 py-3 lg:flex lg:flex-wrap lg:[&>label]:min-w-44">
        {options.map((option) => <OptionField key={option.id} option={option} value={values[option.id]} onChange={(value) => setValues((current) => ({ ...current, [option.id]: value }))} />)}
        {spec.direction && <button type="button" className={button("secondary")} onClick={swap} title="Swap direction and use the result as input"><ArrowDownUp aria-hidden="true" />Swap</button>}
      </div>
    </Panel>}
    <WorkspacePanels resultLabel={spec.output ?? "Result"} ready={Boolean(output)} busy={busy}>
      <Panel>
        <PanelHeader as="div" title={<label htmlFor={tool.slug + "-input"}>{spec.input ?? "Input"}</label>}>
          <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open file</button>
          <button type="button" className={linkButton} onClick={() => { setInput(spec.sample); inputRef.current?.focus(); }}>Sample</button>
          <button type="button" className={linkButton} disabled={!input} onClick={() => { setInput(""); inputRef.current?.focus(); }}>Clear</button>
        </PanelHeader>
        <textarea ref={inputRef} id={tool.slug + "-input"} className={editorClass} spellCheck={false} value={input} onChange={(event) => setInput(event.target.value)}
          placeholder={"Paste or type here, or open a file.\nTry “Sample” to see an example."} aria-invalid={Boolean(problem)} aria-describedby={problem ? tool.slug + "-problem" : undefined} />
        {problem && <div className="border-t border-line p-3"><Alert>
          <p id={tool.slug + "-problem"}>{problem.line !== undefined && <strong>Line {problem.line}{problem.column !== undefined && `, column ${problem.column}`}. </strong>}{problem.message}</p>
          {problem.line !== undefined && <button type="button" className={button("secondary", "mt-2")} onClick={jump}>Go to error</button>}
        </Alert></div>}
        <p className={cx(subtle, "border-t border-line px-4 py-2 tabular-nums")}>{input.length.toLocaleString()} characters{input ? ", " + input.split("\n").length.toLocaleString() + " lines" : ""}</p>
      </Panel>
      <Panel>
        <PanelHeader title={<span className="inline-flex items-center gap-2">{spec.output ?? "Result"}{busy && <LoaderCircle className="size-4 animate-spin text-muted" aria-label="Working" />}</span>}>
          <CopyButton text={output || null} />
          {spec.direction && directionOption && <button type="button" className={linkButton} disabled={!output} onClick={swap}><ArrowDownUp aria-hidden="true" />Use as input</button>}
          {!spec.report && <button type="button" className={button("primary")} disabled={!output} onClick={() => downloadText(output, "text/plain;charset=utf-8", (tool.slug.replace(/-(converter|generator|formatter|minifier|encoder|decoder)$/, "") || "result") + "." + extension)}><Download aria-hidden="true" />Download</button>}
        </PanelHeader>
        {spec.report && output ? <pre tabIndex={0} role="status" className="min-h-48 overflow-x-auto p-4 font-mono text-[0.88rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{output}</pre>
          : <textarea aria-label={spec.output ?? "Result"} readOnly className={editorClass} value={output} placeholder="The result appears here as you type." />}
        {output && !spec.report && <p className={cx(subtle, "border-t border-line px-4 py-2 tabular-nums")}>{output.length.toLocaleString()} characters{input.length ? ` (${output.length >= input.length ? "+" : "−"}${Math.abs(Math.round((output.length / input.length - 1) * 100))}%)` : ""}</p>}
      </Panel>
    </WorkspacePanels>
  </div>;
}
