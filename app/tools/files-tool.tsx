"use client";

import { useMemo, useState } from "react";
import Link from "@/app/locale-link";
import { AlertTriangle, ChevronRight, Download, FileUp, Folder as FolderIcon, LoaderCircle, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { toolPath, type Tool } from "@/lib/tools";
import { detectType, doubleExtension, entropy, extensionMismatch, extensionOf, formatBytes, printableStrings, type Detected } from "@/lib/files/detect";
import { compareBytes, folderTree, hexRows, summarize, treeText, type FileInfo, type Folder } from "@/lib/files/stats";
import { defaultRename, renameAll, validatePattern, type RenameOptions } from "@/lib/files/rename";
import { createZip } from "@/lib/files/archive";
import { digest, type HashName } from "@/lib/dev/crypto";
import { diffLines } from "@/lib/dev/data";
import { Alert, Field, Panel, PanelHeader, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { FolderDrop, useFolderIntake, type PickedFile } from "./folder-intake";
import { downloadBlob, downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "files" }>["slug"];
const head = async (file: Blob, n = 65536) => new Uint8Array(await file.slice(0, n).arrayBuffer());
const csvCell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s; };
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
const toInfo = (p: PickedFile): FileInfo => ({ path: p.path, size: p.file.size, modified: p.file.lastModified });
const dateText = (ms: number) => ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

export function FilesTool({ tool }: { tool: Tool & { slug: Slug } }) {
  switch (tool.slug) {
    case "file-inspector": return <Inspector tool={tool} />;
    case "file-type-detector": return <TypeDetector tool={tool} />;
    case "file-size-analyzer": return <SizeAnalyzer tool={tool} />;
    case "folder-inspector": return <FolderOverview tool={tool} />;
    case "duplicate-files": return <Duplicates tool={tool} />;
    case "file-compare": return <Compare tool={tool} />;
    case "batch-rename": return <Rename tool={tool} />;
  }
}

function useFiles(slug: Tool["slug"], multiple = true) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const intake = useFolderIntake({ slug, multiple, onFiles: (picked) => setFiles((current) => multiple ? [...current, ...picked.filter((p) => !current.some((c) => c.path === p.path && c.file.size === p.file.size))] : picked.slice(0, 1)) });
  return { files, setFiles, intake };
}
function Toolbar({ intake, count, total, onClear, children }: { intake: ReturnType<typeof useFolderIntake>; count: number; total: number; onClear: () => void; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2" {...intake.dropTarget}>
    {intake.inputs}
    <p className="mr-auto font-semibold">{count.toLocaleString()} {count === 1 ? "file" : "files"} <span className="font-normal text-muted">· {formatBytes(total)}</span></p>
    {children}
    <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Add files</button>
    <button type="button" className={button("ghost")} onClick={intake.pickFolder}><FolderIcon aria-hidden="true" />Add folder</button>
    <button type="button" className={button("ghost")} onClick={onClear}><X aria-hidden="true" />Clear</button>
  </div>;
}
/** Horizontal bars for one measure, with the value written beside each bar and a table fallback. */
function Bars({ rows, caption }: { rows: { name: string; size: number; count: number; share: number }[]; caption: string }) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.size));
  return <figure className="grid gap-2">
    <figcaption className="flex items-center justify-between gap-2 text-sm font-semibold">{caption}<button type="button" className={linkButton} onClick={() => setTable(!table)}>{table ? "Show chart" : "Show table"}</button></figcaption>
    {table ? <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1 font-semibold">Type</th><th className="py-1 text-right font-semibold">Files</th><th className="py-1 text-right font-semibold">Size</th><th className="py-1 text-right font-semibold">Share</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.name} className="border-t border-line"><td className="py-1">{r.name}</td><td className="py-1 text-right tabular-nums">{r.count.toLocaleString()}</td><td className="py-1 text-right tabular-nums">{formatBytes(r.size)}</td><td className="py-1 text-right tabular-nums">{(r.share * 100).toFixed(1)}%</td></tr>)}</tbody></table>
      : <ul className="grid gap-1.5">{rows.map((r) => <li key={r.name} className="grid grid-cols-[7rem_minmax(0,1fr)_5.5rem] items-center gap-2 text-sm" title={`${r.count} files`}>
        <span className="truncate">{r.name}</span>
        <span className="h-4"><span className="block h-full rounded-r-[4px] bg-[var(--viz-1)]" style={{ width: `${Math.max(0.5, (r.size / max) * 100)}%` }} /></span>
        <span className="text-right tabular-nums text-muted">{formatBytes(r.size)}</span>
      </li>)}</ul>}
  </figure>;
}

// ---------------- File inspector ----------------
type Inspection = { file: File; detected: Detected; entropy: number; strings: string[]; header: Uint8Array; hashes: Partial<Record<HashName, string>>; image?: { width: number; height: number } };

const related: Partial<Record<string, [Tool["slug"], string]>> = {
  pdf: ["pdf-inspector", "PDF Metadata"], jpeg: ["exif-viewer", "EXIF Viewer"], png: ["image-metadata", "Image Metadata"], heic: ["exif-viewer", "EXIF Viewer"], webp: ["image-metadata", "Image Metadata"],
  zip: ["zip-browser", "Archive Browser"], gzip: ["zip-browser", "Archive Browser"], tar: ["zip-browser", "Archive Browser"], docx: ["zip-browser", "Archive Browser (see inside)"],
  ttf: ["font-inspector", "Font Preview"], otf: ["font-inspector", "Font Preview"], woff: ["font-inspector", "Font Preview"], woff2: ["font-inspector", "Font Preview"], svg: ["svg-inspector", "SVG Inspector"], csv: ["csv-analyzer", "CSV Analyzer"], json: ["json-formatter", "JSON Formatter"],
};

function Inspector({ tool }: { tool: Tool }) {
  const [state, setState] = useState<Inspection | null>(null);
  const [busy, setBusy] = useState(false);
  const intake = useFolderIntake({ slug: tool.slug, multiple: false, onFiles: ([picked]) => { if (picked) void run(picked.file); } });
  const run = async (file: File) => {
    setBusy(true);
    const bytes = await head(file, 1024 * 1024), detected = detectType(bytes.subarray(0, 65536));
    let image: Inspection["image"];
    if (detected.category === "image" && detected.type !== "svg") { try { const bmp = await createImageBitmap(file); image = { width: bmp.width, height: bmp.height }; bmp.close(); } catch { /* not decodable here */ } }
    const next: Inspection = { file, detected, entropy: entropy(bytes), strings: printableStrings(bytes, 6, 80), header: bytes.subarray(0, 256), hashes: {}, image };
    setState(next); setBusy(false);
    // Hashes need the whole file; very large files are hashed only when asked.
    if (file.size <= 512 * 1024 * 1024) { const all = new Uint8Array(await file.arrayBuffer()); const hashes: Inspection["hashes"] = {}; for (const h of ["SHA-256", "SHA-1", "MD5"] as HashName[]) hashes[h] = await digest(h, all); setState((s) => s && s.file === file ? { ...s, hashes } : s); }
  };
  if (!state) return <FolderDrop tool={tool} intake={intake} folders={false} title={busy ? "Reading…" : "Open any file"} formats="See what it really is from its content, whether its name matches, its hashes, and what’s inside the first bytes." />;
  const { file, detected } = state;
  const mismatch = extensionMismatch(file.name, detected), double = doubleExtension(file.name);
  const facts: [string, string][] = [
    ["Size", `${formatBytes(file.size)} (${file.size.toLocaleString()} bytes)`], ["Modified", dateText(file.lastModified)],
    ["Detected type", `${detected.label} (${detected.mime})`], ["Browser says", file.type || "nothing (no type given)"],
    ["Extension", extensionOf(file.name) ? "." + extensionOf(file.name) : "none"], ...(state.image ? [["Dimensions", `${state.image.width} × ${state.image.height} px`] as [string, string]] : []),
    ["Entropy", `${state.entropy.toFixed(2)} bits per byte · ${state.entropy > 7.5 ? "compressed or encrypted" : state.entropy > 6 ? "mixed binary" : state.entropy > 0 ? "text or structured data" : "empty"}`],
  ];
  const link = related[detected.type];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start" {...intake.dropTarget}>
    {intake.inputs}
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.name}</span>}><button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Open another</button></PanelHeader>
        <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] text-sm">{facts.map(([k, v]) => <div key={k} className="contents [&>*]:border-t [&>*]:border-line [&>*]:px-4 [&>*]:py-2"><dt className="text-muted">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
        {link && <p className="border-t border-line px-4 py-2 text-sm">More detail: <Link className="font-semibold text-brand underline dark:text-accent" href={toolPath(link[0])}>{link[1]}</Link></p>}
      </Panel>
      {(double || mismatch || detected.risky) ? <Alert><p className="flex gap-2"><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>
        {double ? <><strong>Disguised program.</strong> “{file.name}” ends in a program extension behind a document one. Don’t open it.</> : mismatch ? <><strong>The name doesn’t match the content.</strong> It’s named .{extensionOf(file.name) || "(none)"}, but the content is: {detected.label}.{detected.risky ? " That’s a program; don’t open it unless you trust the sender." : ""}</> : <><strong>This is a program or script.</strong> Only run it if you trust where it came from.</>}
      </span></p></Alert> : <Alert tone="success"><span className="inline-flex items-center gap-2"><ShieldCheck className="size-4 text-success" aria-hidden="true" />The name matches the content.</span></Alert>}
      <Panel>
        <PanelHeader title="Hashes" />
        <dl className="grid gap-2 p-4 text-sm">{(["SHA-256", "SHA-1", "MD5"] as HashName[]).map((h) => <div key={h} className="grid gap-0.5"><dt className="text-muted">{h}</dt><dd className="flex items-center gap-2"><code className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{state.hashes[h] ?? (file.size > 512 * 1024 * 1024 ? "Too large to hash here; use File Hash." : "Calculating…")}</code>{state.hashes[h] && <CopyButton text={state.hashes[h]!} label="" ariaLabel={"Copy " + h} />}</dd></div>)}</dl>
        <p className={subtle + " border-t border-line px-4 py-2"}>Compare the SHA-256 with the one the publisher lists to check a download wasn’t changed.</p>
      </Panel>
    </div>
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader title="First 256 bytes" />
        <pre {...scrollRegion("First 256 bytes")} className="overflow-x-auto p-4 font-mono text-xs leading-relaxed">{hexRows(state.header, 0, 16).map((r) => `${r.offset.toString(16).padStart(8, "0")}  ${r.hex.join(" ").padEnd(47)}  ${r.text}`).join("\n") || "(empty file)"}</pre>
      </Panel>
      <Panel>
        <PanelHeader title={`Readable text in the first 1 MB · ${state.strings.length}${state.strings.length === 80 ? "+" : ""}`} />
        <div {...scrollRegion("Strings found")} className="max-h-72 overflow-auto p-4 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">{state.strings.length ? state.strings.map((s, i) => <div key={i}>{s}</div>) : <span className="text-muted">None found.</span>}</div>
      </Panel>
    </div>
  </div>;
}

// ---------------- Type detector ----------------
type Typed = { path: string; size: number; detected: Detected; mismatch: boolean; double: boolean };
function TypeDetector({ tool }: { tool: Tool }) {
  const [rows, setRows] = useState<Typed[]>([]);
  const [busy, setBusy] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const intake = useFolderIntake({ slug: tool.slug, onFiles: (picked) => {
    setBusy(true);
    void Promise.all(picked.map(async (p) => { const d = detectType(await head(p.file)); return { path: p.path, size: p.file.size, detected: d, mismatch: extensionMismatch(p.path, d), double: doubleExtension(p.path) }; })).then((next) => { setRows((current) => [...current, ...next]); setBusy(false); });
  } });
  if (!rows.length) return <FolderDrop tool={tool} intake={intake} title={busy ? "Checking…" : "Check what files really are"} formats="Reads the first bytes of each file to find its real type, and flags names that don’t match, like a program renamed to .pdf." />;
  const problems = rows.filter((r) => r.mismatch || r.double || r.detected.risky);
  const shown = onlyProblems ? problems : rows;
  return <div className="grid gap-3">
    <Toolbar intake={intake} count={rows.length} total={rows.reduce((s, r) => s + r.size, 0)} onClear={() => setRows([])}>
      <button type="button" className={button("ghost")} onClick={() => downloadText(csv([["File", "Size", "Detected type", "MIME", "Matches name"], ...rows.map((r) => [r.path, r.size, r.detected.label, r.detected.mime, r.mismatch ? "No" : "Yes"])]), "text/csv", "file-types.csv")}><Download aria-hidden="true" />CSV</button>
    </Toolbar>
    {problems.length > 0 ? <Alert><span className="inline-flex items-center gap-2"><AlertTriangle className="size-4" aria-hidden="true" />{problems.length} {problems.length === 1 ? "file needs" : "files need"} a look: names that don’t match their content, or programs.</span></Alert> : <Alert tone="success">Every file’s name matches its content.</Alert>}
    <Panel>
      <PanelHeader title="Files"><label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} />Only problems</label></PanelHeader>
      <div {...scrollRegion("File types table")} className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="px-4 py-2 font-semibold">File</th><th className="px-4 py-2 font-semibold">Detected</th><th className="px-4 py-2 text-right font-semibold">Size</th><th className="px-4 py-2 font-semibold">Check</th></tr></thead>
          <tbody>{shown.map((r, i) => <tr key={i} className="border-b border-line last:border-0">
            <td className="max-w-80 px-4 py-2 [overflow-wrap:anywhere]">{r.path}</td><td className="px-4 py-2">{r.detected.label}<span className="block text-xs text-muted">{r.detected.mime}</span></td>
            <td className="px-4 py-2 text-right whitespace-nowrap tabular-nums">{formatBytes(r.size)}</td>
            <td className="px-4 py-2">{r.double ? <span className="font-semibold text-danger">Disguised program</span> : r.mismatch ? <span className="font-semibold text-danger">Name doesn’t match</span> : r.detected.risky ? <span className="font-semibold text-amber-700 dark:text-amber-400">Program</span> : <span className="text-success">OK</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </Panel>
  </div>;
}

// ---------------- Size analyzer ----------------
function SizeAnalyzer({ tool }: { tool: Tool }) {
  const { files, setFiles, intake } = useFiles(tool.slug);
  const s = useMemo(() => summarize(files.map(toInfo)), [files]);
  if (!files.length) return <FolderDrop tool={tool} intake={intake} title="See what takes up space" formats="Drop a folder or files. They’re measured, never read or uploaded." />;
  return <div className="grid gap-3">
    <Toolbar intake={intake} count={s.count} total={s.total} onClear={() => setFiles([])}>
      <button type="button" className={button("ghost")} onClick={() => downloadText(csv([["Path", "Bytes", "Type", "Modified"], ...files.map((f) => [f.path, f.file.size, f.path.split(".").pop() ?? "", new Date(f.file.lastModified).toISOString()])]), "text/csv", "file-sizes.csv")}><Download aria-hidden="true" />CSV</button>
    </Toolbar>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
      <Panel><div className="grid gap-6 p-4"><Bars rows={s.byGroup} caption="By kind" /><Bars rows={s.byExtension.slice(0, 12)} caption={`By extension${s.byExtension.length > 12 ? " (top 12)" : ""}`} /></div></Panel>
      <Panel>
        <PanelHeader title="Largest files" />
        <ol className="divide-y divide-line text-sm">{s.largest.map((f) => <li key={f.path} className="flex items-baseline justify-between gap-3 px-4 py-2"><span className="min-w-0 [overflow-wrap:anywhere]">{f.path}</span><span className="shrink-0 tabular-nums">{formatBytes(f.size)} <span className="text-muted">· {s.total ? ((f.size / s.total) * 100).toFixed(1) : 0}%</span></span></li>)}</ol>
      </Panel>
    </div>
  </div>;
}

// ---------------- Folder overview ----------------
function FolderNode({ node, total, depth = 0 }: { node: Folder; total: number; depth?: number }) {
  const [open, setOpen] = useState(depth < 1);
  return <li>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-9 w-full items-center gap-1.5 rounded-md px-2 text-left text-sm hover:bg-surface-2" style={{ paddingLeft: depth * 16 + 8 }}>
      <ChevronRight className={cx("size-4 shrink-0 text-muted transition-transform", open && "rotate-90")} aria-hidden="true" /><FolderIcon className="size-4 shrink-0 text-amber-600" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-semibold">{node.name || "Selection"}</span>
      <span className="hidden w-24 sm:block"><span className="block h-2 rounded-full bg-[var(--viz-1)]" style={{ width: `${total ? Math.max(2, node.size / total * 100) : 0}%` }} /></span>
      <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(node.size)}</span><span className="w-16 shrink-0 text-right text-xs text-muted tabular-nums">{node.files.toLocaleString()} files</span>
    </button>
    {open && <ul>
      {node.children.map((c) => <FolderNode key={c.path} node={c} total={total} depth={depth + 1} />)}
      {node.items.slice(0, 200).map((f) => <li key={f.path} className="flex min-h-8 items-center gap-1.5 px-2 text-sm text-muted" style={{ paddingLeft: (depth + 1) * 16 + 30 }}><span className="min-w-0 flex-1 truncate">{f.path.split("/").pop()}</span><span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(f.size)}</span><span className="w-16 shrink-0" /></li>)}
      {node.items.length > 200 && <li className="px-2 text-xs text-muted" style={{ paddingLeft: (depth + 1) * 16 + 30 }}>…and {node.items.length - 200} more files</li>}
    </ul>}
  </li>;
}
function FolderOverview({ tool }: { tool: Tool }) {
  const { files, setFiles, intake } = useFiles(tool.slug);
  const infos = useMemo(() => files.map(toInfo), [files]);
  const s = useMemo(() => summarize(infos), [infos]);
  const tree = useMemo(() => folderTree(infos), [infos]);
  if (!files.length) return <FolderDrop tool={tool} intake={intake} title="Open a folder" formats="See its folders as a tree with sizes and file counts, plus hidden files, empty files, and paths too long for Windows." />;
  const facts: [string, string][] = [["Files", s.count.toLocaleString()], ["Folders", s.folders.toLocaleString()], ["Deepest nesting", `${s.depth} levels`], ["Total size", formatBytes(s.total)], ["Newest", s.newest ? `${dateText(s.newest.modified)}` : "—"], ["Oldest", s.oldest ? dateText(s.oldest.modified) : "—"]];
  const notes: [string, string[]][] = [["Hidden files and folders", s.hidden], ["Empty files", s.empty], ["Very long paths (over 200 characters)", s.longPaths]];
  return <div className="grid gap-3">
    <Toolbar intake={intake} count={s.count} total={s.total} onClear={() => setFiles([])}>
      <button type="button" className={button("ghost")} onClick={() => downloadText(treeText(tree, formatBytes), "text/plain", "folder-tree.txt")}><Download aria-hidden="true" />Tree (.txt)</button>
    </Toolbar>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <Panel><PanelHeader title="Folders" /><ul className="p-2">{<FolderNode node={tree} total={tree.size} />}</ul></Panel>
      <div className="grid gap-3">
        <Panel><dl className="grid grid-cols-2 gap-px bg-line">{facts.map(([k, v]) => <div key={k} className="grid gap-0.5 bg-surface p-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-sm font-semibold [overflow-wrap:anywhere]">{v}</dd></div>)}</dl></Panel>
        <Panel><div className="p-4"><Bars rows={s.byGroup} caption="By kind" /></div></Panel>
        {notes.map(([title, list]) => list.length > 0 && <Panel key={title}><PanelHeader title={`${title} · ${list.length}`} /><ul className="max-h-48 overflow-auto px-4 py-2 font-mono text-xs [overflow-wrap:anywhere]">{list.slice(0, 100).map((p) => <li key={p}>{p}</li>)}</ul></Panel>)}
      </div>
    </div>
  </div>;
}

// ---------------- Duplicates ----------------
type Group = { hash: string; size: number; paths: string[] };
function Duplicates({ tool }: { tool: Tool }) {
  const { files, setFiles, intake } = useFiles(tool.slug);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [progress, setProgress] = useState("");
  const [skipEmpty, setSkipEmpty] = useState(true);
  const scan = async () => {
    setGroups(null);
    // Only files that share a size can be identical, so most files are never read.
    const bySize = new Map<number, PickedFile[]>();
    for (const f of files) { if (skipEmpty && !f.file.size) continue; bySize.set(f.file.size, [...(bySize.get(f.file.size) ?? []), f]); }
    const candidates = [...bySize.values()].filter((g) => g.length > 1).flat();
    const byHash = new Map<string, Group>();
    let done = 0;
    for (const f of candidates) {
      setProgress(`Comparing ${++done} of ${candidates.length}…`);
      const hash = await digest("SHA-256", new Uint8Array(await f.file.arrayBuffer()));
      const g = byHash.get(hash) ?? { hash, size: f.file.size, paths: [] };
      g.paths.push(f.path); byHash.set(hash, g);
    }
    setProgress("");
    setGroups([...byHash.values()].filter((g) => g.paths.length > 1).sort((a, b) => b.size * (b.paths.length - 1) - a.size * (a.paths.length - 1)));
  };
  if (!files.length) return <FolderDrop tool={tool} intake={intake} title="Find duplicate files" formats="Finds files with identical contents (SHA-256), even with different names. Browsers can’t delete files, so you get a list to act on." />;
  const wasted = groups?.reduce((s, g) => s + g.size * (g.paths.length - 1), 0) ?? 0;
  return <div className="grid gap-3">
    <Toolbar intake={intake} count={files.length} total={files.reduce((s, f) => s + f.file.size, 0)} onClear={() => { setFiles([]); setGroups(null); }} />
    <Panel><div className="flex flex-wrap items-center gap-3 p-4">
      <button type="button" className={button("primary")} disabled={!!progress} onClick={() => { void scan(); }}>{progress ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}{progress || (groups ? "Scan again" : "Find duplicates")}</button>
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={skipEmpty} onChange={(event) => setSkipEmpty(event.target.checked)} />Ignore empty files</label>
      {groups && <p role="status" className="ml-auto text-sm">{groups.length ? <><strong>{groups.length}</strong> {groups.length === 1 ? "set" : "sets"} of duplicates · <strong>{formatBytes(wasted)}</strong> could be freed</> : "No duplicates found."}</p>}
      {groups && groups.length > 0 && <button type="button" className={button("ghost")} onClick={() => downloadText(csv([["Set", "SHA-256", "Bytes", "Path"], ...groups.flatMap((g, i) => g.paths.map((p) => [i + 1, g.hash, g.size, p]))]), "text/csv", "duplicates.csv")}><Download aria-hidden="true" />CSV</button>}
    </div></Panel>
    {groups && groups.map((g, i) => <Panel key={g.hash}>
      <PanelHeader title={`Set ${i + 1} · ${g.paths.length} copies of ${formatBytes(g.size)}`}><code className="text-xs text-muted">{g.hash.slice(0, 16)}…</code></PanelHeader>
      <ul className="divide-y divide-line text-sm">{g.paths.map((p, k) => <li key={p} className="flex items-center gap-2 px-4 py-2"><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{p}</span>{k === 0 ? <span className="text-xs font-semibold text-success">keep</span> : <span className="text-xs text-muted">duplicate</span>}</li>)}</ul>
    </Panel>)}
  </div>;
}

// ---------------- Compare ----------------
type Side = { file: File; bytes: Uint8Array; hash: string } | null;
function Slot({ tool, label, side, onPick }: { tool: Tool; label: string; side: Side; onPick: (f: File) => void }) {
  const intake = useFolderIntake({ slug: tool.slug, multiple: false, onFiles: ([p]) => { if (p) onPick(p.file); } });
  return <Panel {...intake.dropTarget} className={cx(intake.dragging && "ring-2 ring-brand")}>
    {intake.inputs}
    <PanelHeader title={label}><button type="button" className={button(side ? "ghost" : "primary")} onClick={intake.pick}><FileUp aria-hidden="true" />{side ? "Change" : "Choose file"}</button></PanelHeader>
    <div className="p-4 text-sm">{side ? <dl className="grid gap-1"><dt className="sr-only">Name</dt><dd className="font-semibold [overflow-wrap:anywhere]">{side.file.name}</dd><dd className="text-muted">{formatBytes(side.file.size)} · {dateText(side.file.lastModified)}</dd><dd className="font-mono text-xs [overflow-wrap:anywhere]">SHA-256 {side.hash}</dd></dl> : <p className="text-muted">Drop a file here or choose one.</p>}</div>
  </Panel>;
}
function Compare({ tool }: { tool: Tool }) {
  const [a, setA] = useState<Side>(null), [b, setB] = useState<Side>(null);
  const [error, setError] = useState("");
  const load = (set: (s: Side) => void) => async (file: File) => {
    setError("");
    if (file.size > 300 * 1024 * 1024) { setError("Files over 300 MB are too large to compare in the browser."); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    set({ file, bytes, hash: await digest("SHA-256", bytes) });
  };
  const result = a && b ? compareBytes(a.bytes, b.bytes) : null;
  const isText = (s: NonNullable<Side>) => s.bytes.length < 2 * 1024 * 1024 && ["text", "code", "data"].includes(detectType(s.bytes.subarray(0, 8192)).category);
  const lines = a && b && result && !result.identical && isText(a) && isText(b) ? diffLines(new TextDecoder().decode(a.bytes), new TextDecoder().decode(b.bytes), { ignoreWhitespace: false, ignoreCase: false }) : null;
  return <div className="grid gap-3">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2"><Slot tool={tool} label="File A" side={a} onPick={(f) => { void load(setA)(f); }} /><Slot tool={tool} label="File B" side={b} onPick={(f) => { void load(setB)(f); }} /></div>
    {error && <Alert>{error}</Alert>}
    {result && a && b && <>
      {result.identical ? <Alert tone="success"><strong>Identical.</strong> Every byte matches, and the SHA-256 hashes are the same.</Alert>
        : <Alert><strong>Different.</strong> They first differ at byte {result.first.toLocaleString()} (0x{result.first.toString(16)}). {result.differing.toLocaleString()} bytes differ where both have data{result.extra ? `, and ${a.bytes.length > b.bytes.length ? "A" : "B"} is ${formatBytes(result.extra)} longer` : ""}.</Alert>}
      {!result.identical && lines && <Panel>
        <PanelHeader title={`Text differences · ${lines.filter((l) => l.type !== "same").length} lines`} />
        <pre {...scrollRegion("Text differences")} className="max-h-[28rem] overflow-auto py-2 font-mono text-xs leading-relaxed">{lines.map((l, i) => l.type === "same" ? null : <div key={i} className={cx("px-4 whitespace-pre-wrap [overflow-wrap:anywhere]", l.type === "add" ? "bg-success-soft" : "bg-danger-soft")}>{l.type === "add" ? "+ " : "− "}{l.text}</div>)}</pre>
      </Panel>}
      {!result.identical && !lines && <Panel>
        <PanelHeader title="Bytes around the first difference" />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-px bg-line md:grid-cols-2">{[["A", a], ["B", b]].map(([name, side]) => <pre {...scrollRegion("Bytes around the first difference")} key={name as string} className="overflow-x-auto bg-surface p-3 font-mono text-xs leading-relaxed">{name as string}{"\n"}{hexRows((side as NonNullable<Side>).bytes, result.first).map((r) => `${r.offset.toString(16).padStart(8, "0")}  ${r.hex.join(" ")}`).join("\n")}</pre>)}</div>
      </Panel>}
    </>}
  </div>;
}

// ---------------- Batch rename ----------------
function Rename({ tool }: { tool: Tool }) {
  const { files, setFiles, intake } = useFiles(tool.slug);
  const [o, setO] = useState<RenameOptions>({ ...defaultRename, pattern: "{name}" });
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<RenameOptions>) => setO((cur) => ({ ...cur, ...change }));
  const result = useMemo(() => renameAll(files.map((f) => ({ name: f.file.name, size: f.file.size, modified: f.file.lastModified, folder: f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "" })), o), [files, o]);
  const problem = validatePattern(o.pattern) || result[0]?.error;
  const save = async () => {
    setBusy(true);
    const zip = createZip(await Promise.all(files.map(async (f, i) => ({ path: result[i].to, data: new Uint8Array(await f.file.arrayBuffer()), modified: f.file.lastModified }))), 0);
    downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), "renamed-files.zip");
    setBusy(false);
  };
  if (!files.length) return <FolderDrop tool={tool} intake={intake} title="Add files to rename" formats="Rename with a pattern, numbering, dates, and find & replace, preview every name, then download them as a ZIP. Browsers can’t rename files on your disk directly." />;
  const tokens: [string, string][] = [["{name}", "Original name"], ["{n}", "Number"], ["{n:3}", "Number, 3 digits"], ["{date}", "Modified date"], ["{y}{m}{d}", "Year, month, day"], ["{time}", "Modified time"], ["{folder}", "Folder name"], ["{size}", "Size"]];
  return <div className="grid gap-3">
    <Toolbar intake={intake} count={files.length} total={files.reduce((s, f) => s + f.file.size, 0)} onClear={() => setFiles([])} />
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
      <Panel className="lg:sticky lg:top-4">
        <PanelHeader title="Rename" />
        <div className="grid gap-3 p-4">
          <Field label="New name pattern" hint="The extension is kept automatically."><input type="text" value={o.pattern} onChange={(event) => set({ pattern: event.target.value })} spellCheck={false} className="font-mono" aria-invalid={!!problem} /></Field>
          <div className="flex flex-wrap gap-1">{tokens.map(([t, label]) => <button key={t} type="button" title={label} onClick={() => set({ pattern: o.pattern + (o.pattern && !o.pattern.endsWith(" ") ? " " : "") + t })} className="min-h-9 rounded-md bg-surface-2 px-2 font-mono text-xs hover:bg-surface-3">{t}</button>)}</div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Start at"><input type="number" value={o.start} onChange={(event) => set({ start: event.target.valueAsNumber || 0 })} /></Field>
            <Field label="Step"><input type="number" value={o.step} onChange={(event) => set({ step: event.target.valueAsNumber || 1 })} /></Field>
            <Field label="Digits"><input type="number" min={1} max={8} value={o.pad} onChange={(event) => set({ pad: Math.min(8, Math.max(1, event.target.valueAsNumber || 1)) })} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Find"><input type="text" value={o.find} onChange={(event) => set({ find: event.target.value })} spellCheck={false} /></Field>
            <Field label="Replace with"><input type="text" value={o.replace} onChange={(event) => set({ replace: event.target.value })} spellCheck={false} /></Field>
          </div>
          <div className="flex flex-wrap gap-x-4">
            <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={o.regex} onChange={(event) => set({ regex: event.target.checked })} />Regular expression</label>
            <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={o.matchCase} onChange={(event) => set({ matchCase: event.target.checked })} />Match case</label>
          </div>
          <Field label="Letter case"><select value={o.case} onChange={(event) => set({ case: event.target.value as RenameOptions["case"] })}><option value="keep">Keep as is</option><option value="lower">lowercase</option><option value="upper">UPPERCASE</option><option value="title">Title Case</option><option value="slug">url-friendly-slug</option></select></Field>
          <Segmented label="Extension" value={o.extension} options={[["lower", ".jpg"], ["upper", ".JPG"], ["keep", "Keep"]]} onChange={(extension) => set({ extension })} />
          {problem && <Alert>{problem}</Alert>}
          <button type="button" className={button("primary")} disabled={busy || !!problem} onClick={() => { void save(); }}><Download aria-hidden="true" />{busy ? "Packing…" : `Download ${files.length} renamed (ZIP)`}</button>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title={`Preview · ${result.filter((r) => r.changed).length} will change`} />
        <div {...scrollRegion("Rename preview")} className="relative max-h-[70svh] overflow-auto">
          <table className="w-full text-sm"><thead className="sticky top-0 bg-surface"><tr className="border-b border-line text-left text-muted"><th className="px-4 py-2 font-semibold">Now</th><th className="px-4 py-2 font-semibold">New name</th></tr></thead>
            <tbody>{result.map((r, i) => <tr key={i} className="border-b border-line last:border-0"><td className="px-4 py-1.5 text-muted [overflow-wrap:anywhere]">{r.from}</td><td className={cx("px-4 py-1.5 font-medium [overflow-wrap:anywhere]", r.changed && "text-ink")}>{r.to}</td></tr>)}</tbody></table>
        </div>
      </Panel>
    </div>
  </div>;
}
