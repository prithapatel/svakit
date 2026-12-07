"use client";

import { useEffect, useState } from "react";
import { Download, LoaderCircle, Printer } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { barcodeSvg, barcodeTypes, prepareBarcode } from "@/lib/utilities/codes";
import type { BarcodeType } from "@/lib/utilities/codes";
import { Alert, button, ColorField, cx, Field, Panel, PanelHeader, RangeField, subtle } from "../ui";
import { downloadBlob, downloadText } from "./workspace-panels";

const presetType: Record<string, BarcodeType> = { "ean-barcode": "ean13", "upc-barcode": "upca" };

async function pngFromSvg(svg: string, scale: number) {
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth * scale; canvas.height = image.naturalHeight * scale;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG failed")), "image/png"));
}

export function BarcodeTool({ tool }: { tool: Tool }) {
  const fixed = presetType[tool.slug];
  const [type, setType] = useState<BarcodeType>(fixed ?? "code128");
  const [value, setValue] = useState<string>(barcodeTypes[fixed ?? "code128"].example);
  const [showText, setShowText] = useState(true);
  const [height, setHeight] = useState(15);
  const [color, setColor] = useState("#000000");
  const [background, setBackground] = useState("#ffffff");
  const [svg, setSvg] = useState<{ markup: string; for: string } | null>(null);
  const [renderError, setRenderError] = useState<{ message: string; for: string } | null>(null);
  const prepared = prepareBarcode(type, value);
  const text = "text" in prepared ? prepared.text : null;
  const key = text === null ? "" : [type, text, showText, height, color, background].join("|");

  useEffect(() => {
    if (text === null) return;
    let alive = true;
    const current = key;
    void barcodeSvg(type, text, { showText, height, color, background })
      .then((markup) => { if (alive) { setSvg({ markup, for: current }); setRenderError(null); } })
      .catch((cause: unknown) => { if (alive) setRenderError({ message: String(cause instanceof Error ? cause.message : cause).replace(/^bwipp\.\w+#\d+:\s*/, ""), for: current }); });
    return () => { alive = false; };
  }, [key, type, text, showText, height, color, background]);

  const ready = svg?.for === key ? svg.markup : null;
  const error = "error" in prepared ? prepared.error : renderError?.for === key ? renderError.message : "";
  const file = `${type}-${("text" in prepared ? prepared.text : "barcode").replace(/[^\w-]+/g, "_").slice(0, 40)}`;
  const print = () => {
    if (!ready) return;
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    document.body.append(frame);
    frame.srcdoc = `<!doctype html><style>@page{margin:1cm}body{margin:0;display:flex;flex-wrap:wrap;gap:8mm}svg{width:60mm;height:auto}</style>${Array(12).fill(ready).join("")}`;
    frame.onload = () => {
      const view = frame.contentWindow!;
      // The frame is removed once its print dialog closes (print events fire on the printed window).
      view.addEventListener("afterprint", () => frame.remove(), { once: true });
      view.print();
    };
  };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Barcode" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        {!fixed && <Field label="Type"><select value={type} onChange={(event) => { const next = event.target.value as BarcodeType; setType(next); setValue(barcodeTypes[next].example); }}>
          {(Object.keys(barcodeTypes) as BarcodeType[]).map((id) => <option key={id} value={id}>{barcodeTypes[id].name}</option>)}
        </select></Field>}
        <Field label={fixed ? `${barcodeTypes[type].name} number` : "Value"} hint={barcodeTypes[type].hint}>
          <input type="text" value={value} inputMode={type === "code128" || type === "code39" ? "text" : "numeric"} spellCheck={false} aria-invalid={Boolean(error)} onChange={(event) => setValue(event.target.value)} className="font-mono" />
        </Field>
        {"note" in prepared && prepared.note && <p className={subtle}>{prepared.note}</p>}
        {error && <Alert>{error}</Alert>}
        <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={showText} onChange={(event) => setShowText(event.target.checked)} />Show the number under the bars</label>
        <RangeField label="Bar height" value={height} min={6} max={40} unit=" mm" onChange={setHeight} />
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:grid-cols-2"><ColorField label="Bars" value={color} onChange={setColor} /><ColorField label="Background" value={background} onChange={setBackground} /></div>
        <p className={subtle}>Keep dark bars on a light background. Scanners read the contrast between them.</p>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Preview" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <div className={cx("grid min-h-48 place-items-center rounded-xl border border-line bg-white p-4", !ready && "opacity-60")}>
          {/* SVG produced by bwip-js from the validated value. */}
          {ready ? <div role="img" aria-label={`${barcodeTypes[type].name} barcode for ${"text" in prepared ? prepared.text : ""}`} className="w-full max-w-md [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: ready }} />
            : !error && <LoaderCircle className="size-6 animate-spin text-muted" aria-label="Drawing barcode" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button("primary")} disabled={!ready} onClick={() => { if (ready) void pngFromSvg(ready, 3).then((blob) => downloadBlob(blob, file + ".png")); }}><Download aria-hidden="true" />PNG</button>
          <button type="button" className={button("secondary")} disabled={!ready} onClick={() => ready && downloadText(ready, "image/svg+xml", file + ".svg")}><Download aria-hidden="true" />SVG</button>
          <button type="button" className={button("secondary")} disabled={!ready} onClick={print}><Printer aria-hidden="true" />Print a sheet</button>
        </div>
        <p className={subtle}>SVG stays sharp at any size, which printers and label software prefer.</p>
      </div>
    </Panel>
  </div>;
}
