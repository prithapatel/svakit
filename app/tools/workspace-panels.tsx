import { useId, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "../ui";

/**
 * Input and result side by side on wide screens. On phones, text tools ("tabs") get two views
 * with a switch, so the result is one tap away; editors ("stack") show settings and preview
 * one above the other, so every control stays next to its effect, its errors, and the download.
 */
export function WorkspacePanels({ children, inputLabel = "Input", resultLabel = "Result", ready, busy, wideResult, phone = "tabs" }: {
  children: [ReactNode, ReactNode];
  inputLabel?: string;
  resultLabel?: string;
  ready: boolean;
  busy?: boolean;
  wideResult?: boolean;
  phone?: "tabs" | "stack";
}) {
  const [view, setView] = useState<"input" | "result">("input");
  const id = useId();
  const tab = (active: boolean) => cx("flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg text-[0.95rem] font-semibold",
    active ? "bg-surface text-ink shadow-sm" : "text-muted");
  const tabs = phone === "tabs";
  return <div className="min-w-0">
    {tabs && <div role="group" aria-label="Workspace view" className="mb-3 flex gap-1 rounded-xl border border-line bg-surface-2 p-1 lg:hidden">
      <button type="button" className={tab(view === "input")} aria-pressed={view === "input"} aria-controls={id + "-input"} onClick={() => setView("input")}>{inputLabel}</button>
      <button type="button" className={tab(view === "result")} aria-pressed={view === "result"} aria-controls={id + "-result"} onClick={() => setView("result")}>
        {resultLabel}{ready && <span className="size-2 rounded-full bg-success"><span className="sr-only"> ready</span></span>}
      </button>
    </div>}
    <div className={cx("grid gap-3 lg:items-start", wideResult ? "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]" : "lg:grid-cols-2")}>
      <div id={id + "-input"} className={cx("min-w-0", tabs && view === "result" && "max-lg:hidden")}>{children[0]}</div>
      <div id={id + "-result"} aria-busy={busy} className={cx("min-w-0 lg:sticky lg:top-6", tabs && view === "input" && "max-lg:hidden")}>{children[1]}</div>
    </div>
  </div>;
}

export function downloadText(output: string, type: string, filename: string) {
  downloadBlob(new Blob([output], { type }), filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Browsers fire no event when a download starts, and revoking the address before it has been read cancels
  // the download (Safari and older Firefox), so it is released shortly after instead.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves several files as one uncompressed ZIP (images are already compressed). Duplicate names get a number. */
export async function downloadZip(files: { name: string; data: Blob | string | Uint8Array }[], filename: string) {
  const { zipSync, strToU8 } = await import("fflate");
  const entries: Record<string, Uint8Array> = {};
  for (const { name, data } of files) {
    let unique = name;
    for (let n = 2; entries[unique]; n++) unique = name.replace(/(\.\w+)?$/, (ext) => " (" + n + ")" + ext);
    entries[unique] = typeof data === "string" ? strToU8(data) : data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  }
  downloadBlob(new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" }), filename);
}
