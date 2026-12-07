"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Download, FileArchive, FileUp, ImagePlus, LoaderCircle, MapPin, ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { stripMetadata } from "@/lib/image-metadata";
import type { Removed } from "@/lib/image-metadata";
import { Alert, Panel, PanelHeader, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadZip } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "image-meta" }>["slug"];
type Section = { title: string; rows: [string, string][] };
type Report = { file: File; url: string; sections: Section[]; summary: [string, string][]; gps: { latitude: number; longitude: number } | null; error?: string };
type Cleaned = { id: number; file: File; blob: Blob | null; removed: Removed[]; note: string; error?: string };

const formatBytes = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
const words = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

function formatValue(key: string, value: unknown): string {
  if (value instanceof Date) return isNaN(value.getTime()) ? "" : value.toLocaleString();
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return "(" + formatBytes(value.byteLength) + " of binary data)";
  if (key === "ExposureTime" && typeof value === "number") return value >= 1 ? value + " s" : "1/" + Math.round(1 / value) + " s";
  if (key === "FNumber" && typeof value === "number") return "ƒ/" + value;
  if (/FocalLength/.test(key) && typeof value === "number") return value + " mm";
  // GPS positions are stored as [degrees, minutes, seconds].
  if ((key === "GPSLatitude" || key === "GPSLongitude") && Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === "number"))
    return `${value[0]}° ${value[1]}′ ${Number(value[2].toFixed(2))}″`;
  if (typeof value === "number") return String(Number.isInteger(value) ? value : Number(value.toFixed(4)));
  if (Array.isArray(value)) return value.length > 16 ? "(" + value.length + " values)" : value.map((item) => formatValue("", item)).join(", ");
  if (value && typeof value === "object") return Object.entries(value).map(([k, v]) => k + ": " + formatValue(k, v)).join("; ");
  return String(value ?? "").trim();
}

const sectionNames: Record<string, string> = { ifd0: "Image", exif: "Camera & exposure", gps: "Location (GPS)", ifd1: "Thumbnail", interop: "Interoperability", iptc: "IPTC (captions, credits)", xmp: "XMP", icc: "Color profile (ICC)", jfif: "JFIF", ihdr: "PNG header" };

async function inspect(file: File): Promise<Report> {
  const url = URL.createObjectURL(file);
  try {
    const exifr = (await import("exifr")).default;
    const options = { tiff: true, xmp: true, iptc: true, icc: true, jfif: true, ihdr: true, ifd1: false, interop: true, userComment: true, makerNote: false, mergeOutput: false, multiSegment: true };
    const [data, gps] = await Promise.all([exifr.parse(file, options).catch(() => null), exifr.gps(file).catch(() => null)]);
    const sections: Section[] = [];
    for (const [key, block] of Object.entries((data ?? {}) as Record<string, unknown>)) {
      if (!block) continue;
      const rows = typeof block === "string" ? [["Raw XML", block.length > 4000 ? block.slice(0, 4000) + "…" : block] as [string, string]]
        : Object.entries(block as Record<string, unknown>).map(([name, value]) => [words(name), formatValue(name, value)] as [string, string]).filter(([, value]) => value);
      if (rows.length) sections.push({ title: sectionNames[key] ?? words(key), rows });
    }
    const flat = Object.assign({}, ...Object.values((data ?? {}) as Record<string, object>).filter((block) => block && typeof block === "object")) as Record<string, unknown>;
    const pick = (label: string, ...keys: string[]): [string, string][] => { const key = keys.find((name) => flat[name] !== undefined); return key ? [[label, formatValue(key, flat[key])]] : []; };
    const bitmap = await openBitmap(file).catch(() => null);
    const summary: [string, string][] = [
      ...(bitmap ? [["Dimensions", bitmap.width + " × " + bitmap.height + " px"] as [string, string]] : []),
      ["File size", formatBytes(file.size)], ["Type", file.type || file.name.split(".").pop()?.toUpperCase() || "Unknown"],
      ...pick("Camera", "Model"), ...pick("Make", "Make"), ...pick("Lens", "LensModel"), ...pick("Taken", "DateTimeOriginal", "CreateDate"),
      ...pick("Exposure", "ExposureTime"), ...pick("Aperture", "FNumber"), ...pick("ISO", "ISO"), ...pick("Focal length", "FocalLength"),
      ...pick("Software", "Software", "CreatorTool"), ...pick("Author", "Artist", "Creator", "By-line"), ...pick("Copyright", "Copyright", "Rights"),
    ];
    bitmap?.close();
    const location = gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude) ? { latitude: gps.latitude, longitude: gps.longitude } : null;
    return { file, url, sections, summary, gps: location };
  } catch {
    return { file, url, sections: [], summary: [["File size", formatBytes(file.size)]], gps: null, error: "The metadata in this file could not be read." };
  }
}

async function clean(file: File, options: { keepOrientation: boolean; keepColorProfile: boolean }, id: number): Promise<Cleaned> {
  try {
    const result = stripMetadata(new Uint8Array(await file.arrayBuffer()), options);
    if (result) return { id, file, blob: new Blob([new Uint8Array(result.bytes)], { type: "image/" + result.format }), removed: result.removed, note: result.removed.length ? "" : "No metadata found. The file is unchanged." };
    // Other formats (GIF, AVIF, HEIC, BMP…): drawing the pixels to a new file leaves all metadata behind.
    const bitmap = await openBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error();
    return { id, file, blob, removed: [], note: "Saved as a new PNG, which contains no metadata." + (/gif$/i.test(file.name) ? " Animation is not kept." : "") };
  } catch { return { id, file, blob: null, removed: [], note: "", error: "This file could not be cleaned." }; }
}
const cleanName = (item: Cleaned) => (item.file.name.replace(/\.[^.]+$/, "") || "image") + "-clean." + (item.blob?.type === "image/jpeg" ? "jpg" : item.blob?.type.split("/")[1] ?? "png");
let nextId = 1;

/** What a photo's metadata says about its owner, for the EXIF Viewer's privacy summary. */
function privacyFindings(report: Report) {
  const rows = report.sections.flatMap((section) => section.rows);
  const find = (pattern: RegExp) => rows.find(([label, value]) => pattern.test(label.replace(/[\s_/-]/g, "")) && String(value).trim());
  const findings: [string, string][] = [];
  if (report.gps) findings.push(["Where it was taken", `${report.gps.latitude.toFixed(5)}, ${report.gps.longitude.toFixed(5)}`]);
  const make = find(/^make$/i), model = find(/^model$/i);
  if (make || model) findings.push(["Camera or phone", [make?.[1], model?.[1]].filter(Boolean).join(" ")]);
  const serial = find(/serial/i); if (serial) findings.push(["Device serial number", String(serial[1])]);
  const date = find(/datetimeoriginal|createdate|datecreated/i); if (date) findings.push(["When it was taken", String(date[1])]);
  const person = find(/^(artist|author|creator|byline|copyright|ownername|cameraownername)$/i); if (person) findings.push(["Name of a person", String(person[1])]);
  const software = find(/^(software|creatortool|processingsoftware)$/i); if (software) findings.push(["Editing software", String(software[1])]);
  if (rows.some(([label]) => /thumbnail/i.test(label))) findings.push(["Hidden preview image", "A small copy of the photo, which can show the original before cropping"]);
  return findings;
}

export function ImageMetaTool({ tool }: { tool: Extract<Tool, { kind: "image-meta" }> }) {
  const slug = tool.slug as Slug;
  const viewer = slug === "image-metadata" || slug === "exif-viewer";
  const [report, setReport] = useState<Report | null>(null);
  const [items, setItems] = useState<Cleaned[]>([]);
  const [options, setOptions] = useState({ keepOrientation: true, keepColorProfile: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug, accept: "image/*,.heic,.heif", allows: isImageFile, multiple: !viewer, disabled: busy, onFiles: (files) => {
    setError(""); setBusy(true);
    if (viewer) void inspect(files[0]).then((next) => setReport((current) => { if (current) URL.revokeObjectURL(current.url); return next; })).finally(() => setBusy(false));
    else void Promise.all(files.map((file) => clean(file, options, nextId++))).then((added) => setItems((current) => [...current, ...added])).finally(() => setBusy(false));
  } });
  const reportUrl = report?.url;
  useEffect(() => () => { if (reportUrl) URL.revokeObjectURL(reportUrl); }, [reportUrl]);
  const rerun = async (next: typeof options) => {
    setOptions(next); setBusy(true);
    setItems(await Promise.all(items.map((item) => clean(item.file, next, item.id))));
    setBusy(false);
  };

  if (viewer ? !report : !items.length) return <>
    <FileDrop tool={tool} intake={intake} action={viewer ? "Choose image" : "Choose images"} title={viewer ? "Drop a photo to see its metadata" : "Drop photos to remove their metadata"}
      formats={viewer ? "Camera, settings, date, GPS location, software, and every EXIF, XMP, and IPTC field." : "Removes location, camera, and date details without re-compressing JPEG, PNG, or WebP."} />
    {busy && <p role="status" className={subtle + " mt-3 inline-flex items-center gap-2"}><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading…</p>}
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  if (viewer && report) {
    const removeAndSave = async () => {
      const item = await clean(report.file, options, 0);
      if (item.blob) downloadBlob(item.blob, cleanName(item)); else setError(item.error ?? "");
    };
    const hasMetadata = report.sections.some((section) => !["Color profile (ICC)", "JFIF", "PNG header"].includes(section.title));
    return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
      {intake.input}
      <div className="grid min-w-0 gap-3 lg:sticky lg:top-4">
        <Panel>
          <PanelHeader title={<span className="[overflow-wrap:anywhere]">{report.file.name}</span>}><button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button></PanelHeader>
          <div className="checkerboard grid place-items-center p-3"><Image src={report.url} alt={report.file.name} width={320} height={240} unoptimized className="h-auto max-h-64 w-auto max-w-full" /></div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t border-line p-4 text-sm">
            {report.summary.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted">{label}</dt><dd className="font-semibold [overflow-wrap:anywhere]">{value}</dd></div>)}
          </dl>
        </Panel>
        {slug === "exif-viewer" && (() => { const findings = privacyFindings(report); return <Panel>
          <PanelHeader title={findings.length ? `What this photo reveals · ${findings.length}` : "What this photo reveals"} />
          {findings.length ? <dl className="grid gap-2 p-4 text-sm">{findings.map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="text-muted [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
            : <p className="p-4 text-sm text-muted">Nothing personal: no location, device, date, or owner details.</p>}
        </Panel>; })()}
        {report.gps ? <Alert><p className="flex items-start gap-2"><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span><strong>This photo contains its GPS location</strong> ({report.gps.latitude.toFixed(5)}, {report.gps.longitude.toFixed(5)}). Anyone you send it to can see where it was taken.</span></p>
          <a className={cx(linkButton, "mt-1")} href={`https://www.openstreetmap.org/?mlat=${report.gps.latitude}&mlon=${report.gps.longitude}#map=15/${report.gps.latitude}/${report.gps.longitude}`} target="_blank" rel="noreferrer noopener"><MapPin aria-hidden="true" />Show on OpenStreetMap (opens a website)</a></Alert>
          : <Alert tone="success"><span className="inline-flex items-center gap-2"><ShieldCheck className="size-4 text-success" aria-hidden="true" />No GPS location found.</span></Alert>}
        <button type="button" className={button(hasMetadata ? "primary" : "secondary")} onClick={() => { void removeAndSave(); }}><Download aria-hidden="true" />Remove metadata and download</button>
        {error && <Alert>{error}</Alert>}
      </div>
      <div className="grid min-w-0 gap-3">
        {report.error && <Alert>{report.error}</Alert>}
        {!report.sections.length && !report.error && <Panel><p className="p-5 text-sm text-muted">This image has no EXIF, XMP, or IPTC metadata.</p></Panel>}
        {report.sections.map((section) => <Panel key={section.title}>
          <PanelHeader title={section.title + " · " + section.rows.length} />
          {section.rows.length === 1 && section.rows[0][0] === "Raw XML" ? <pre {...scrollRegion("Raw metadata")} className="max-h-80 overflow-auto p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{section.rows[0][1]}</pre>
            : <dl className="grid grid-cols-[minmax(8rem,auto)_minmax(0,1fr)] gap-x-4 text-sm">
              {section.rows.map(([label, value], index) => <div key={label + index} className="contents [&>*]:border-t [&>*]:border-line [&>*]:px-4 [&>*]:py-2">
                <dt className="text-muted">{label}</dt><dd className="[overflow-wrap:anywhere]">{value}</dd>
              </div>)}
            </dl>}
        </Panel>)}
      </div>
    </div>;
  }

  const ready = items.filter((item) => item.blob);
  const saved = items.reduce((sum, item) => sum + item.removed.reduce((total, entry) => total + entry.bytes, 0), 0);
  const saveAll = async () => {
    if (ready.length === 1) downloadBlob(ready[0].blob!, cleanName(ready[0]));
    else await downloadZip(ready.map((item) => ({ name: cleanName(item), data: item.blob! })), "clean-images.zip");
  };
  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    {intake.input}
    <Panel>
      <PanelHeader title={items.length + (items.length === 1 ? " image" : " images")}>
        <button type="button" className={linkButton} onClick={intake.pick}><ImagePlus aria-hidden="true" />Add</button>
        <button type="button" className={linkButton} onClick={() => setItems([])}><X aria-hidden="true" />Clear</button>
      </PanelHeader>
      <ul className="divide-y divide-line">
        {items.map((item) => <li key={item.id} className="grid gap-1 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3"><strong className="[overflow-wrap:anywhere]">{item.file.name}</strong>
            <span className="text-muted tabular-nums">{formatBytes(item.file.size)}{item.blob && " → " + formatBytes(item.blob.size)}</span></div>
          {item.error ? <span className="text-danger">{item.error}</span> : item.removed.length ? <span className="text-muted">Removed: {item.removed.map((entry) => entry.name + " (" + formatBytes(entry.bytes) + ")").join(", ")}</span> : <span className="text-muted">{item.note}</span>}
        </li>)}
      </ul>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Options" />
      <div className="grid gap-3 p-4">
        <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={options.keepOrientation} disabled={busy} onChange={(event) => { void rerun({ ...options, keepOrientation: event.target.checked }); }} />
          <span>Keep orientation<span className="block text-muted">So photos stay upright. Only the rotation flag is kept; nothing personal.</span></span></label>
        <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={options.keepColorProfile} disabled={busy} onChange={(event) => { void rerun({ ...options, keepColorProfile: event.target.checked }); }} />
          <span>Keep color profile<span className="block text-muted">Keeps colors accurate. A profile holds no personal details.</span></span></label>
        <p className={subtle} role="status">{busy ? "Working…" : saved > 0 ? formatBytes(saved) + " of metadata removed in total." : "Nothing to remove."} JPEG, PNG, and WebP are not re-compressed, so quality is unchanged.</p>
        <button type="button" className={button("primary")} disabled={busy || !ready.length} onClick={() => { void saveAll(); }}>{ready.length > 1 ? <FileArchive aria-hidden="true" /> : <Download aria-hidden="true" />}{ready.length > 1 ? "Download " + ready.length + " images (ZIP)" : "Download"}</button>
      </div>
    </Panel>
  </div>;
}
