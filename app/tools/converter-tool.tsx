"use client";

import { useState } from "react";
import type { Tool } from "@/lib/tools";
import { belowAbsoluteZero, convert, converterPresets, formatConverted, unitCategories } from "@/lib/calc/units";
import { Alert, cx, Field, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton } from "./common";

export function ConverterTool({ tool }: { tool: Tool }) {
  const ids = converterPresets[tool.slug];
  const categories = unitCategories.filter((category) => ids.includes(category.id));
  const [categoryId, setCategoryId] = useState(categories[0].id);
  const category = categories.find((c) => c.id === categoryId)!;
  const [from, setFrom] = useState(category.defaultFrom);
  const [raw, setRaw] = useState("1");
  const value = Number(raw.trim().replace(/,/g, ""));
  const unit = category.units.find((u) => u.id === from) ?? category.units[0];
  const valid = raw.trim() !== "" && Number.isFinite(value);
  const error = !valid ? (raw.trim() ? "Enter a number." : "") : category.temperature && belowAbsoluteZero(value, unit.id) ? "That’s below absolute zero (−273.15 °C), the lowest possible temperature." : "";

  const chooseCategory = (id: string) => {
    const next = unitCategories.find((c) => c.id === id)!;
    setCategoryId(id); setFrom(next.defaultFrom); setRaw("1");
  };
  // Clicking a result makes it the input, keeping the same quantity.
  const switchTo = (id: string, text: string) => { setFrom(id); setRaw(text.replace(/,/g, "")); };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Convert" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        {categories.length > 1 && <Field label="Quantity"><select value={categoryId} onChange={(event) => chooseCategory(event.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <Field label="Value"><input type="text" inputMode="decimal" value={raw} aria-invalid={Boolean(error)} onChange={(event) => setRaw(event.target.value)} className="text-lg tabular-nums" /></Field>
        <Field label="From"><select value={unit.id} onChange={(event) => setFrom(event.target.value)}>{category.units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}</select></Field>
        {error && <Alert>{error}</Alert>}
        <p className={subtle}>Select any result to convert from that unit instead.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={`${valid ? formatConverted(value) : "—"} ${unit.symbol} equals`} />
      <ul className="divide-y divide-line" aria-live="polite">
        {category.units.map((target) => {
          const result = valid && !error ? formatConverted(convert(category, value, unit.id, target.id)) : "—";
          const active = target.id === unit.id;
          return <li key={target.id} className={cx("flex items-center gap-2 px-2 py-1", active && "bg-surface-2")}>
            <button type="button" disabled={result === "—"} onClick={() => switchTo(target.id, result)} className="grid min-h-11 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 rounded-lg px-2 text-left hover:enabled:bg-surface-2">
              <span className="min-w-0 text-sm text-muted">{target.name}{active && <span className="ml-1.5 text-xs font-semibold text-brand dark:text-accent">input</span>}</span>
              <span className="font-semibold tabular-nums [overflow-wrap:anywhere]">{result} <span className="font-normal text-muted">{target.symbol}</span></span>
            </button>
            <CopyButton text={result === "—" ? null : result.replace(/,/g, "")} label="" ariaLabel={`Copy ${target.name} value`} />
          </li>;
        })}
      </ul>
      {category.id === "data" && <p className={cx(subtle, "border-t border-line px-4 py-2.5")}>kB, MB, GB use 1000 (how drives and networks are sold). KiB, MiB, GiB use 1024 (how Windows reports sizes).</p>}
    </Panel>
  </div>;
}
