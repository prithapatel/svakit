"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { ClipboardPaste, ShieldCheck, Upload } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { recordFiles } from "../recent-files";
import { useWorkspace } from "../shell";
import { button, cx, ToolIcon } from "../ui";

type Intake = {
  /** Which tool's routed files (from the homepage drop zone) this intake accepts. */
  slug: Tool["slug"];
  /** HTML accept attribute for the picker. */
  accept: string;
  /** Filters dropped and pasted files. */
  allows: (file: File) => boolean;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
};

/**
 * One place for every way a file can arrive: picker, drag-and-drop, paste, and handoff from another page.
 * Tools only implement onFiles.
 */
export function useFileIntake({ slug, accept, allows, multiple = false, disabled = false, onFiles }: Intake) {
  const { pending, dismissFile } = useWorkspace();
  const picker = useRef<HTMLInputElement>(null);
  const handler = useRef(onFiles);
  const blocked = useRef(disabled);
  const accepts = useRef(allows);
  const [dragging, setDragging] = useState(false);
  useEffect(() => { handler.current = onFiles; blocked.current = disabled; accepts.current = allows; });
  const deliver = useCallback((files: File[]) => {
    if (blocked.current || !files.length) return;
    const delivered = multiple ? files : files.slice(0, 1);
    handler.current(delivered);
    // Recent files (Settings can turn this off). Only files this tool accepts, so a wrong drop isn't remembered.
    void recordFiles(slug, delivered.filter((file) => accepts.current(file)));
  }, [multiple, slug]);

  const routed = pending?.slug === slug ? pending : null;
  // A file handed over from another page is taken exactly once (React may run effects twice in development).
  const taken = useRef<typeof routed>(null);
  useEffect(() => {
    if (!routed || taken.current === routed) return;
    taken.current = routed;
    dismissFile();
    deliver([routed.file, ...(routed.additionalFiles ?? [])]);
  }, [deliver, dismissFile, routed]);

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter(allows);
      if (!files.length || blocked.current) return;
      event.preventDefault();
      deliver(files);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [allows, deliver]);

  const dropTarget = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = blocked.current ? "none" : "copy";
      setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      deliver(Array.from(event.dataTransfer.files));
    },
  };

  const input = <input ref={picker} type="file" hidden accept={accept} multiple={multiple}
    onChange={(event) => { deliver(Array.from(event.target.files ?? [])); event.target.value = ""; }} />;

  return { pick: () => picker.current?.click(), input, dropTarget, dragging, deliver };
}

export type FileIntake = ReturnType<typeof useFileIntake>;

/** The start screen for file tools: one obvious target, the accepted formats, and every way in. */
export function FileDrop({ tool, intake, title, formats, action, children }: {
  tool: Tool; intake: FileIntake; title: string; formats: string; action: string; children?: ReactNode;
}) {
  return <div {...intake.dropTarget}
    className={cx("grid place-items-center rounded-3xl border-2 border-dashed px-5 py-10 text-center transition-colors sm:py-16",
      intake.dragging ? "border-brand bg-surface-2" : "border-line-strong bg-surface")}>
    {intake.input}
    <div className="grid max-w-md justify-items-center gap-3">
      <ToolIcon tool={tool} size="lg" />
      <h2 className="text-xl font-bold tracking-tight text-balance sm:text-2xl">{intake.dragging ? "Drop to open" : title}</h2>
      <p className="text-[0.95rem] text-muted text-pretty">{formats}</p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <button type="button" className={button("primary", undefined, "wide")} onClick={intake.pick}><Upload />{action}</button>
        <span className="hidden items-center gap-1.5 text-sm text-muted sm:inline-flex"><ClipboardPaste className="size-4" aria-hidden="true" />or paste <kbd>Ctrl</kbd><kbd>V</kbd></span>
      </div>
      {children}
      <p className="mt-2 inline-flex items-center gap-1.5 text-[0.82rem] text-muted"><ShieldCheck className="size-4 text-success" aria-hidden="true" />Files stay on this device. Nothing is uploaded.</p>
    </div>
  </div>;
}
