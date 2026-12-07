"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronRight, Download, File as FileIcon, FileArchive, FileUp, Folder, FolderDown, Lock, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { ArchiveError, buildTree, createZip, extract, methodName, openArchive, safePath, type Entry, type Opened, type Tree } from "@/lib/files/archive";
import { detectType, formatBytes } from "@/lib/files/detect";
import { Alert, Field, Panel, PanelHeader, Segmented, button, cx, scrollRegion, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { FolderDrop, useFolderIntake, type PickedFile } from "./folder-intake";
import { downloadBlob } from "./workspace-panels";

const isArchive = (f: File) => /\.(zip|tar|gz|tgz|jar|apk|docx|xlsx|pptx|epub|odt|cbz)$/i.test(f.name) || /zip|tar|gzip/.test(f.type);
type DirHandle = { getDirectoryHandle: (name: string, o: { create: boolean }) => Promise<DirHandle>; getFileHandle: (name: string, o: { create: boolean }) => Promise<{ createWritable: () => Promise<{ write: (d: BlobPart) => Promise<void>; close: () => Promise<void> }> }> };
const canPickFolder = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

/** Writes files into a folder the user picks (Chromium browsers), creating subfolders. */
async function saveToFolder(files: { path: string; data: Uint8Array }[], onProgress: (n: number) => void) {
  const root = await (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker({ mode: "readwrite" });
  let done = 0;
  for (const f of files) {
    const parts = safePath(f.path).split("/");
    let dir = root;
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
    const writable = await (await dir.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
    await writable.write(f.data as BlobPart); await writable.close();
    onProgress(++done);
  }
}

export function ArchiveTool({ tool }: { tool: Tool }) {
  if (tool.slug === "zip-create") return <Create tool={tool} />;
  return <Reader tool={tool} extractMode={tool.slug === "zip-tool"} />;
}

function Reader({ tool, extractMode }: { tool: Tool; extractMode: boolean }) {
  const [opened, setOpened] = useState<(Opened & { name: string; size: number }) | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Entry | null>(null);
  const [status, setStatus] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: ".zip,.tar,.gz,.tgz,.jar,.apk,.docx,.xlsx,.pptx,.epub,.odt,.cbz,application/zip,application/gzip", allows: isArchive, onFiles: ([file]) => {
    setError(""); setPreview(null);
    void file.arrayBuffer().then((buffer) => {
      try { const o = openArchive(new Uint8Array(buffer), file.name); setOpened({ ...o, name: file.name, size: file.size }); setSelected(new Set(o.archive.entries.filter((e) => !e.dir && !e.encrypted).map((e) => e.path))); }
      catch (cause) { setError(cause instanceof ArchiveError ? cause.message : "This archive couldn’t be opened."); }
    });
  } });
  const tree = useMemo(() => opened ? buildTree(opened.archive.entries) : null, [opened]);
  if (!opened || !tree) return <>
    <FileDrop tool={tool} intake={intake} title={extractMode ? "Open an archive to extract" : "Open an archive to look inside"} formats="ZIP, TAR, GZ, and TGZ, plus ZIP-based files like DOCX, XLSX, EPUB, JAR, and APK. Contents are listed instantly; only the files you choose are decompressed." action="Choose archive" />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  const files = opened.archive.entries.filter((e) => !e.dir);
  const chosen = files.filter((e) => selected.has(e.path));
  const total = files.reduce((s, e) => s + e.size, 0), packed = files.reduce((s, e) => s + e.compressed, 0);
  const grab = (list: Entry[]) => list.map((e) => ({ path: e.path, data: extract(opened, e) }));
  const download = (e: Entry) => { try { downloadBlob(new Blob([extract(opened, e) as BlobPart]), e.name); } catch (cause) { setError(cause instanceof ArchiveError ? cause.message : "This file couldn’t be extracted."); } };
  const toFolder = async () => {
    setError("");
    try { await saveToFolder(grab(chosen), (n) => setStatus(`Saved ${n} of ${chosen.length}…`)); setStatus(`Saved ${chosen.length} files to the folder.`); }
    catch (cause) { setStatus(""); if ((cause as Error)?.name !== "AbortError") setError(cause instanceof ArchiveError ? cause.message : "The files couldn’t be saved to that folder."); }
  };
  const asZip = () => { try { downloadBlob(new Blob([createZip(grab(chosen), 6) as BlobPart], { type: "application/zip" }), opened.name.replace(/\.[^.]+$/, "") + "-selected.zip"); } catch (cause) { setError(cause instanceof ArchiveError ? cause.message : "These files couldn’t be extracted."); } };
  const toggle = (paths: string[], on: boolean) => setSelected((cur) => { const next = new Set(cur); for (const p of paths) { if (on) next.add(p); else next.delete(p); } return next; });
  return <div className="grid gap-3" {...intake.dropTarget}>
    {intake.input}
    <div className="flex flex-wrap items-center gap-2">
      <p className="mr-auto min-w-0 font-semibold [overflow-wrap:anywhere]"><FileArchive className="mr-1.5 inline size-4" aria-hidden="true" />{opened.name} <span className="font-normal text-muted">· {opened.archive.kind.toUpperCase()} · {files.length.toLocaleString()} files · {formatBytes(total)} unpacked{packed && opened.archive.kind === "zip" ? ` · ${Math.round((1 - packed / Math.max(1, total)) * 100)}% smaller packed` : ""}</span></p>
      <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Open another</button>
      <button type="button" className={button("ghost")} onClick={() => setOpened(null)}><X aria-hidden="true" />Close</button>
    </div>
    {opened.archive.warnings.map((w) => <Alert key={w}><span className="inline-flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{w}</span></Alert>)}
    {error && <Alert>{error}</Alert>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <Panel>
        <PanelHeader title="Contents">
          {extractMode && <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={chosen.length === files.filter((e) => !e.encrypted).length && chosen.length > 0} onChange={(event) => toggle(files.filter((e) => !e.encrypted).map((e) => e.path), event.target.checked)} />All</label>}
        </PanelHeader>
        <ul className="max-h-[70svh] overflow-auto p-2">{tree.children.map((n) => <Node key={n.path} node={n} depth={0} extractMode={extractMode} selected={selected} toggle={toggle} onOpen={setPreview} onDownload={download} active={preview?.path} />)}</ul>
      </Panel>
      <div className="grid gap-3 lg:sticky lg:top-4">
        {extractMode && <Panel>
          <PanelHeader title={`Extract · ${chosen.length} selected`} />
          <div className="grid gap-2 p-4">
            {canPickFolder() && <button type="button" className={button("primary")} disabled={!chosen.length} onClick={() => { void toFolder(); }}><FolderDown aria-hidden="true" />Save to a folder</button>}
            <button type="button" className={button(canPickFolder() ? "secondary" : "primary")} disabled={!chosen.length} onClick={asZip}><Download aria-hidden="true" />Download as a new ZIP</button>
            {chosen.length === 1 && <button type="button" className={button("secondary")} onClick={() => download(chosen[0])}><Download aria-hidden="true" />Download {chosen[0].name}</button>}
            <p className={subtle} role="status">{status || (canPickFolder() ? "Saving to a folder keeps the folder structure and writes the files directly." : "Your browser can’t write to folders, so selected files are packed into a new ZIP. Tap a file to download it alone.")}</p>
          </div>
        </Panel>}
        <Preview opened={opened} entry={preview} onDownload={download} />
      </div>
    </div>
  </div>;
}

function Node({ node, depth, extractMode, selected, toggle, onOpen, onDownload, active }: { node: Tree; depth: number; extractMode: boolean; selected: Set<string>; toggle: (paths: string[], on: boolean) => void; onOpen: (e: Entry) => void; onDownload: (e: Entry) => void; active?: string }) {
  const [open, setOpen] = useState(depth < 1);
  const pad = { paddingLeft: depth * 16 + 4 };
  if (node.dir) {
    const leafs: string[] = []; const walk = (t: Tree) => { if (t.entry && !t.entry.encrypted) leafs.push(t.entry.path); t.children.forEach(walk); }; walk(node);
    const all = leafs.length > 0 && leafs.every((p) => selected.has(p));
    return <li>
      <div className="flex min-h-9 items-center gap-1 rounded-md hover:bg-surface-2" style={pad}>
        {extractMode && <input type="checkbox" aria-label={`Select ${node.name}`} checked={all} onChange={(event) => toggle(leafs, event.target.checked)} className="ml-1" />}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 px-1 text-left text-sm">
          <ChevronRight className={cx("size-4 shrink-0 text-muted transition-transform", open && "rotate-90")} aria-hidden="true" /><Folder className="size-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-semibold">{node.name}</span><span className="shrink-0 text-xs text-muted tabular-nums">{node.files} · {formatBytes(node.size)}</span>
        </button>
      </div>
      {open && <ul>{node.children.map((c) => <Node key={c.path} node={c} depth={depth + 1} extractMode={extractMode} selected={selected} toggle={toggle} onOpen={onOpen} onDownload={onDownload} active={active} />)}</ul>}
    </li>;
  }
  const e = node.entry!;
  return <li className={cx("flex min-h-9 items-center gap-1 rounded-md", active === e.path ? "bg-surface-2" : "hover:bg-surface-2")} style={{ paddingLeft: depth * 16 + 4 + (extractMode ? 0 : 20) }}>
    {extractMode && <input type="checkbox" aria-label={`Select ${e.name}`} disabled={e.encrypted} checked={selected.has(e.path)} onChange={(event) => toggle([e.path], event.target.checked)} className="ml-1" />}
    <button type="button" onClick={() => onOpen(e)} className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 px-1 text-left text-sm">
      <span className="w-4" />{e.encrypted ? <Lock className="size-4 shrink-0 text-muted" aria-label="Password-protected" /> : <FileIcon className="size-4 shrink-0 text-muted" aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate">{e.name}</span><span className="shrink-0 text-xs text-muted tabular-nums">{formatBytes(e.size)}</span>
    </button>
    <button type="button" aria-label={`Download ${e.name}`} disabled={e.encrypted} onClick={() => onDownload(e)} className="grid size-9 shrink-0 place-items-center rounded-md text-muted hover:text-ink disabled:opacity-30"><Download className="size-4" /></button>
  </li>;
}

/** Shows a selected file: images and text inline, details for anything else. */
function Preview({ opened, entry, onDownload }: { opened: Opened; entry: Entry | null; onDownload: (e: Entry) => void }) {
  const view = useMemo(() => {
    if (!entry || entry.encrypted) return null;
    try {
      const data = entry.size < 25 * 1024 * 1024 ? extract(opened, entry) : null;
      const d = data ? detectType(data.subarray(0, 65536)) : null;
      if (data && d?.category === "image" && d.type !== "svg") return { image: new Blob([data as BlobPart], { type: d.mime }), kind: d.label };
      if (data && d && ["text", "code", "data"].includes(d.category)) return { text: new TextDecoder().decode(data.subarray(0, 200_000)), kind: d.label };
      return { kind: d?.label ?? "Large file" };
    } catch { return { kind: "Can’t be previewed" }; }
  }, [opened, entry]);
  const url = useMemo(() => view?.image ? URL.createObjectURL(view.image) : "", [view]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!entry) return <Panel><p className={subtle + " p-4"}>Select a file to preview it.</p></Panel>;
  const v = view ? { ...view, url } : null;
  return <Panel>
    <PanelHeader title={<span className="[overflow-wrap:anywhere]">{entry.name}</span>}><button type="button" className={button("ghost")} disabled={entry.encrypted} onClick={() => onDownload(entry)}><Download aria-hidden="true" />Download</button></PanelHeader>
    {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
    {v?.url && <div className="checkerboard grid place-items-center p-3"><img src={v.url} alt={entry.name} className="max-h-72 max-w-full" /></div>}
    {v?.text !== undefined && <pre {...scrollRegion("File preview")} className="max-h-72 overflow-auto border-b border-line p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{v.text}</pre>}
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 p-4 text-sm">
      {[["Path", entry.path], ["Type", entry.encrypted ? "Password-protected" : v?.kind ?? "…"], ["Size", formatBytes(entry.size)], ...(opened.archive.kind === "zip" ? [["Packed", `${formatBytes(entry.compressed)} (${methodName(entry.method)})`]] : []), ["Modified", entry.modified ? entry.modified.toLocaleString() : "—"], ...(entry.comment ? [["Comment", entry.comment]] : [])].map(([k, val]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="[overflow-wrap:anywhere]">{val}</dd></div>)}
    </dl>
  </Panel>;
}

function Create({ tool }: { tool: Tool }) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [name, setName] = useState("archive");
  const [level, setLevel] = useState<"0" | "1" | "6" | "9">("6");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFolderIntake({ slug: tool.slug, onFiles: (picked) => setFiles((cur) => [...cur, ...picked]) });
  const total = files.reduce((s, f) => s + f.file.size, 0);
  const make = async () => {
    setBusy(true); setError("");
    try {
      const zip = createZip(await Promise.all(files.map(async (f) => ({ path: f.path, data: new Uint8Array(await f.file.arrayBuffer()), modified: f.file.lastModified }))), Number(level) as 0 | 1 | 6 | 9);
      downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), (safePath(name.trim()) || "archive").replace(/\.zip$/i, "") + ".zip");
    } catch { setError("The ZIP couldn’t be made. The files may be too large for this browser’s memory (keep it under about 2 GB)."); }
    finally { setBusy(false); }
  };
  if (!files.length) return <FolderDrop tool={tool} intake={intake} title="Add files or folders" formats="Folder structure is kept inside the ZIP. Already-compressed files like photos and videos are stored as they are, which is faster with no size loss." />;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start" {...intake.dropTarget}>
    {intake.inputs}
    <Panel>
      <PanelHeader title={`${files.length.toLocaleString()} files · ${formatBytes(total)}`}>
        <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Add files</button>
        <button type="button" className={button("ghost")} onClick={intake.pickFolder}><Folder aria-hidden="true" />Add folder</button>
      </PanelHeader>
      <ul className="max-h-[60svh] divide-y divide-line overflow-auto text-sm">{files.map((f, i) => <li key={f.path + i} className="flex items-center gap-2 px-4 py-1.5"><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{f.path}</span><span className="shrink-0 text-muted tabular-nums">{formatBytes(f.file.size)}</span>
        <button type="button" aria-label={`Remove ${f.path}`} onClick={() => setFiles(files.filter((_, k) => k !== i))} className="grid size-9 shrink-0 place-items-center rounded-md text-muted hover:text-danger"><X className="size-4" /></button></li>)}</ul>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="ZIP" />
      <div className="grid gap-3 p-4">
        <Field label="Name"><span className="relative flex"><input type="text" value={name} onChange={(event) => setName(event.target.value)} className="pr-12" /><span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted">.zip</span></span></Field>
        <Segmented label="Compression" value={level} options={[["0", "Store"], ["1", "Fast"], ["6", "Balanced"], ["9", "Smallest"]]} onChange={setLevel} />
        <button type="button" className={button("primary")} disabled={busy} onClick={() => { void make(); }}><Download aria-hidden="true" />{busy ? "Packing…" : "Create ZIP"}</button>
        {error && <Alert>{error}</Alert>}
        <p className={subtle}>ZIP passwords are weak and easy to crack. To protect the archive, run it through Encrypt File afterwards.</p>
      </div>
    </Panel>
  </div>;
}
