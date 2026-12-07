"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { FileArchive, FileUp, LoaderCircle } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { splitBySize, splitGrid } from "@/lib/image-layout";
import { Alert, button, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadZip } from "./workspace-panels";

type Format = "same" | "image/png" | "image/jpeg" | "image/webp";
type Source = { file: File; url: string; image: ImageBitmap };
const quick: [string, number, number][] = [["2 × 2", 2, 2], ["3 × 3", 3, 3], ["1 × 3 carousel", 1, 3], ["2 × 1", 2, 1]];
const clampCount = (value: number) => Math.max(1, Math.min(20, Math.round(value) || 1));

export function ImageSplitTool({ tool }: { tool: Tool }) {
  const [source, setSource] = useState<Source | null>(null);
  const [mode, setMode] = useState<"grid" | "size">("grid");
  const [rows, setRows] = useState(3);
  const [columns, setColumns] = useState(3);
  const [tile, setTile] = useState({ width: 512, height: 512 });
  const [format, setFormat] = useState<Format>("same");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openBitmap(file).then((image) => setSource((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return { file, url: URL.createObjectURL(file), image };
    })).catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });
  const url = source?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const width = source?.image.width ?? 1, height = source?.image.height ?? 1;
  const size = useMemo(() => ({ width, height }), [width, height]);
  const tiles = useMemo(() => mode === "grid" ? splitGrid(size, rows, columns) : splitBySize(size, tile.width, tile.height), [mode, size, rows, columns, tile]);
  const tileColumns = new Set(tiles.map((box) => box.x)).size;

  if (!source) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title="Drop an image to split" formats="Cut it into a grid of tiles, for example a 3 × 3 Instagram grid or a swipeable carousel." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const save = async () => {
    setBusy(true); setError("");
    try {
      const type = format === "same" ? (["image/png", "image/jpeg", "image/webp"].includes(source.file.type) ? source.file.type : "image/png") : format;
      const ext = type === "image/jpeg" ? "jpg" : type.split("/")[1];
      const base = source.file.name.replace(/\.[^.]+$/, "") || "image";
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      const files = [];
      for (const [index, box] of tiles.entries()) {
        canvas.width = box.width; canvas.height = box.height;
        if (type === "image/jpeg") { context.fillStyle = "#ffffff"; context.fillRect(0, 0, box.width, box.height); }
        context.drawImage(source.image, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
        if (!blob) throw new Error("A tile could not be saved.");
        const row = Math.floor(index / tileColumns) + 1, column = (index % tileColumns) + 1;
        files.push({ name: `${base}-${String(index + 1).padStart(String(tiles.length).length, "0")}-r${row}c${column}.${ext}`, data: blob });
      }
      await downloadZip(files, base + "-tiles.zip");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The tiles could not be saved."); }
    finally { setBusy(false); }
  };
  const first = tiles[0];

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{source.file.name}</span>}>
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className="grid place-items-center bg-stage p-4">
        <div className="relative max-w-full">
          <Image src={source.url} alt={"The image, split into " + tiles.length + " tiles"} width={size.width} height={size.height} unoptimized className="block h-auto max-h-[70svh] w-auto max-w-full" />
          <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none">
            {tiles.map((box, index) => <g key={index}>
              <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="none" stroke="white" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
              <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="none" stroke="black" strokeOpacity={0.5} strokeDasharray="6 6" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
              {tiles.length <= 64 && <text x={box.x + box.width / 2} y={box.y + box.height / 2} textAnchor="middle" dominantBaseline="central" fill="white" stroke="black" strokeOpacity={0.6} paintOrder="stroke"
                style={{ fontSize: Math.min(box.width, box.height) * 0.25, fontWeight: 700, strokeWidth: Math.min(box.width, box.height) * 0.02 }}>{index + 1}</text>}
            </g>)}
          </svg>
        </div>
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Tiles" />
      <div className="grid gap-4 p-4">
        <Segmented label="Split by" value={mode} options={[["grid", "Rows & columns"], ["size", "Tile size"]]} onChange={setMode} />
        {mode === "grid" ? <>
          <div className="flex flex-wrap gap-1.5">{quick.map(([label, r, c]) => <button key={label} type="button" aria-pressed={rows === r && columns === c} onClick={() => { setRows(r); setColumns(c); }}
            className={button(rows === r && columns === c ? "primary" : "secondary")}>{label}</button>)}</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Rows"><input type="number" min={1} max={20} value={rows} onChange={(event) => setRows(clampCount(event.target.valueAsNumber))} /></Field>
            <Field label="Columns"><input type="number" min={1} max={20} value={columns} onChange={(event) => setColumns(clampCount(event.target.valueAsNumber))} /></Field>
          </div>
        </> : <div className="grid grid-cols-2 gap-3">
          <Field label="Tile width (px)"><input type="number" min={16} max={size.width} value={tile.width} onChange={(event) => setTile({ ...tile, width: Math.max(16, event.target.valueAsNumber || 16) })} /></Field>
          <Field label="Tile height (px)"><input type="number" min={16} max={size.height} value={tile.height} onChange={(event) => setTile({ ...tile, height: Math.max(16, event.target.valueAsNumber || 16) })} /></Field>
        </div>}
        <p className={subtle} role="status">{tiles.length} {tiles.length === 1 ? "tile" : "tiles"}{first && ", " + (mode === "grid" ? "about " : "up to ") + first.width + " × " + first.height + " px each"}. Image: {size.width} × {size.height} px.</p>
        {tiles.length > 400 ? <Alert>That is a lot of tiles. Choose a larger tile size.</Alert> : null}
        <Segmented label="Save as" value={format} options={[["same", "Same"], ["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]]} onChange={setFormat} />
        <button type="button" className={button("primary")} disabled={busy || tiles.length > 400} onClick={() => { void save(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <FileArchive aria-hidden="true" />}Download {tiles.length} tiles (ZIP)</button>
        <p className={subtle}>Files are numbered left to right, top to bottom.{columns === 3 && rows > 1 && mode === "grid" ? " For an Instagram profile grid, post the highest number first so tile 1 ends up top left." : ""}</p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
  </div>;
}
