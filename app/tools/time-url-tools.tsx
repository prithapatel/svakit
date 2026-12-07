"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { relative } from "@/lib/dev/crypto";
import { buildQuery, buildUtm } from "@/lib/dev/web";
import { dayOfYear, isoWeek, parseMoment, ymd, zoned } from "@/lib/dev/time";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton } from "./common";

// ---------- Timestamps ----------

export function TimestampTool({ unixFirst }: { unixFirst: boolean }) {
  const [clock, setClock] = useState(() => Date.now());
  const [input, setInput] = useState("");
  const [zone, setZone] = useState("local");
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const date = input ? parseMoment(input) : new Date(clock);
  const zones = useMemo(() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return ["UTC"]; } }, []);
  const timeZone = zone === "local" ? undefined : zone;
  const fmt = (options: Intl.DateTimeFormatOptions) => date!.toLocaleString("en-GB", { timeZone, ...options });
  const rows: [string, string][] = date ? [
    ["Unix seconds", String(Math.floor(date.getTime() / 1000))],
    ["Unix milliseconds", String(date.getTime())],
    ["ISO 8601 (UTC)", date.toISOString()],
    ["RFC 2822", date.toUTCString()],
    [zone === "local" ? "Local time" : zone, fmt({ dateStyle: "full", timeStyle: "long" })],
    ["Date", ymd(zoned(date, timeZone))],
    ["Relative", relative(Math.round((date.getTime() - clock) / 1000))],
    // Calendar facts follow the chosen time zone, like the Date row.
    ["Day of year", String(dayOfYear(zoned(date, timeZone)))],
    ["ISO week", isoWeek(zoned(date, timeZone))],
  ] : [];
  const localInput = date && !isNaN(date.getTime()) ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19) : "";

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
    <div className="grid gap-3">
      <Panel>
        <PanelHeader title="Now" />
        <div className="grid gap-1 p-4">
          <p className="font-mono text-3xl font-bold tabular-nums" aria-live="off">{Math.floor(clock / 1000)}</p>
          <p className="text-sm text-muted tabular-nums">{new Date(clock).toISOString()}</p>
          <div className="mt-2 flex flex-wrap gap-2"><CopyButton text={String(Math.floor(clock / 1000))} label="Copy seconds" /><CopyButton text={String(clock)} label="Copy ms" /></div>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Convert" />
        <div className="grid gap-4 p-4">
          <Field label={unixFirst ? "Unix timestamp or date" : "Timestamp or date"} hint="Seconds, milliseconds, microseconds, ISO 8601, or text like “2025-03-01 14:30”.">
            <input type="text" value={input} onChange={(event) => setInput(event.target.value)} placeholder={String(Math.floor(clock / 1000))} className="font-mono" spellCheck={false} />
          </Field>
          <Field label="Or pick a date and time"><input type="datetime-local" step={1} value={localInput} onChange={(event) => setInput(event.target.value ? String(new Date(event.target.value).getTime()) : "")} /></Field>
          <Field label="Show in time zone"><select value={zone} onChange={(event) => setZone(event.target.value)}><option value="local">This device ({Intl.DateTimeFormat().resolvedOptions().timeZone})</option>{zones.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
          {input && <button type="button" className={cx(linkButton, "w-fit")} onClick={() => setInput("")}>Back to now</button>}
          {input && !date && <Alert>This doesn’t look like a timestamp or date.</Alert>}
        </div>
      </Panel>
    </div>
    <Panel>
      <PanelHeader title={input ? "Result" : "Current time"} />
      <dl className="divide-y divide-line">{rows.map(([label, value]) => <div key={label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 px-4 py-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <dt className="text-sm text-muted">{label}</dt><dd className="flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 font-mono text-sm [overflow-wrap:anywhere]">{value}</span><CopyButton text={value} label="" ariaLabel={"Copy " + label} /></dd>
      </div>)}</dl>
    </Panel>
  </div>;
}
// ---------- Query string and UTM builders ----------

export function QueryBuilderTool() {
  const [base, setBase] = useState("https://example.com/search");
  const [pairs, setPairs] = useState<[string, string][]>([["q", "coffee beans"], ["sort", "price"], ["page", "2"]]);
  const url = buildQuery(pairs, base);
  const set = (index: number, part: 0 | 1, value: string) => setPairs(pairs.map((pair, at) => at === index ? (part ? [pair[0], value] : [value, pair[1]]) as [string, string] : pair));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader title="Parameters"><button type="button" className={linkButton} onClick={() => setPairs([...pairs, ["", ""]])}><Plus aria-hidden="true" />Add</button></PanelHeader>
      <div className="grid gap-3 p-4">
        <Field label="Base URL (optional)"><input type="url" value={base} onChange={(event) => setBase(event.target.value)} placeholder="https://example.com/page" /></Field>
        {pairs.map(([key, value], index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-end gap-2">
          <Field label={index ? <span className="sr-only">Name</span> : "Name"}><input type="text" value={key} onChange={(event) => set(index, 0, event.target.value)} className="font-mono" /></Field>
          <Field label={index ? <span className="sr-only">Value</span> : "Value"}><input type="text" value={value} onChange={(event) => set(index, 1, event.target.value)} /></Field>
          <button type="button" aria-label={"Remove " + (key || "parameter")} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" onClick={() => setPairs(pairs.filter((_, at) => at !== index))}><Trash2 className="size-4" /></button>
        </div>)}
        <p className={subtle}>Names and values are encoded for you (spaces become +, & becomes %26). Repeat a name for multiple values.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="URL"><CopyButton text={url || null} /></PanelHeader>
      <p className="p-4 font-mono text-sm [overflow-wrap:anywhere]">{url || <span className="text-muted">Add a parameter.</span>}</p>
    </Panel>
  </div>;
}

const utmFields = [["source", "Source", "Where the traffic comes from, like newsletter or google", true], ["medium", "Medium", "The channel, like email, cpc, or social", true], ["campaign", "Campaign", "The campaign name, like spring_sale", true], ["term", "Term", "Paid search keywords (optional)", false], ["content", "Content", "To tell links apart in A/B tests (optional)", false], ["id", "Campaign ID", "Optional", false]] as const;
type UtmKey = typeof utmFields[number][0];
export function UtmBuilderTool() {
  const [base, setBase] = useState("https://example.com/pricing");
  const [fields, setFields] = useState<Record<UtmKey, string>>({ source: "newsletter", medium: "email", campaign: "spring_sale", term: "", content: "", id: "" });
  const [lowercase, setLowercase] = useState(true);
  let url = "", error = "";
  try { url = base.trim() ? buildUtm(base, fields, lowercase) : ""; } catch (cause) { error = cause instanceof Error ? cause.message : "Invalid URL."; }
  const missing = utmFields.filter(([key, , , required]) => required && !fields[key].trim()).map(([, label]) => label);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader title="Campaign" />
      <div className="grid gap-3 p-4">
        <Field label="Website URL"><input type="url" value={base} onChange={(event) => setBase(event.target.value)} placeholder="https://example.com/page" /></Field>
        {utmFields.map(([key, label, hint]) => <Field key={key} label={<>{label} <code className="font-normal text-muted">utm_{key}</code></>} hint={hint}><input type="text" value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} /></Field>)}
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={lowercase} onChange={(event) => setLowercase(event.target.checked)} />Lowercase values and replace spaces with _ (keeps reports tidy)</label>
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Tracking link"><CopyButton text={url || null} /></PanelHeader>
      <div className="grid gap-3 p-4">
        <p className="font-mono text-sm [overflow-wrap:anywhere]">{url || <span className="text-muted">Enter the website URL.</span>}</p>
        {missing.length > 0 && <p className="text-sm text-danger">Recommended: fill in {missing.join(", ")}.</p>}
        {error && <Alert>{error}</Alert>}
        <a className={button("secondary", "w-fit")} href={url || undefined} target="_blank" rel="noreferrer noopener" aria-disabled={!url}>Open link to test</a>
      </div>
    </Panel>
  </div>;
}
