"use client";

import { useMemo, useState } from "react";
import { Download, FileUp } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { asciiArt, asciiRamps, asciiRows, brightnessOf, toHex } from "@/lib/image-colors";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadText } from "./workspace-panels";

type Ramp = keyof typeof asciiRamps | "custom";
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Samples the image down to one pixel per character. */
function sample(image: ImageBitmap, columns: number, rows: number) {
  const canvas = document.createElement("canvas");
  canvas.width = columns; canvas.height = rows;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, columns, rows);
  return context.getImageData(0, 0, columns, rows).data;
}

export function ImageAsciiTool({ tool }: { tool: Tool }) {
  const [source, setSource] = useState<{ file: File; image: ImageBitmap } | null>(null);
  const [columns, setColumns] = useState(100);
  const [ramp, setRamp] = useState<Ramp>("standard");
  const [custom, setCustom] = useState(" .oO@");
  const [invert, setInvert] = useState(false);
  const [color, setColor] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, onFiles: ([file]) => {
    setError("");
    void openBitmap(file).then((image) => setSource({ file, image })).catch(() => setError("This image could not be opened. Try a PNG or JPEG copy."));
  } });
  const chars = ramp === "custom" ? (custom.length >= 2 ? custom : " #") : asciiRamps[ramp];
  const art = useMemo(() => {
    if (!source) return null;
    const rows = asciiRows(source.image.width, source.image.height, columns);
    const pixels = sample(source.image, columns, rows);
    return { rows, pixels, text: asciiArt(brightnessOf(pixels), columns, rows, chars, invert) };
  }, [source, columns, chars, invert]);

  if (!source || !art) return <>
    <FileDrop tool={tool} intake={intake} action="Choose image" title="Drop an image to turn into ASCII art" formats="Text art from any picture, in plain characters or full color, to copy or save." />
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  // Colored output: each character takes the color of its pixel.
  const coloredHtml = () => art.text.split("\n").map((line, row) => [...line].map((char, column) => {
    const at = (row * columns + column) * 4;
    return char === " " ? " " : `<span style="color:${toHex([art.pixels[at], art.pixels[at + 1], art.pixels[at + 2]])}">${escape(char)}</span>`;
  }).join("")).join("\n");
  const preClass = "mx-auto w-fit font-mono leading-[1]";
  const preStyle = { fontSize: `clamp(3px, calc((min(100vw, 64rem) - 6rem) / ${columns * 0.6}), 14px)` };
  const base = source.file.name.replace(/\.[^.]+$/, "") || "ascii";
  const dark = invert || color;
  const saveHtml = () => downloadText(`<!doctype html><meta charset="utf-8"><title>${escape(base)}</title><body style="margin:0;background:${dark ? "#000" : "#fff"}"><pre style="font:10px/1 ui-monospace,Consolas,monospace;color:${dark ? "#fff" : "#000"};margin:16px">${color ? coloredHtml() : escape(art.text)}</pre>`, "text/html", base + "-ascii.html");
  const savePng = () => {
    const lines = art.text.split("\n"), cell = 8, height = 16;
    const canvas = document.createElement("canvas");
    canvas.width = columns * cell + 32; canvas.height = lines.length * height + 32;
    const c = canvas.getContext("2d")!;
    c.fillStyle = dark ? "#000" : "#fff"; c.fillRect(0, 0, canvas.width, canvas.height);
    c.font = "14px ui-monospace, Consolas, 'Courier New', monospace"; c.textBaseline = "top";
    lines.forEach((line, row) => [...line].forEach((char, column) => {
      const at = (row * columns + column) * 4;
      c.fillStyle = color ? toHex([art.pixels[at], art.pixels[at + 1], art.pixels[at + 2]]) : dark ? "#fff" : "#000";
      c.fillText(char, 16 + column * cell, 16 + row * height);
    }));
    canvas.toBlob((blob) => { if (blob) downloadBlob(blob, base + "-ascii.png"); }, "image/png");
  };

  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={columns + " × " + art.rows + " characters"}>
        <CopyButton text={art.text} />
        <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <div className={cx("overflow-auto p-4", dark ? "bg-black text-white" : "bg-white text-black")}>
        {/* Font size shrinks with the column count so the whole picture fits the panel. */}
        {color ? <pre aria-label="ASCII art" className={preClass} style={preStyle} dangerouslySetInnerHTML={{ __html: coloredHtml() }} />
          : <pre aria-label="ASCII art" className={preClass} style={preStyle}>{art.text}</pre>}
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Settings" />
      <div className="grid gap-4 p-4">
        <RangeField label="Width" value={columns} min={20} max={240} unit=" chars" onChange={setColumns} scale={["Less detail", "More detail"]} />
        <Field label="Characters"><select value={ramp} onChange={(event) => setRamp(event.target.value as Ramp)}>
          <option value="standard">Standard ( .:-=+*#%@)</option><option value="detailed">Detailed (70 characters)</option><option value="blocks">Blocks (░▒▓█)</option><option value="binary">Binary (0 and 1)</option><option value="custom">Custom…</option>
        </select></Field>
        {ramp === "custom" && <Field label="Your characters" hint="From lightest to darkest, at least two."><input type="text" value={custom} onChange={(event) => setCustom(event.target.value)} className="font-mono" /></Field>}
        <Segmented label="Style" value={color ? "color" : invert ? "light" : "dark"} options={[["dark", "Dark on light"], ["light", "Light on dark"], ["color", "Color"]]}
          onChange={(value) => { setColor(value === "color"); setInvert(value !== "dark"); }} />
        <p className={subtle}>Copied text uses no colors; use HTML or PNG to keep them. Light-on-dark text suits terminals.</p>
        <div className="grid gap-2">
          <button type="button" className={button("primary")} onClick={() => downloadText(art.text + "\n", "text/plain;charset=utf-8", base + "-ascii.txt")}><Download aria-hidden="true" />Download text</button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={button("secondary")} onClick={saveHtml}><Download aria-hidden="true" />HTML</button>
            <button type="button" className={button("secondary")} onClick={savePng}><Download aria-hidden="true" />PNG</button>
          </div>
        </div>
      </div>
    </Panel>
  </div>;
}
