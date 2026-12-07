"use client";

import { useEffect, useRef, useState } from "react";
import type { RegexMatch } from "@/lib/dev/web";

/**
 * Runs a user's regular expression off the main thread with a time limit. Patterns with nested
 * quantifiers like (a+)+$ can backtrack for minutes; in a worker they are stopped instead of freezing the tab.
 */
const source = `
self.onmessage = ({ data }) => {
  const { id, pattern, flags, text, limit, replacement } = data;
  try {
    const clean = [...new Set(flags.replace(/[^dgimsuyv]/g, ""))].join("");
    const regex = new RegExp(pattern, clean);
    const global = clean.includes("g") ? regex : new RegExp(pattern, clean + "g");
    const matches = [];
    for (const match of text.matchAll(global)) {
      matches.push({ index: match.index ?? 0, text: match[0], groups: match.slice(1), named: { ...(match.groups ?? {}) } });
      if (matches.length >= limit) break;
    }
    const replaced = replacement !== "" ? text.replace(regex, replacement) : "";
    self.postMessage({ id, matches, replaced, error: "" });
  } catch (error) {
    self.postMessage({ id, matches: [], replaced: "", error: String(error && error.message || "Invalid pattern.").replace(/^Invalid regular expression: /, "") });
  }
};`;

export type RegexRun = { matches: RegexMatch[]; replaced: string; error: string; slow: boolean; pending: boolean };

const timeLimit = 400;
const idle: RegexRun = { matches: [], replaced: "", error: "", slow: false, pending: false };

export function useRegexWorker(pattern: string, flags: string, text: string, replacement: string, limit = 2000): RegexRun {
  // Each result remembers the inputs it was computed for, so a result for older inputs is never shown as current.
  const [run, setRun] = useState<{ for: readonly unknown[]; result: RegexRun } | null>(null);
  const inputs = [pattern, flags, text, replacement, limit] as const;
  const worker = useRef<Worker | null>(null);
  const url = useRef<string | null>(null);

  useEffect(() => () => {
    worker.current?.terminate();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);

  useEffect(() => {
    if (!pattern) return;
    url.current ??= URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const current = worker.current ?? (worker.current = new Worker(url.current));
    const id = Math.random();
    const computedFor = [pattern, flags, text, replacement, limit] as const;
    let settled = false;
    // A short pause while typing, so each keystroke doesn't start a new run.
    const start = setTimeout(() => {
      current.onmessage = ({ data }) => {
        if (data.id !== id) return;
        settled = true;
        setRun({ for: computedFor, result: { matches: data.matches, replaced: data.replaced, error: data.error, slow: false, pending: false } });
      };
      current.postMessage({ id, pattern, flags, text, limit, replacement });
    }, 120);
    const stop = setTimeout(() => {
      if (settled) return;
      // Still matching: stop the worker; the next run gets a fresh one.
      current.terminate();
      if (worker.current === current) worker.current = null;
      setRun({ for: computedFor, result: { ...idle, slow: true } });
    }, 120 + timeLimit);
    return () => { clearTimeout(start); clearTimeout(stop); };
  }, [pattern, flags, text, replacement, limit]);

  // Derived, never stored: no pattern means nothing to match; a result for other inputs means a new run is pending.
  if (!pattern) return idle;
  if (run && run.for.every((value, i) => value === inputs[i])) return run.result;
  return { ...(run?.result ?? idle), slow: false, pending: true };
}
