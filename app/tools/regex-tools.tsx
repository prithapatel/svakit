"use client";

import Link from "@/app/locale-link";
import { Suspense, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { useRegexWorker } from "./regex-worker";
import { patterns } from "@/lib/dev/regex-library";
import { toolPath } from "@/lib/tools";
import { Alert, Field, Panel, PanelHeader, cx, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";

const flagInfo: [string, string][] = [["g", "global"], ["i", "ignore case"], ["m", "multiline"], ["s", "dot matches newline"], ["u", "unicode"], ["y", "sticky"]];
const sampleText = "Contact us at hello@example.com or sales@shop.co.uk.\nOld address: info@legacy.example.org (no longer used).";

type Start = { pattern: string; flags: string; text: string } | null;

/**
 * Reads ?pattern=…&flags=…&text=… so the Regex Patterns page can open a pattern here. The tester is
 * keyed by the query, so it starts fresh when a link changes it, even without a full page load.
 */
export function RegexTesterTool() {
  return <Suspense fallback={<Panel><p className="p-6 text-sm text-muted">Loading…</p></Panel>}><TesterFromUrl /></Suspense>;
}
function TesterFromUrl() {
  const params = useSearchParams();
  const start: Start = params.get("pattern") === null ? null : { pattern: params.get("pattern") ?? "", flags: params.get("flags") ?? "g", text: params.get("text") ?? "" };
  return <Tester key={params.toString()} start={start} />;
}

function Tester({ start }: { start: Start }) {
  const [pattern, setPattern] = useState(start?.pattern ?? "([\\w.+-]+)@([\\w-]+(?:\\.[\\w-]+)+)");
  const [flags, setFlags] = useState(start?.flags ?? "g");
  const [text, setText] = useState(start?.text || sampleText);
  const [replacement, setReplacement] = useState("");
  const backdrop = useRef<HTMLDivElement>(null);
  // Matching runs in a worker with a time limit, so a pattern that backtracks badly can't freeze the page.
  const run = useRegexWorker(pattern, flags, text, replacement);
  const result = { error: run.slow ? "This pattern takes too long on this text, usually because of nested repeats like (a+)+. Simplify the repeats or make them more specific." : run.error, matches: run.matches };
  const shownMatches = flags.includes("g") ? result.matches : result.matches.slice(0, 1);
  // Highlights: the text with <mark> around each match, drawn behind a transparent textarea.
  const highlighted = useMemo(() => {
    const parts: React.ReactNode[] = [];
    let at = 0;
    shownMatches.forEach((match, index) => {
      if (match.index > at) parts.push(text.slice(at, match.index));
      parts.push(<mark key={index} className={cx("rounded-sm text-transparent", index % 2 ? "bg-sky-300/50 dark:bg-sky-500/40" : "bg-amber-300/60 dark:bg-amber-500/40")}>{match.text || " "}</mark>);
      at = match.index + match.text.length;
    });
    parts.push(text.slice(at) + "\n");
    return parts;
  }, [shownMatches, text]);
  const replaced = run.replaced;
  const toggle = (flag: string) => setFlags((current) => current.includes(flag) ? current.replace(flag, "") : current + flag);
  const editorText = "font-mono text-[0.9rem] leading-relaxed whitespace-pre-wrap break-words p-4";

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <div className="flex items-center gap-1 rounded-xl border border-line-strong bg-surface px-3 font-mono focus-within:ring-2 focus-within:ring-brand/40">
          <span className="text-muted" aria-hidden="true">/</span>
          <input aria-label="Regular expression" value={pattern} onChange={(event) => setPattern(event.target.value)} spellCheck={false} className="min-w-0 flex-1 border-0 bg-transparent px-1 font-mono shadow-none ring-0" aria-invalid={Boolean(result.error)} />
          <span className="text-muted" aria-hidden="true">/</span>
          {/* On phones the flag buttons below set the flags, leaving the width to the pattern. */}
          <input aria-label="Flags" value={flags} onChange={(event) => setFlags(event.target.value.replace(/[^dgimsuyv]/g, ""))} className="w-16 border-0 bg-transparent px-1 font-mono shadow-none ring-0 max-sm:w-10" />
          <CopyButton text={`/${pattern}/${flags}`} label="" ariaLabel="Copy regular expression" />
        </div>
        <div className="flex flex-wrap gap-1.5">{flagInfo.map(([flag, name]) => <button key={flag} type="button" aria-pressed={flags.includes(flag)} onClick={() => toggle(flag)}
          className={cx("min-h-9 rounded-lg border px-2.5 text-sm", flags.includes(flag) ? "border-brand bg-brand text-brand-ink" : "border-line hover:bg-surface-2")}><code>{flag}</code> {name}</button>)}</div>
        {result.error && <Alert>{result.error}</Alert>}
      </div>
    </Panel>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
      <Panel>
        <PanelHeader title={<label htmlFor="regex-text">Test text</label>}><span className="text-sm text-muted" role="status">{result.error ? "" : `${result.matches.length}${result.matches.length >= 2000 ? "+" : ""} match${result.matches.length === 1 ? "" : "es"}`}</span></PanelHeader>
        <div className="relative">
          <div ref={backdrop} aria-hidden="true" className={cx(editorText, "pointer-events-none absolute inset-0 overflow-hidden text-transparent")}>{highlighted}</div>
          <textarea id="regex-text" value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} onScroll={(event) => { if (backdrop.current) backdrop.current.scrollTop = event.currentTarget.scrollTop; }}
            className={cx(editorText, "relative block h-[clamp(14rem,40svh,28rem)] w-full resize-y rounded-none border-0 bg-transparent caret-ink")} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-t border-line p-4">
          <Field label="Replace with (optional)" hint="Use $1, $2 for groups, $<name> for named groups, $& for the whole match."><input type="text" value={replacement} onChange={(event) => setReplacement(event.target.value)} className="font-mono" spellCheck={false} /></Field>
          {replaced && <div className="grid grid-cols-[minmax(0,1fr)] gap-1"><div className="flex items-center justify-between text-sm font-semibold">Result<CopyButton text={replaced} /></div><pre {...scrollRegion("Replacement result")} className="max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-sm whitespace-pre-wrap">{replaced}</pre></div>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Matches" />
        {!shownMatches.length ? <p className="p-4 text-sm text-muted">{result.error ? "Fix the pattern to see matches." : "No matches."}</p>
          : <ol className="max-h-[60svh] divide-y divide-line overflow-y-auto text-sm">
            {shownMatches.slice(0, 300).map((match, index) => <li key={index} className="grid grid-cols-[minmax(0,1fr)] gap-1 px-4 py-2">
              <div className="flex items-baseline justify-between gap-2"><code className="font-mono [overflow-wrap:anywhere]">{match.text || <em className="text-muted">(empty)</em>}</code><span className="shrink-0 text-xs text-muted tabular-nums">#{index + 1} · at {match.index}</span></div>
              {match.groups.length > 0 && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-xs">{match.groups.map((group, at) => {
                const name = Object.entries(match.named).find(([, value]) => value === group)?.[0];
                return <div key={at} className="contents"><dt className="text-muted">{name ? `${at + 1} (${name})` : `Group ${at + 1}`}</dt><dd className="font-mono [overflow-wrap:anywhere]">{group ?? <em className="text-muted">no match</em>}</dd></div>;
              })}</dl>}
            </li>)}
          </ol>}
        {shownMatches.length > 300 && <p className={subtle + " border-t border-line px-4 py-2"}>Showing the first 300.</p>}
      </Panel>
    </div>
  </div>;
}

export function RegexLibraryTool() {
  const [query, setQuery] = useState("");
  const groups = [...new Set(patterns.map((pattern) => pattern.group))];
  const shown = patterns.filter((pattern) => !query || (pattern.name + pattern.group + pattern.note).toLowerCase().includes(query.toLowerCase()));
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <Field label="Search patterns" className="max-w-md"><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="email, date, IP…" /></Field>
    {groups.map((group) => {
      const items = shown.filter((pattern) => pattern.group === group);
      if (!items.length) return null;
      return <section key={group} className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <h2 className="text-sm font-bold text-muted">{group}</h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2">{items.map((pattern) => <Panel key={pattern.id}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 p-4">
            <div className="flex items-start justify-between gap-2"><h3 className="font-bold">{pattern.name}</h3>
              <Link className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand underline-offset-4 hover:underline dark:text-accent" href={`${toolPath("regex-tester")}?pattern=${encodeURIComponent(pattern.pattern)}&flags=${encodeURIComponent(pattern.flags.includes("g") ? pattern.flags : pattern.flags + "gm")}&text=${encodeURIComponent([...pattern.matches, ...pattern.rejects].join("\n"))}`}>Try it<ExternalLink className="size-3.5" aria-hidden="true" /></Link>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-surface-2 px-2"><code className="min-w-0 flex-1 py-2 font-mono text-xs break-all whitespace-pre-wrap">/{pattern.pattern}/{pattern.flags}</code><CopyButton text={pattern.pattern} label="" ariaLabel={"Copy " + pattern.name + " pattern"} /></div>
            <p className={subtle}>{pattern.note}</p>
            <p className="text-xs"><span className="text-success">Matches</span> {pattern.matches.map((sample) => <code key={sample} className="mr-1 rounded bg-surface-2 px-1">{sample}</code>)}</p>
            <p className="text-xs"><span className="text-danger">Rejects</span> {pattern.rejects.map((sample) => <code key={sample} className="mr-1 rounded bg-surface-2 px-1">{sample}</code>)}</p>
          </div>
        </Panel>)}</div>
      </section>;
    })}
    {!shown.length && <p className="text-sm text-muted">No patterns match “{query}”.</p>}
  </div>;
}
