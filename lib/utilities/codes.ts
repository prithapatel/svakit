// QR payloads (Wi-Fi, vCard, links), QR rendering to SVG, and 1D barcodes via bwip-js.
import QRCode from "qrcode";

export type Ecc = "L" | "M" | "Q" | "H";

/** Wi-Fi network string read by phone cameras. Special characters are escaped with a backslash. */
export function wifiPayload(options: { ssid: string; password: string; security: "WPA" | "WEP" | "nopass"; hidden: boolean }) {
  const esc = (value: string) => value.replace(/([\\;,:"])/g, "\\$1");
  const parts = [`T:${options.security}`, `S:${esc(options.ssid)}`];
  if (options.security !== "nopass") parts.push(`P:${esc(options.password)}`);
  if (options.hidden) parts.push("H:true");
  return `WIFI:${parts.join(";")};;`;
}

export type Contact = { first: string; last: string; org: string; title: string; phone: string; mobile: string; email: string; url: string; street: string; city: string; region: string; postcode: string; country: string; note: string };

/** vCard 3.0, the version every phone contact app reads. */
export function vcardPayload(c: Contact) {
  const esc = (value: string) => value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${esc(c.last)};${esc(c.first)};;;`, `FN:${esc([c.first, c.last].filter(Boolean).join(" ") || c.org)}`];
  if (c.org) lines.push(`ORG:${esc(c.org)}`);
  if (c.title) lines.push(`TITLE:${esc(c.title)}`);
  if (c.phone) lines.push(`TEL;TYPE=WORK,VOICE:${c.phone.trim()}`);
  if (c.mobile) lines.push(`TEL;TYPE=CELL:${c.mobile.trim()}`);
  if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${c.email.trim()}`);
  if (c.url) lines.push(`URL:${c.url.trim()}`);
  if (c.street || c.city || c.region || c.postcode || c.country) lines.push(`ADR;TYPE=WORK:;;${esc(c.street)};${esc(c.city)};${esc(c.region)};${esc(c.postcode)};${esc(c.country)}`);
  if (c.note) lines.push(`NOTE:${esc(c.note)}`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

export type QrKind = "url" | "text" | "email" | "phone" | "sms" | "geo";
export function qrPayload(kind: QrKind, v: Record<string, string>) {
  switch (kind) {
    case "url": { const url = v.url.trim(); return /^[a-z][\w+.-]*:/i.test(url) ? url : url ? "https://" + url : ""; }
    case "email": {
      const query = [v.subject && "subject=" + encodeURIComponent(v.subject), v.body && "body=" + encodeURIComponent(v.body)].filter(Boolean).join("&");
      return v.email.trim() ? `mailto:${v.email.trim()}${query ? "?" + query : ""}` : "";
    }
    case "phone": return v.phone.trim() ? "tel:" + v.phone.replace(/[^\d+]/g, "") : "";
    case "sms": return v.phone.trim() ? `SMSTO:${v.phone.replace(/[^\d+]/g, "")}:${v.message}` : "";
    case "geo": return v.lat && v.lng ? `geo:${Number(v.lat)},${Number(v.lng)}` : "";
    default: return v.text;
  }
}

export function qrMatrix(text: string, ecc: Ecc) {
  const symbol = QRCode.create(text, { errorCorrectionLevel: ecc });
  const size = symbol.modules.size, data = symbol.modules.data;
  return { size, version: symbol.version, dark: (x: number, y: number) => data[y * size + x] === 1 };
}

export type QrStyle = { fg: string; bg: string; margin: number; rounded: boolean };

/** One SVG path for all dark modules; rounded dots keep the three finder squares solid so scanning stays reliable. */
export function qrSvg(matrix: ReturnType<typeof qrMatrix>, style: QrStyle, logo?: { href: string; scale: number }) {
  const { size, dark } = matrix, total = size + style.margin * 2;
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  // Leave a clear square behind the logo.
  const hole = logo ? Math.ceil(size * logo.scale / 2) * 2 + 1 : 0, h0 = (size - hole) / 2;
  const covered = (x: number, y: number) => logo && x >= h0 - 0.5 && x < h0 + hole - 0.5 && y >= h0 - 0.5 && y < h0 + hole - 0.5;
  let path = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!dark(x, y) || covered(x, y)) continue;
    const px = x + style.margin, py = y + style.margin;
    path += style.rounded && !finder(x, y) ? `M${px + 0.5} ${py}a.5 .5 0 1 0 .001 0z` : `M${px} ${py}h1v1h-1z`;
  }
  const bg = style.bg === "transparent" ? "" : `<rect width="${total}" height="${total}" fill="${style.bg}"/>`;
  const image = logo ? `<image href="${logo.href}" x="${style.margin + h0}" y="${style.margin + h0}" width="${hole - 1}" height="${hole - 1}" preserveAspectRatio="xMidYMid meet"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="${style.rounded ? "geometricPrecision" : "crispEdges"}">${bg}<path fill="${style.fg}" d="${path}"/>${image}</svg>`;
}

/** WCAG relative luminance contrast; scanners need dark modules on a light background. */
export function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// --- Barcodes ---

export const barcodeTypes = {
  code128: { name: "Code 128", hint: "Letters, digits, and symbols. The usual choice for labels and shipping.", example: "SVK-2026-0042" },
  ean13: { name: "EAN-13", hint: "12 or 13 digits. Retail products outside North America.", example: "590123412345" },
  upca: { name: "UPC-A", hint: "11 or 12 digits. Retail products in the US and Canada.", example: "03600029145" },
  ean8: { name: "EAN-8", hint: "7 or 8 digits. Small packages.", example: "9638507" },
  code39: { name: "Code 39", hint: "Uppercase letters, digits, and - . $ / + % space.", example: "SVK-42" },
  itf14: { name: "ITF-14", hint: "13 or 14 digits. Cartons and cases.", example: "1540014128876" },
  isbn: { name: "ISBN", hint: "An ISBN-13 like 978-1-86197-876-9.", example: "978-1-86197-876-9" },
} as const;
export type BarcodeType = keyof typeof barcodeTypes;

/** GS1 check digit (EAN, UPC, ITF-14): weights 3 and 1 from the right. */
export function gs1CheckDigit(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) sum += Number(digits[digits.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return String((10 - sum % 10) % 10);
}

const gs1Lengths: Partial<Record<BarcodeType, number>> = { ean13: 13, upca: 12, ean8: 8, itf14: 14 };

/** Checks the input and adds a missing check digit. Returns the text to encode or a friendly error. */
export function prepareBarcode(type: BarcodeType, raw: string): { text: string; note?: string } | { error: string } {
  const text = raw.trim();
  if (!text) return { error: "Enter the value to encode." };
  const full = gs1Lengths[type];
  if (full) {
    const digits = text.replace(/[\s-]/g, "");
    if (!/^\d+$/.test(digits)) return { error: `${barcodeTypes[type].name} uses digits only.` };
    if (digits.length === full - 1) { const check = gs1CheckDigit(digits); return { text: digits + check, note: `Check digit ${check} added.` }; }
    if (digits.length !== full) return { error: `${barcodeTypes[type].name} needs ${full - 1} digits (the check digit is added for you) or all ${full}.` };
    const expected = gs1CheckDigit(digits.slice(0, -1));
    if (digits.at(-1) !== expected) return { error: `The last digit should be ${expected}, the check digit for ${digits.slice(0, -1)}. A wrong check digit won’t scan.` };
    return { text: digits };
  }
  if (type === "code39") {
    const upper = text.toUpperCase();
    if (!/^[0-9A-Z\-. $/+%]+$/.test(upper)) return { error: "Code 39 supports only A–Z, 0–9, space, and - . $ / + %." };
    return { text: upper, note: upper !== text ? "Code 39 has no lowercase; letters were capitalized." : undefined };
  }
  if (type === "isbn") {
    const digits = text.replace(/[\s-]/g, "");
    if (!/^97[89]\d{10}$/.test(digits)) return { error: "Enter a 13-digit ISBN starting with 978 or 979." };
    if (gs1CheckDigit(digits.slice(0, 12)) !== digits[12]) return { error: `This ISBN’s last digit should be ${gs1CheckDigit(digits.slice(0, 12))}.` };
    return { text: `${digits.slice(0, 3)}-${digits.slice(3, 4)}-${digits.slice(4, 9)}-${digits.slice(9, 12)}-${digits[12]}` };
  }
  if ([...text].some((ch) => ch.charCodeAt(0) > 126)) return { error: "Code 128 supports plain ASCII letters, digits, and symbols." };
  return { text };
}

export async function barcodeSvg(type: BarcodeType, text: string, options: { showText: boolean; height: number; color: string; background: string }) {
  // The browser build has types and works in Node too; toSVG needs no canvas.
  const loaded = await import("bwip-js/browser");
  const bwip = (loaded as unknown as { default?: typeof loaded }).default ?? loaded;
  const svg = bwip.toSVG({
    bcid: type === "isbn" ? "isbn" : type, text, scale: 3, height: options.height, includetext: options.showText, textxalign: "center",
    barcolor: options.color.replace("#", ""), textcolor: options.color.replace("#", ""), backgroundcolor: options.background === "transparent" ? undefined : options.background.replace("#", ""),
    paddingwidth: 8, paddingheight: 6,
  });
  return svg;
}
