"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Download, FileUp, ImagePlus, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { aspectRatio } from "@/lib/image-colors";
import { Alert, Field, Panel, PanelHeader, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-info" }>["slug"];
type Info = { id: number; file: File; width: number; height: number };
const formatBytes = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
let nextId = 1;

export function ImageInfoTool({ tool }: { tool: Extract<Tool, { kind: "image-info" }> }) {
  const slug = tool.slug as Slug;
  return slug === "image-dimensions" ? <Dimensions tool={tool} /> : <Base64 tool={tool} />;
}

function Dimensions({ tool }: { tool: Tool }) {
  const [items, setItems] = useState<Info[]>([]);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, multiple: true, onFiles: (files) => {
    setError("");
    void Promise.allSettled(files.map(async (file) => { const bitmap = await openBitmap(file); const info = { id: nextId++, file, width: bitmap.width, height: bitmap.height }; bitmap.close(); return info; })).then((results) => {
      const added = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      if (added.length < results.length) setError((results.length - added.length) + " file(s) could not be opened.");
      setItems((current) => [...current, ...added]);
    });
  } });
  if (!items.length) return <>
    <FileDrop tool={tool} intake={intake} action="Choose images" title="Drop images to measure" formats="Width, height, aspect ratio, megapixels, and file size for one image or a whole folder." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  const rows = items.map((item) => { const ratio = aspectRatio(item.width, item.height); return { ...item, ratio: ratio.exact + (ratio.near ? " (≈ " + ratio.near + ")" : ""), megapixels: (item.width * item.height / 1e6).toFixed(2), orientation: item.width === item.height ? "Square" : item.width > item.height ? "Landscape" : "Portrait" }; });
  const csv = "File,Width,Height,Aspect ratio,Megapixels,Orientation,Bytes\n" + rows.map((row) => [JSON.stringify(row.file.name), row.width, row.height, JSON.stringify(row.ratio), row.megapixels, row.orientation, row.file.size].join(",")).join("\n") + "\n";
  return <div {...intake.dropTarget}>
    {intake.input}
    <Panel>
      <PanelHeader title={items.length + (items.length === 1 ? " image" : " images")}>
        <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Add</button>
        <CopyButton text={csv} label="Copy CSV" />
        <button type="button" className={linkButton} onClick={() => downloadText(csv, "text/csv", "image-dimensions.csv")}><Download aria-hidden="true" />CSV</button>
        <button type="button" className={linkButton} onClick={() => setItems([])}><X aria-hidden="true" />Clear</button>
      </PanelHeader>
      <div {...scrollRegion("Image details table")} className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-xs text-muted"><tr className="[&>th]:px-4 [&>th]:py-2 [&>th]:font-semibold [&>th]:whitespace-nowrap"><th>File</th><th className="text-right">Width × height</th><th>Aspect ratio</th><th className="text-right">Megapixels</th><th>Orientation</th><th className="text-right">Size</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id} className="border-t border-line [&>td]:px-4 [&>td]:py-2.5">
            <td className="max-w-64 truncate font-semibold" title={row.file.name}>{row.file.name}</td>
            <td className="text-right font-semibold whitespace-nowrap tabular-nums">{row.width} × {row.height}</td><td className="tabular-nums">{row.ratio}</td>
            <td className="text-right tabular-nums">{row.megapixels}</td><td>{row.orientation}</td><td className="text-right tabular-nums">{formatBytes(row.file.size)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {error && <Alert className="m-3">{error}</Alert>}
    </Panel>
  </div>;
}

type Snippet = "data" | "base64" | "html" | "css" | "markdown" | "json";
function Base64({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<{ file: File; url: string; dataUrl: string; width: number; height: number } | null>(null);
  const [snippet, setSnippet] = useState<Snippet>("data");
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*", allows: isImageFile, onFiles: ([next]) => {
    setError("");
    const reader = new FileReader();
    reader.onerror = () => setError("This file could not be read.");
    reader.onload = () => {
      void openBitmap(next).then((bitmap) => {
        setFile({ file: next, url: URL.createObjectURL(next), dataUrl: String(reader.result), width: bitmap.width, height: bitmap.height });
        bitmap.close();
      }).catch(() => setError("This image could not be opened."));
    };
    reader.readAsDataURL(next);
  } });
  const url = file?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!file) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title="Drop an image to encode" formats="Get a data URL, plain Base64, or a ready-to-paste HTML, CSS, Markdown, or JSON snippet." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  const base64 = file.dataUrl.slice(file.dataUrl.indexOf(",") + 1);
  const name = file.file.name.replace(/"/g, "");
  const text = { data: file.dataUrl, base64, html: `<img src="${file.dataUrl}" width="${file.width}" height="${file.height}" alt="${name}">`, css: `background-image: url("${file.dataUrl}");`, markdown: `![${name}](${file.dataUrl})`, json: JSON.stringify({ name, type: file.file.type, width: file.width, height: file.height, data: base64 }) }[snippet];
  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.file.name}</span>}><button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button></PanelHeader>
      <div className="checkerboard grid place-items-center p-3"><Image src={file.url} alt={file.file.name} width={file.width} height={file.height} unoptimized className="h-auto max-h-56 w-auto max-w-full" /></div>
      <dl className="grid grid-cols-2 gap-2 border-t border-line p-3 text-sm">
        <div className="rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">File</dt><dd className="font-bold tabular-nums">{formatBytes(file.file.size)}</dd></div>
        <div className="rounded-xl bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">Base64</dt><dd className="font-bold tabular-nums">{formatBytes(base64.length)}</dd></div>
      </dl>
      <p className={subtle + " px-4 pb-4"}>Base64 is about a third larger than the file. It suits small icons and images; link larger ones as files instead.</p>
    </Panel>
    <Panel>
      <PanelHeader title="Output"><CopyButton text={text} /><button type="button" className={linkButton} onClick={() => downloadText(text, "text/plain", (file.file.name.replace(/\.[^.]+$/, "") || "image") + "-base64.txt")}><Download aria-hidden="true" />Save</button></PanelHeader>
      <div className="grid gap-3 p-4">
        <Field label="Format" className="max-w-64"><select value={snippet} onChange={(event) => setSnippet(event.target.value as Snippet)}>
          <option value="data">Data URL</option><option value="base64">Plain Base64</option><option value="html">HTML &lt;img&gt;</option><option value="css">CSS background</option><option value="markdown">Markdown</option><option value="json">JSON</option>
        </select></Field>
        <textarea readOnly aria-label="Encoded output" value={text} className="h-[clamp(14rem,45svh,32rem)] w-full resize-y font-mono text-xs leading-relaxed [overflow-wrap:anywhere]" onFocus={(event) => event.currentTarget.select()} />
        {file.file.size > 1048576 && <p className={subtle}>This output is {formatBytes(text.length)}. Very long text can slow down editors.</p>}
      </div>
    </Panel>
  </div>;
}
