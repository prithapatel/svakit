"use client";

import { useMemo, useState } from "react";
import { Dices, Download } from "lucide-react";
import { lorem } from "@/lib/text/lorem";
import type { LoremOptions, LoremUnit } from "@/lib/text/lorem";
import { Field, Panel, PanelHeader, Segmented, button, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { downloadText } from "./workspace-panels";

const units: [LoremUnit, string, number][] = [["paragraphs", "Paragraphs", 50], ["sentences", "Sentences", 200], ["words", "Words", 5000], ["list", "List items", 100]];

export function LoremTool() {
  const [options, setOptions] = useState<LoremOptions>({ unit: "paragraphs", count: 3, startWithLorem: true, format: "plain", seed: 1 });
  const set = <K extends keyof LoremOptions>(key: K, value: LoremOptions[K]) => setOptions((current) => ({ ...current, [key]: value }));
  const max = units.find(([unit]) => unit === options.unit)![2];
  const text = useMemo(() => lorem(options), [options]);
  const words = text.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Options" />
      <div className="grid gap-4 p-4">
        <Field label="Generate">
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
            <input type="number" min={1} max={max} value={options.count} aria-label="How many" onChange={(event) => set("count", Math.max(1, Math.min(max, event.target.valueAsNumber || 1)))} />
            <select value={options.unit} aria-label="Unit" onChange={(event) => { const unit = event.target.value as LoremUnit; setOptions((current) => ({ ...current, unit, count: Math.min(current.count, units.find(([u]) => u === unit)![2]) })); }}>
              {units.map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
            </select>
          </div>
        </Field>
        <Segmented label="Format" value={options.format} options={[["plain", "Plain"], ["html", "HTML"], ["markdown", "Markdown"]]} onChange={(value) => set("format", value)} />
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={options.startWithLorem} onChange={(event) => set("startWithLorem", event.target.checked)} />Start with “Lorem ipsum dolor sit amet”</label>
        <button type="button" className={button("secondary")} onClick={() => set("seed", options.seed + 1)}><Dices aria-hidden="true" />New text</button>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Placeholder text">
        <CopyButton text={text} />
        <button type="button" className={button("primary")} onClick={() => downloadText(text, "text/plain;charset=utf-8", options.format === "html" ? "lorem-ipsum.html" : options.format === "markdown" ? "lorem-ipsum.md" : "lorem-ipsum.txt")}><Download aria-hidden="true" />Download</button>
      </PanelHeader>
      <pre {...scrollRegion("Generated text")} aria-live="polite" className="max-h-[65svh] overflow-y-auto p-4 font-sans text-[0.95rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</pre>
      <p className={subtle + " border-t border-line px-4 py-2 tabular-nums"}>{words.toLocaleString()} words · {text.length.toLocaleString()} characters</p>
    </Panel>
  </div>;
}
