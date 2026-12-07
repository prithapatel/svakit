"use client";

import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { CalcError, currencies } from "@/lib/calc/engine";
import type { CalcField, CalcOutput, Inputs } from "@/lib/calc/engine";
import { calcSpecs } from "@/lib/calc/specs";
import { Alert, Field, Panel, PanelHeader, Segmented, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";

type Values = Record<string, string | boolean>;
const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localDateTime = (date: Date) => `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

function initial(fields: CalcField[], now: Date): Values {
  return Object.fromEntries(fields.map((field) => {
    if (field.type === "date") return [field.id, field.default === "today" ? localDate(new Date(now.getTime() + (field.offsetDays ?? 0) * 86400000)) : field.default];
    if (field.type === "datetime") return [field.id, field.default === "now" ? localDateTime(new Date(now.getTime() + (field.offsetHours ?? 0) * 3600000)) : field.default];
    if (field.type === "toggle") return [field.id, field.default];
    return [field.id, String(field.default)];
  }));
}

const symbolFor = (currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;

/** Checks number fields; returns a message per invalid field. */
function validate(fields: CalcField[], values: Values, visible: (field: CalcField) => boolean) {
  const problems: Record<string, string> = {};
  for (const field of fields) {
    if ((field.type !== "number" && field.type !== "money") || !visible(field)) continue;
    const raw = String(values[field.id]).trim().replace(/,/g, "");
    if (!raw) { if (!field.optional) problems[field.id] = "Enter a value."; continue; }
    const value = Number(raw);
    if (!Number.isFinite(value)) problems[field.id] = "Enter a number.";
    else if (field.min !== undefined && value < field.min) problems[field.id] = `Use ${field.min} or more.`;
    else if (field.type === "number" && field.max !== undefined && value > field.max) problems[field.id] = `Use ${field.max} or less.`;
    else if (field.type === "number" && field.integer && !Number.isInteger(value)) problems[field.id] = "Use a whole number.";
  }
  return problems;
}

export function CalculatorTool({ tool }: { tool: Tool }) {
  const spec = calcSpecs[tool.slug];
  const [values, setValues] = useState<Values>(() => initial(spec.fields, new Date()));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!spec.dynamic) return;
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, [spec.dynamic]);

  const inputs: Inputs = useMemo(() => ({
    n: (id) => { const raw = String(values[id] ?? "").trim().replace(/,/g, ""); return raw === "" ? NaN : Number(raw); },
    s: (id) => String(values[id] ?? ""),
    b: (id) => values[id] === true,
    currency: String(values.currency ?? "USD"),
    today: now,
  }), [values, now]);
  const visible = (field: CalcField) => !field.showIf || field.showIf(inputs);
  const problems = validate(spec.fields, values, visible);
  const invalid = Object.keys(problems).length > 0;
  const output: CalcOutput | null = useMemo(() => {
    if (invalid) return null;
    try { return spec.compute(inputs); }
    catch (cause) { return { results: [], error: cause instanceof CalcError ? cause.message : "This couldn’t be calculated. Check the values." }; }
  }, [spec, inputs, invalid]);
  const set = (id: string, value: string | boolean) => setValues((current) => ({ ...current, [id]: value }));
  const primary = output?.results.find((result) => result.primary) ?? output?.results[0];
  const rest = output?.results.filter((result) => result !== primary) ?? [];
  const summary = output?.results.map((result) => `${result.label}: ${result.value}`).join("\n") ?? "";
  const barTotal = output?.bars?.reduce((sum, bar) => sum + bar.value, 0) ?? 0;
  // The chart palette (globals.css) is checked for contrast in both themes; brand and accent are both lime in dark mode.
  const barColors = ["bg-(--viz-1)", "bg-(--viz-2)", "bg-(--viz-3)", "bg-(--viz-4)"];

  const control = (field: CalcField) => {
    const id = `calc-${field.id}`, error = problems[field.id];
    const described = error ? id + "-error" : undefined;
    if (field.type === "segmented") return <Segmented label={field.label} value={String(values[field.id])} options={field.options} onChange={(value) => set(field.id, value)} />;
    if (field.type === "toggle") return <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={values[field.id] === true} onChange={(event) => set(field.id, event.target.checked)} />{field.label}</label>;
    const label = field.label;
    let input: React.ReactNode;
    if (field.type === "select" || field.type === "currency") {
      const options = field.type === "currency" ? currencies : field.options;
      input = <select id={id} value={String(values[field.id])} onChange={(event) => set(field.id, event.target.value)}>{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>;
    } else if (field.type === "text") {
      input = field.rows ? <textarea id={id} rows={field.rows} value={String(values[field.id])} placeholder={field.placeholder} spellCheck={false} onChange={(event) => set(field.id, event.target.value)} className="font-mono text-sm" />
        : <input id={id} type="text" value={String(values[field.id])} placeholder={field.placeholder} spellCheck={false} onChange={(event) => set(field.id, event.target.value)} />;
    } else if (field.type === "date" || field.type === "datetime") {
      input = <input id={id} type={field.type === "date" ? "date" : "datetime-local"} value={String(values[field.id])} onChange={(event) => set(field.id, event.target.value)} />;
    } else {
      const affix = field.type === "money" ? symbolFor(inputs.currency) : field.unit;
      input = <div className={cx("flex items-stretch overflow-clip rounded-lg border bg-surface focus-within:outline-3 focus-within:outline-offset-1 focus-within:outline-focus", error ? "border-danger" : "border-line-strong")}>
        {field.type === "money" && <span className="grid place-items-center border-r border-line bg-surface-2 px-3 text-sm text-muted">{affix}</span>}
        <input id={id} type="text" inputMode="decimal" value={String(values[field.id])} aria-invalid={Boolean(error)} aria-describedby={described}
          placeholder={"optional" in field && field.optional ? "Optional" : undefined}
          onChange={(event) => set(field.id, event.target.value)} className="min-w-0 flex-1 rounded-none border-0 bg-transparent outline-none tabular-nums" />
        {field.type === "number" && affix && <span className="grid place-items-center border-l border-line bg-surface-2 px-3 text-sm whitespace-nowrap text-muted">{affix}</span>}
      </div>;
    }
    return <Field label={label} hint={field.hint}>{input}{error && <span id={described} className="text-sm font-normal text-danger">{error}</span>}</Field>;
  };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Your numbers">
        <button type="button" className={linkButton} onClick={() => setValues(initial(spec.fields, new Date()))}><RotateCcw aria-hidden="true" />Reset</button>
      </PanelHeader>
      <form className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4" onSubmit={(event) => event.preventDefault()}>
        {spec.fields.filter(visible).map((field) => <div key={field.id}>{control(field)}</div>)}
      </form>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Result"><CopyButton text={output && !output.error && summary ? summary : null} label="Copy all" /></PanelHeader>
      <div aria-live="polite" className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        {output?.error && <Alert>{output.error}</Alert>}
        {!output && <p className={subtle}>Fix the highlighted values to see the result.</p>}
        {primary && <div className="rounded-xl bg-surface-2 p-4">
          <p className="text-sm text-muted">{primary.label}</p>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[clamp(1.5rem,4vw,2.25rem)] leading-tight font-bold tabular-nums [overflow-wrap:anywhere]">{primary.value}</p>
            <CopyButton text={primary.value} label="" ariaLabel={"Copy " + primary.label} />
          </div>
          {primary.hint && <p className="mt-1 text-sm text-muted">{primary.hint}</p>}
        </div>}
        {output?.bars && barTotal > 0 && <div className="viz">
          <div className="flex h-3 gap-0.5 overflow-clip rounded-full" role="img" aria-label={output.bars.map((bar) => `${bar.label} ${bar.display}`).join(", ")}>
            {output.bars.map((bar, index) => <div key={bar.label} className={barColors[index % barColors.length]} style={{ width: bar.value / barTotal * 100 + "%" }} />)}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {output.bars.map((bar, index) => <li key={bar.label} className="inline-flex items-center gap-1.5"><span className={cx("size-2.5 rounded-full", barColors[index % barColors.length])} />{bar.label} <strong className="tabular-nums">{bar.display}</strong> <span className="text-muted tabular-nums">({Math.round(bar.value / barTotal * 100)}%)</span></li>)}
          </ul>
        </div>}
        {rest.length > 0 && <div className="divide-y divide-line">
          {/* Label and value form one block, vertically centered against the copy button. */}
          {rest.map((result) => <div key={result.label} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-muted">{result.label}</p>
              <p className="font-semibold tabular-nums [overflow-wrap:anywhere]">{result.value}{result.hint && <span className="block text-sm font-normal text-muted">{result.hint}</span>}</p>
            </div>
            <span className="flex shrink-0"><CopyButton text={result.value} label="" ariaLabel={"Copy " + result.label} /></span>
          </div>)}
        </div>}
        {output?.note && <p className={subtle}>{output.note}</p>}
        {output?.table && output.table.rows.length > 0 && <details className="rounded-xl border border-line" open={output.table.rows.length <= 12}>
          <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold">{output.table.caption} ({output.table.rows.length} rows)</summary>
          <div {...scrollRegion("Results table")} className="max-h-96 overflow-auto border-t border-line">
            <table className="w-full text-sm tabular-nums">
              <thead className="sticky top-0 bg-surface"><tr>{output.table.columns.map((column, index) => <th key={column} className={cx("px-3 py-2 font-semibold text-muted", index ? "text-right" : "text-left")}>{column}</th>)}</tr></thead>
              <tbody>{output.table.rows.map((row, r) => <tr key={r} className="border-t border-line">{row.map((cell, index) => <td key={index} className={cx("px-3 py-1.5", index ? "text-right" : "text-left")}>{cell}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </details>}
      </div>
    </Panel>
  </div>;
}

/** Calculators that read the clock render only in the browser. */
export const needsClient = (slug: string) => calcSpecs[slug]?.dynamic || calcSpecs[slug]?.fields.some((field) => field.type === "date" || field.type === "datetime");
