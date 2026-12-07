"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, CameraOff, CheckCircle2, Copy, Download, ExternalLink, ImagePlus, LoaderCircle, Printer, TriangleAlert, X } from "lucide-react";
import jsQR from "jsqr";
import type { Tool } from "@/lib/tools";
import { contrast, qrMatrix, qrPayload, qrSvg, vcardPayload, wifiPayload } from "@/lib/utilities/codes";
import type { Contact, Ecc, QrKind } from "@/lib/utilities/codes";
import { Alert, ColorField, Field, Panel, PanelHeader, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton, useCopiedFlag } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob, downloadText } from "./workspace-panels";

const kinds: [QrKind, string][] = [["url", "Link"], ["text", "Text"], ["email", "Email"], ["phone", "Phone"], ["sms", "SMS"], ["geo", "Location"]];
const emptyContact: Contact = { first: "Ana", last: "Silva", org: "Acme Studio", title: "Designer", phone: "", mobile: "+1 555 010 0199", email: "ana@example.com", url: "https://example.com", street: "", city: "", region: "", postcode: "", country: "", note: "" };

/** Renders an SVG string to a canvas at the given pixel size. */
async function svgToCanvas(svg: string, size: number) {
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.drawImage(image, 0, 0, size, size);
  return canvas;
}
const canvasBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG failed")), "image/png"));

export function QrTool({ tool }: { tool: Tool }) {
  const preset = tool.slug === "wifi-qr" ? "wifi" : tool.slug === "vcard-qr" ? "vcard" : "general";
  const [kind, setKind] = useState<QrKind>("url");
  const [fields, setFields] = useState<Record<string, string>>({ url: "https://example.com", text: "Hello from Svakit", email: "", subject: "", body: "", phone: "", message: "", lat: "", lng: "" });
  const [wifi, setWifi] = useState({ ssid: "Home Wi-Fi", password: "", security: "WPA" as "WPA" | "WEP" | "nopass", hidden: false });
  const [contact, setContact] = useState<Contact>(emptyContact);
  const [ecc, setEcc] = useState<Ecc>("M");
  const [fg, setFg] = useState("#111111");
  const [bg, setBg] = useState("#ffffff");
  const [rounded, setRounded] = useState(false);
  const [margin, setMargin] = useState(4);
  const [logo, setLogo] = useState<string | null>(null);
  const [scan, setScan] = useState<"checking" | "ok" | "fail" | null>(null);
  const [copied, markCopied] = useCopiedFlag(1500);
  const logoInput = useRef<HTMLInputElement>(null);

  const payload = preset === "wifi" ? (wifi.ssid ? wifiPayload(wifi) : "") : preset === "vcard" ? vcardPayload(contact) : qrPayload(kind, fields);
  const effectiveEcc: Ecc = logo ? "H" : ecc; // a logo covers modules, so use the highest error correction
  const built = useMemo(() => {
    if (!payload) return null;
    try {
      const matrix = qrMatrix(payload, effectiveEcc);
      return { matrix, svg: qrSvg(matrix, { fg, bg: bg, margin, rounded }, logo ? { href: logo, scale: 0.22 } : undefined) };
    } catch (cause) { return { error: cause instanceof Error && /too big/.test(cause.message) ? "That’s too much text for one QR code. Shorten it or lower the error correction." : "This text can’t be encoded." }; }
  }, [payload, effectiveEcc, fg, bg, margin, rounded, logo]);
  const svg = built && "svg" in built ? built.svg ?? null : null;
  const matrix = built && "matrix" in built ? built.matrix ?? null : null;

  // Check that the code really scans: render it and decode it with a QR reader.
  useEffect(() => {
    if (!svg) return;
    let alive = true;
    const timer = setTimeout(() => {
      setScan("checking");
      void svgToCanvas(svg, 600).then((canvas) => {
        const context = canvas.getContext("2d")!;
        if (bg === "transparent") { context.globalCompositeOperation = "destination-over"; context.fillStyle = "#fff"; context.fillRect(0, 0, 600, 600); }
        const data = context.getImageData(0, 0, 600, 600);
        const result = jsQR(data.data, 600, 600, { inversionAttempts: "attemptBoth" });
        if (alive) setScan(result?.data === payload ? "ok" : "fail");
      }).catch(() => { if (alive) setScan("fail"); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [svg, payload, bg]);

  const ratio = bg === "transparent" ? 21 : contrast(fg, bg);
  const name = preset === "wifi" ? "wifi-qr" : preset === "vcard" ? "contact-qr" : "qr-code";
  const downloadPng = async (size: number) => { if (svg) downloadBlob(await canvasBlob(await svgToCanvas(svg, size)), `${name}-${size}.png`); };
  const copyImage = async () => {
    if (!svg) return;
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": svgToCanvas(svg, 1024).then(canvasBlob) })]); markCopied(); } catch { /* Clipboard images unsupported */ }
  };
  const printCard = () => {
    if (!svg) return;
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    document.body.append(frame);
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    frame.srcdoc = `<!doctype html><title>Wi-Fi</title><style>body{font:16px system-ui;display:grid;place-items:center;margin:2cm}.card{border:2px solid #111;border-radius:16px;padding:24px;text-align:center;width:9cm}svg{width:6cm;height:6cm}h1{font-size:22px;margin:0 0 4px}p{margin:4px 0}</style><div class="card"><h1>Wi-Fi</h1><p>Scan with your phone camera to join</p>${svg}<p><strong>Network:</strong> ${esc(wifi.ssid)}</p>${wifi.security !== "nopass" ? `<p><strong>Password:</strong> ${esc(wifi.password)}</p>` : ""}</div>`;
    frame.onload = () => {
      const view = frame.contentWindow!;
      // The frame is removed once its print dialog closes (print events fire on the printed window).
      view.addEventListener("afterprint", () => frame.remove(), { once: true });
      view.print();
    };
  };

  const text = (key: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <Field label={label}><input type="text" value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} {...props} /></Field>;
  const contactField = (key: keyof Contact, label: string, type = "text") =>
    <Field label={label}><input type={type} value={contact[key]} onChange={(event) => setContact({ ...contact, [key]: event.target.value })} /></Field>;

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <Panel>
        <PanelHeader title={preset === "wifi" ? "Network" : preset === "vcard" ? "Contact" : "Content"} />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
          {preset === "general" && <>
            <div role="group" aria-label="QR content" className="flex flex-wrap gap-1 rounded-xl bg-surface-2 p-1">
              {kinds.map(([id, label]) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}
                className={cx("min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold", kind === id ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}>{label}</button>)}
            </div>
            {kind === "url" && text("url", "Web address", { inputMode: "url", placeholder: "https://example.com" })}
            {kind === "text" && <Field label="Text"><textarea rows={4} value={fields.text} onChange={(event) => setFields({ ...fields, text: event.target.value })} /></Field>}
            {kind === "email" && <>{text("email", "Email address", { type: "email" })}{text("subject", "Subject (optional)")}<Field label="Message (optional)"><textarea rows={3} value={fields.body} onChange={(event) => setFields({ ...fields, body: event.target.value })} /></Field></>}
            {kind === "phone" && text("phone", "Phone number", { type: "tel", placeholder: "+1 555 010 0199" })}
            {kind === "sms" && <>{text("phone", "Phone number", { type: "tel" })}<Field label="Message"><textarea rows={3} value={fields.message} onChange={(event) => setFields({ ...fields, message: event.target.value })} /></Field></>}
            {kind === "geo" && <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">{text("lat", "Latitude", { inputMode: "decimal", placeholder: "38.7223" })}{text("lng", "Longitude", { inputMode: "decimal", placeholder: "-9.1393" })}</div>}
          </>}
          {preset === "wifi" && <>
            <Field label="Network name (SSID)"><input type="text" value={wifi.ssid} onChange={(event) => setWifi({ ...wifi, ssid: event.target.value })} /></Field>
            <Segmented label="Security" value={wifi.security} options={[["WPA", "WPA / WPA2 / WPA3"], ["WEP", "WEP"], ["nopass", "None"]]} onChange={(security) => setWifi({ ...wifi, security })} />
            {wifi.security !== "nopass" && <Field label="Password"><input type="text" value={wifi.password} autoComplete="off" spellCheck={false} onChange={(event) => setWifi({ ...wifi, password: event.target.value })} /></Field>}
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={wifi.hidden} onChange={(event) => setWifi({ ...wifi, hidden: event.target.checked })} />Hidden network</label>
            <p className={subtle}>Phones join the network when they scan this, no typing needed. The password stays on this device.</p>
          </>}
          {preset === "vcard" && <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {contactField("first", "First name")}{contactField("last", "Last name")}{contactField("org", "Company")}{contactField("title", "Job title")}
            {contactField("mobile", "Mobile", "tel")}{contactField("phone", "Work phone", "tel")}{contactField("email", "Email", "email")}{contactField("url", "Website", "url")}
            {contactField("street", "Street")}{contactField("city", "City")}{contactField("region", "State / region")}{contactField("postcode", "Postal code")}{contactField("country", "Country")}
            <div className="sm:col-span-2"><Field label="Note"><textarea rows={2} value={contact.note} onChange={(event) => setContact({ ...contact, note: event.target.value })} /></Field></div>
          </div>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Style" />
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 p-4 sm:grid-cols-2">
          <ColorField label="Dots" value={fg} onChange={setFg} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            {bg === "transparent" ? <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 text-sm font-semibold"><span>Background</span><p className="min-h-11 content-center text-sm font-normal text-muted">Transparent</p></div> : <ColorField label="Background" value={bg} onChange={setBg} />}
            <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={bg === "transparent"} onChange={(event) => setBg(event.target.checked ? "transparent" : "#ffffff")} />Transparent background</label>
          </div>
          <Field label="Error correction" hint={logo ? "High, because of the logo." : "Higher survives more damage but makes a denser code."}>
            <select value={effectiveEcc} disabled={Boolean(logo)} onChange={(event) => setEcc(event.target.value as Ecc)}><option value="L">Low (7%)</option><option value="M">Medium (15%)</option><option value="Q">Quartile (25%)</option><option value="H">High (30%)</option></select>
          </Field>
          <Field label="Quiet zone (border)"><select value={margin} onChange={(event) => setMargin(Number(event.target.value))}><option value={4}>Standard (4 modules)</option><option value={2}>Small (2)</option><option value={1}>Minimal (1)</option><option value={0}>None</option></select></Field>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={rounded} onChange={(event) => setRounded(event.target.checked)} />Round dots</label>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={logoInput} type="file" accept="image/*" hidden onChange={(event) => {
              const file = event.target.files?.[0]; event.target.value = "";
              if (!file) return;
              const reader = new FileReader(); reader.onload = () => setLogo(String(reader.result)); reader.readAsDataURL(file);
            }} />
            <button type="button" className={button("secondary")} onClick={() => logoInput.current?.click()}><ImagePlus aria-hidden="true" />{logo ? "Change logo" : "Add a logo"}</button>
            {logo && <button type="button" className={linkButton} onClick={() => setLogo(null)}><X aria-hidden="true" />Remove</button>}
          </div>
        </div>
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="QR code" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        {built && "error" in built && <Alert>{built.error}</Alert>}
        {!payload && <p className={subtle}>{preset === "wifi" ? "Enter the network name." : "Fill in the content to make a QR code."}</p>}
        {svg && <>
          {/* Our own SVG markup: no user text is embedded in it. */}
          <div className={cx("mx-auto w-full max-w-80 overflow-clip rounded-xl border border-line", bg === "transparent" && "checkerboard")} role="img" aria-label={"QR code for " + payload.slice(0, 80)} dangerouslySetInnerHTML={{ __html: svg }} />
          <p role="status" className={cx("flex items-center justify-center gap-2 text-sm font-semibold", scan === "ok" ? "text-success" : scan === "fail" ? "text-danger" : "text-muted")}>
            {scan === "ok" ? <><CheckCircle2 className="size-4" aria-hidden="true" />Tested: scans correctly</> : scan === "fail" ? <><TriangleAlert className="size-4" aria-hidden="true" />This code doesn’t scan reliably. Raise the contrast, use a smaller logo, or keep the quiet zone.</> : <><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Testing the code…</>}
          </p>
          {ratio < 3 && <Alert>The colors are too similar ({ratio.toFixed(1)}:1). Many phones need strong contrast to scan.</Alert>}
          {bg !== "transparent" && contrast(fg, "#000000") > contrast(bg, "#000000") && <p className={subtle}>Light dots on a dark background don’t scan in some older apps.</p>}
          {matrix && <p className={cx(subtle, "text-center")}>Version {matrix.version} · {matrix.size}×{matrix.size} modules · {payload.length} characters</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={button("primary")} onClick={() => { void downloadPng(1024); }}><Download aria-hidden="true" />PNG</button>
            <button type="button" className={button("secondary")} onClick={() => downloadText(svg, "image/svg+xml", name + ".svg")}><Download aria-hidden="true" />SVG</button>
            <button type="button" className={button("secondary")} title="2048 × 2048 pixels, for printing" onClick={() => { void downloadPng(2048); }}><Download aria-hidden="true" />Large PNG</button>
            <button type="button" className={button("secondary")} onClick={() => { void copyImage(); }}><Copy aria-hidden="true" />{copied ? "Copied" : "Copy image"}</button>
            {preset === "wifi" && <button type="button" className={button("secondary", "col-span-2")} onClick={printCard}><Printer aria-hidden="true" />Print a Wi-Fi card</button>}
          </div>
          <details className="text-sm"><summary className="cursor-pointer font-semibold">Encoded text</summary><pre {...scrollRegion("Encoded text")} className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface-2 p-2 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{payload}</pre></details>
        </>}
      </div>
    </Panel>
  </div>;
}

// --- Scanner ---

type Scan = { text: string; format: string };
const isImage = (file: File) => file.type.startsWith("image/");

function describe(text: string) {
  if (/^WIFI:/i.test(text)) {
    const field = (key: string) => text.match(new RegExp(`[:;]${key}:((?:\\\\.|[^;])*)`, "i"))?.[1]?.replace(/\\(.)/g, "$1") ?? "";
    return { kind: "Wi-Fi network", rows: [["Network", field("S")], ["Password", field("P") || "None"], ["Security", field("T") || "None"]] as [string, string][] };
  }
  if (/^BEGIN:VCARD/i.test(text)) {
    const get = (key: string) => text.match(new RegExp(`^${key}[^:\\n]*:(.*)$`, "im"))?.[1]?.replace(/\\([,;\\])/g, "$1").trim() ?? "";
    return { kind: "Contact card", rows: ([["Name", get("FN")], ["Company", get("ORG")], ["Phone", get("TEL")], ["Email", get("EMAIL")], ["Website", get("URL")]] as [string, string][]).filter(([, v]) => v) };
  }
  if (/^https?:\/\//i.test(text)) return { kind: "Link", rows: [["Address", text]] as [string, string][], url: text };
  if (/^mailto:/i.test(text)) return { kind: "Email", rows: [["To", text.slice(7).split("?")[0]]] as [string, string][] };
  if (/^tel:/i.test(text)) return { kind: "Phone number", rows: [["Number", text.slice(4)]] as [string, string][] };
  if (/^SMSTO:/i.test(text)) { const [, phone, message] = text.split(":"); return { kind: "Text message", rows: [["To", phone], ["Message", message ?? ""]] as [string, string][] }; }
  return { kind: "Text", rows: [] as [string, string][] };
}

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string; format: string }[]> };
function nativeDetector(): Detector | null {
  const Ctor = (globalThis as unknown as { BarcodeDetector?: new (o?: { formats: string[] }) => Detector }).BarcodeDetector;
  try { return Ctor ? new Ctor() : null; } catch { return null; }
}

async function decodeCanvas(canvas: HTMLCanvasElement): Promise<Scan | null> {
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  const qr = jsQR(data.data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" });
  if (qr?.data) return { text: qr.data, format: "QR code" };
  // The browser's own detector also reads 1D barcodes where it exists (Chrome on Android and macOS).
  const native = nativeDetector();
  if (native) {
    const [found] = await native.detect(canvas).catch(() => []);
    if (found) return { text: found.rawValue, format: found.format.replace(/_/g, "-").toUpperCase() };
  }
  return null;
}

export function QrScannerTool({ tool }: { tool: Tool }) {
  const [result, setResult] = useState<Scan | null>(null);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*", allows: isImage, onFiles: ([file]) => { void readImage(file); } });

  const stop = () => { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; setCamera(false); };
  useEffect(() => () => stream.current?.getTracks().forEach((track) => track.stop()), []);

  async function readImage(file: File) {
    stop(); setBusy(true); setError(""); setResult(null);
    try {
      const bitmap = await createImageBitmap(file);
      // Try the full image, then a smaller copy (jsQR finds big codes more easily when scaled down).
      for (const scale of [1, 0.5, 0.25]) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)) * scale));
        canvas.height = Math.max(1, Math.round(canvas.width * bitmap.height / bitmap.width));
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const found = await decodeCanvas(canvas);
        if (found) { setResult(found); return; }
      }
      setError("No QR code found in this image. Try a sharper, closer, or better-lit photo.");
    } catch { setError("This image couldn’t be opened."); }
    finally { setBusy(false); }
  }

  const start = async () => {
    setError(""); setResult(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      setCamera(true);
      const element = video.current!;
      element.srcObject = stream.current;
      await element.play();
      const canvas = document.createElement("canvas");
      const tick = async () => {
        if (!stream.current) return;
        if (element.videoWidth) {
          canvas.width = element.videoWidth; canvas.height = element.videoHeight;
          canvas.getContext("2d", { willReadFrequently: true })!.drawImage(element, 0, 0);
          const found = await decodeCanvas(canvas);
          if (found) { setResult(found); stop(); navigator.vibrate?.(80); return; }
        }
        setTimeout(() => { requestAnimationFrame(() => { void tick(); }); }, 120);
      };
      void tick();
    } catch (cause) {
      stop();
      setError(cause instanceof DOMException && cause.name === "NotAllowedError" ? "Camera access was blocked. Allow it in the address bar, or upload a photo instead." : "No camera is available. Upload a photo or screenshot of the code instead.");
    }
  };

  const info = result ? describe(result.text) : null;
  return <div {...intake.dropTarget} className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    {intake.input}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <Panel>
        <PanelHeader title="Scan" />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          <div className={cx("relative overflow-clip rounded-xl bg-stage", camera ? "block" : "hidden")}>
            <video ref={video} playsInline muted className="block aspect-[4/3] w-full object-cover" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80 shadow-[0_0_0_100vmax_rgba(0,0,0,0.35)]" />
          </div>
          <div className="flex flex-wrap gap-2">
            {camera ? <button type="button" className={button("secondary")} onClick={stop}><CameraOff aria-hidden="true" />Stop camera</button>
              : <button type="button" className={button("primary")} onClick={() => { void start(); }}><Camera aria-hidden="true" />Use camera</button>}
            {(camera || result) && <button type="button" className={button("secondary")} onClick={intake.pick}><ImagePlus aria-hidden="true" />Upload image</button>}
          </div>
          {camera && <p role="status" className={subtle}>Point the camera at a QR code. It scans automatically.</p>}
          {busy && <p role="status" className={subtle + " inline-flex items-center gap-2"}><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Looking for a code…</p>}
          {error && <Alert>{error}</Alert>}
        </div>
      </Panel>
      {!camera && !result && <FileDrop tool={tool} intake={intake} action="Choose image" title="Or drop a photo or screenshot" formats="PNG, JPEG, WebP, or paste with Ctrl+V. Images are read on this device." />}
    </div>
    <Panel>
      <PanelHeader title={info ? info.kind : "Result"}>{result && <CopyButton text={result.text} />}</PanelHeader>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4" aria-live="polite">
        {!result && <p className={subtle}>The scanned content appears here.</p>}
        {result && info && <>
          {info.rows.length > 0 && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">{info.rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted">{label}</dt><dd className="font-semibold [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>}
          <pre {...scrollRegion("Decoded text")} className="max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{result.text}</pre>
          <p className={subtle}>{result.format}</p>
          {"url" in info && info.url && <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <a className={button("secondary")} href={info.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />Open {new URL(info.url).hostname}</a>
            <p className={subtle}>Check the address before opening it. QR codes can hide misleading links.</p>
          </div>}
          <button type="button" className={linkButton} onClick={() => setResult(null)}>Scan another</button>
        </>}
      </div>
    </Panel>
  </div>;
}
