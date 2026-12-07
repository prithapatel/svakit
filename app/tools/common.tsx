"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { button } from "../ui";

/** Class for the large text editors. Each option replaces its default, so nothing has to be forced with `!`. */
export function editorClasses({ height = "h-[clamp(16rem,52svh,40rem)]", font = "font-mono text-[0.88rem]", frame = "rounded-none border-0 bg-transparent" }: { height?: string; font?: string; frame?: string } = {}) {
  return `block w-full resize-y p-4 leading-relaxed focus-visible:outline-offset-[-3px] ${height} ${font} ${frame}`;
}
export const editorClass = editorClasses();

/**
 * Replaces part of a text field through the browser, so Undo (Ctrl+Z) still works and React's onChange sees the edit,
 * then selects `select` (by default, places the caret after the new text). No re-render timing is involved.
 */
export function editField(field: HTMLTextAreaElement | HTMLInputElement, start: number, end: number, text: string, select?: [number, number]) {
  field.focus();
  field.setSelectionRange(start, end);
  if (!document.execCommand("insertText", false, text)) {
    field.setRangeText(text, start, end, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const caret = start + text.length;
  field.setSelectionRange(...(select ?? [caret, caret]));
}

/** A "Copied" state that turns itself off after a moment (and never updates a closed component). */
export function useCopiedFlag(ms = 1600) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), ms); return () => clearTimeout(timer); }, [copied, ms]);
  return [copied, () => setCopied(true)] as const;
}

function useCopy() {
  const [copied, markCopied] = useCopiedFlag();
  const [failed, setFailed] = useState(false);
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); markCopied(); setFailed(false); } catch { setFailed(true); }
  };
  return { copied, failed, copy };
}

/** With an empty `label`, pass `ariaLabel` so the icon-only button still has a name. */
export function CopyButton({ text, label = "Copy", ariaLabel }: { text: string | null; label?: string; ariaLabel?: string }) {
  const { copied, failed, copy } = useCopy();
  // The wrapper is positioned so the visually hidden status (absolutely positioned) stays inside
  // scrolling tables instead of widening the page.
  return <span className="relative inline-flex shrink-0">
    <button type="button" aria-label={ariaLabel} className={button("ghost")} disabled={text === null} onClick={() => { if (text !== null) void copy(text); }}>
      {copied ? <Check className="text-success" aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? "Copied" : label}
    </button>
    <span role="status" className="sr-only">{copied ? "Copied to clipboard." : failed ? "Copy is unavailable. Select the text to copy it manually." : ""}</span>
  </span>;
}

