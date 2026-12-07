"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { FolderOpen, ShieldCheck, Upload } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { button, cx, ToolIcon } from "../ui";
import { useFileIntake } from "./file-intake";

/** A file with its path inside the chosen folder ("photos/2024/a.jpg"), or just its name. */
export type PickedFile = { file: File; path: string };

type Entry = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string; file?: (ok: (f: File) => void, fail: (e: unknown) => void) => void; createReader?: () => { readEntries: (ok: (e: Entry[]) => void, fail: (e: unknown) => void) => void } };

/** Walks dropped folders (the entries API), keeping each file's path. Readers return entries in batches. */
async function walk(entry: Entry, out: PickedFile[]) {
  if (entry.isFile && entry.file) { const file = await new Promise<File>((ok, fail) => entry.file!(ok, fail)); out.push({ file, path: entry.fullPath.replace(/^\//, "") }); return; }
  if (!entry.isDirectory || !entry.createReader) return;
  const reader = entry.createReader();
  for (;;) {
    const batch = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail));
    if (!batch.length) break;
    for (const child of batch) await walk(child, out);
  }
}

export function useFolderIntake({ slug, onFiles, multiple = true }: { slug: Tool["slug"]; onFiles: (files: PickedFile[]) => void; multiple?: boolean }) {
  const folder = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const base = useFileIntake({ slug, accept: "*/*", allows: () => true, multiple, onFiles: (files) => onFiles(files.map((file) => ({ file, path: file.webkitRelativePath || file.name }))) });
  const dropTarget = {
    onDragOver: (event: DragEvent) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragging(true); },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault(); setDragging(false);
      const entries = [...event.dataTransfer.items].map((item) => (item as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() ?? null);
      if (!entries.some((e) => e?.isDirectory)) { onFiles([...event.dataTransfer.files].map((file) => ({ file, path: file.name }))); return; }
      setReading(true);
      const out: PickedFile[] = [];
      void Promise.all(entries.filter(Boolean).map((e) => walk(e!, out))).then(() => onFiles(out)).finally(() => setReading(false));
    },
  };
  // webkitdirectory isn't in React's types; set it on the element.
  const folderInput = <input ref={(el) => { folder.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" hidden multiple
    onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onFiles(files.map((file) => ({ file, path: file.webkitRelativePath || file.name }))); }} />;
  return { ...base, dropTarget, dragging, reading, pickFolder: () => folder.current?.click(), inputs: <>{base.input}{folderInput}</> };
}
export type FolderIntake = ReturnType<typeof useFolderIntake>;

export function FolderDrop({ tool, intake, title, formats, children, folders = true }: { tool: Tool; intake: FolderIntake; title: string; formats: string; children?: ReactNode; folders?: boolean }) {
  return <div {...intake.dropTarget} className={cx("grid place-items-center rounded-3xl border-2 border-dashed px-5 py-10 text-center transition-colors sm:py-16", intake.dragging ? "border-brand bg-surface-2" : "border-line-strong bg-surface")}>
    {intake.inputs}
    <div className="grid max-w-md justify-items-center gap-3">
      <ToolIcon tool={tool} size="lg" />
      <h2 className="text-xl font-bold tracking-tight text-balance sm:text-2xl">{intake.reading ? "Reading the folder…" : intake.dragging ? "Drop to open" : title}</h2>
      <p className="text-[0.95rem] text-muted text-pretty">{formats}</p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <button type="button" className={button("primary", undefined, "wide")} onClick={intake.pick}><Upload />Choose files</button>
        {folders && <button type="button" className={button("secondary", undefined, "wide")} onClick={intake.pickFolder}><FolderOpen />Choose folder</button>}
      </div>
      {children}
      <p className="mt-2 inline-flex items-center gap-1.5 text-[0.82rem] text-muted"><ShieldCheck className="size-4 text-success" aria-hidden="true" />Files stay on this device. Nothing is uploaded.</p>
    </div>
  </div>;
}
