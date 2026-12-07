import type { PDFContext, PDFDict as Dict, PDFDocument, PDFObject, PDFRef as Ref } from "pdf-lib";

type Lib = typeof import("pdf-lib");

export type FontRow = { name: string; type: string; embedded: boolean; subset: boolean; encoding: string; pages: number[]; bytes: number };
export type AttachmentRow = { name: string; description: string; mime: string; size: number; modified: Date | null; data: Uint8Array | null; where: string };
export type ImageRow = { width: number; height: number; filter: string; space: string; bytes: number; pages: number[] };
export type SizeCategory = { key: "images" | "fonts" | "content" | "attachments" | "metadata" | "other" | "overhead"; label: string; bytes: number; count: number };
export type ColorUse = { model: string; pages: number[] };
export type PdfAnalysis = {
  fonts: FontRow[];
  attachments: AttachmentRow[];
  images: ImageRow[];
  imageSpaces: { space: string; count: number }[];
  contentColors: ColorUse[];
  size: { total: number; categories: SizeCategory[] };
};

const unescapeName = (text: string) => text.replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** Opens a PDF for read-only inspection; protected files still expose their structure. */
export async function openForInspection(bytes: ArrayBuffer | Uint8Array) {
  const { PDFDocument } = await import("pdf-lib");
  try { return await PDFDocument.load(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false }); }
  catch { throw new Error("This file could not be opened as a PDF. Try another copy."); }
}

/** Describes a color space object, such as "DeviceRGB", "ICCBased (CMYK)", or "Separation (PANTONE 185 C)". */
export function describeColorSpace(lib: Lib, context: PDFContext, value: PDFObject | undefined, depth = 0): string {
  const { PDFName, PDFArray, PDFRef, PDFRawStream, PDFDict, PDFNumber } = lib;
  const object = value instanceof PDFRef ? context.lookup(value) : value;
  if (!object || depth > 4) return "Unknown";
  if (object instanceof PDFName) {
    const name = object.decodeText();
    return name === "CalRGB" ? "DeviceRGB" : name === "CalGray" ? "DeviceGray" : name;
  }
  if (!(object instanceof PDFArray) || object.size() === 0) return "Unknown";
  const family = object.lookup(0);
  const kind = family instanceof PDFName ? family.decodeText() : "Unknown";
  if (kind === "ICCBased") {
    const stream = object.lookup(1);
    const dict = stream instanceof PDFRawStream ? stream.dict : stream instanceof PDFDict ? stream : undefined;
    const components = dict?.lookup(PDFName.of("N"));
    const n = components instanceof PDFNumber ? components.asNumber() : 0;
    return "ICCBased (" + (n === 4 ? "CMYK" : n === 1 ? "Gray" : n === 3 ? "RGB" : n + " channels") + ")";
  }
  if (kind === "Indexed") return "Indexed (" + describeColorSpace(lib, context, object.get(1), depth + 1) + ")";
  if (kind === "Separation") {
    const colorant = object.lookup(1);
    return "Separation (" + (colorant instanceof PDFName ? unescapeName(colorant.decodeText()) : "spot") + ")";
  }
  if (kind === "DeviceN") {
    const names = object.lookup(1);
    return "DeviceN (" + (names instanceof PDFArray ? names.asArray().map((item) => item instanceof PDFName ? unescapeName(item.decodeText()) : "?").join(", ") : "spot") + ")";
  }
  if (kind === "CalRGB" || kind === "Lab" || kind === "CalGray" || kind === "Pattern") return kind === "CalRGB" ? "DeviceRGB" : kind === "CalGray" ? "DeviceGray" : kind;
  return kind;
}

/** The broad color model a color space prints in: RGB, CMYK, Gray, Spot, or Other. */
function colorModel(space: string) {
  if (/RGB|Lab/.test(space)) return "RGB";
  if (/CMYK/.test(space)) return "CMYK";
  if (/Gray/.test(space)) return "Gray";
  if (/^(Separation|DeviceN)/.test(space)) return "Spot";
  return "Other";
}

/** Removes strings and inline images from a content stream so operator names can be matched safely. */
export function stripContent(text: string) {
  return text
    .replace(/\bBI\b[\s\S]*?\bEI\b/g, " ")
    .replace(/\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)/g, " ")
    .replace(/<[0-9a-fA-F\s]*>/g, " ");
}

/** Color models set by the color operators in a content stream. Named spaces are resolved with `named`. */
export function colorOperators(text: string, named: (resource: string) => string) {
  const found = new Set<string>();
  const clean = stripContent(text);
  for (const match of clean.matchAll(/(?:\/([^\s/<>[\]()]+)\s+)?\b(rg|RG|k|K|g|G|cs|CS)\b(?![\w*'"])/g)) {
    const operator = match[2];
    if (operator === "rg" || operator === "RG") found.add("RGB");
    else if (operator === "k" || operator === "K") found.add("CMYK");
    else if (operator === "g" || operator === "G") found.add("Gray");
    else if (match[1]) {
      const resource = unescapeName(match[1]);
      found.add(["DeviceRGB", "DeviceCMYK", "DeviceGray", "Pattern"].includes(resource) ? colorModel(resource === "Pattern" ? "Other" : resource) : colorModel(named(resource)));
    }
  }
  return found;
}

const filterName = (lib: Lib, dict: Dict) => {
  const filter = dict.lookup(lib.PDFName.of("Filter"));
  if (filter instanceof lib.PDFName) return filter.decodeText();
  if (filter instanceof lib.PDFArray) return filter.asArray().map((item) => item instanceof lib.PDFName ? item.decodeText() : "?").join(" + ") || "None";
  return "None";
};

const numberOf = (lib: Lib, dict: Dict, key: string) => {
  const value = dict.lookup(lib.PDFName.of(key));
  return value instanceof lib.PDFNumber ? value.asNumber() : 0;
};

/** Decodes a stream's data, or returns null when its filter is an image codec this library can’t expand. */
export function decodeStream(lib: Lib, object: PDFObject | undefined) {
  if (!(object instanceof lib.PDFRawStream)) return null;
  try { return lib.decodePDFRawStream(object).decode(); } catch { return null; }
}

/** Collects fonts, images, attachments, colors, and a byte breakdown in one pass over the file. */
export async function analyzePdf(doc: PDFDocument, fileSize: number): Promise<PdfAnalysis> {
  const lib = await import("pdf-lib");
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFString, PDFHexString } = lib;
  const context = doc.context;
  const name = (value: string) => PDFName.of(value);
  const key = (ref: Ref) => ref.tag;
  const latin1 = new TextDecoder("latin1");

  // Which pages use each font and image, including through nested forms.
  const fontPages = new Map<string, Set<number>>();
  const imagePages = new Map<string, Set<number>>();
  const contentRefs = new Set<string>();
  const formRefs = new Set<string>();
  const colorPages = new Map<string, Set<number>>();
  const note = (map: Map<string, Set<number>>, id: string, page: number) => { if (!map.has(id)) map.set(id, new Set()); map.get(id)!.add(page); };

  const scanContent = (data: Uint8Array | null, resources: Dict | undefined, page: number) => {
    if (!data) return;
    const spaces = resources?.lookupMaybe(name("ColorSpace"), PDFDict);
    const named = (resource: string) => describeColorSpace(lib, context, spaces?.get(name(resource)));
    for (const model of colorOperators(latin1.decode(data), named)) note(colorPages, model, page);
  };

  const walk = (resources: Dict | undefined, page: number, seen: Set<string>, depth: number) => {
    if (!resources || depth > 12) return;
    const fonts = resources.lookupMaybe(name("Font"), PDFDict);
    if (fonts) for (const [, value] of fonts.entries()) if (value instanceof PDFRef) note(fontPages, key(value), page);
    const objects = resources.lookupMaybe(name("XObject"), PDFDict);
    if (!objects) return;
    for (const [, value] of objects.entries()) {
      if (!(value instanceof PDFRef)) continue;
      const object = context.lookup(value);
      if (!(object instanceof PDFRawStream)) continue;
      const subtype = object.dict.get(name("Subtype"));
      if (subtype === name("Image")) note(imagePages, key(value), page);
      else if (subtype === name("Form") && !seen.has(key(value))) {
        formRefs.add(key(value));
        const inner = object.dict.lookupMaybe(name("Resources"), PDFDict);
        scanContent(decodeStream(lib, object), inner ?? resources, page);
        walk(inner, page, new Set([...seen, key(value)]), depth + 1);
      }
    }
  };

  doc.getPages().forEach((page, index) => {
    const resources = page.node.Resources();
    const contents = page.node.get(name("Contents"));
    const refs = contents instanceof PDFRef ? [contents] : contents instanceof PDFArray ? contents.asArray().filter((item): item is Ref => item instanceof PDFRef) : [];
    if (contents instanceof PDFRef) {
      const target = context.lookup(contents);
      if (target instanceof PDFArray) refs.splice(0, 1, ...target.asArray().filter((item): item is Ref => item instanceof PDFRef));
    }
    for (const ref of refs) { contentRefs.add(key(ref)); scanContent(decodeStream(lib, context.lookup(ref)), resources, index + 1); }
    walk(resources, index + 1, new Set(), 0);
  });

  // Fonts, attachments, and the streams that hold their data.
  const fontFiles = new Map<string, number>();
  const fonts: FontRow[] = [];
  const softMasks = new Set<string>();
  const attachmentStreams = new Set<string>();
  const indirect = context.enumerateIndirectObjects();
  const pagesOf = (map: Map<string, Set<number>>, id: string) => [...(map.get(id) ?? [])].sort((a, b) => a - b);

  for (const [ref, object] of indirect) {
    const dict = object instanceof PDFDict ? object : object instanceof PDFRawStream ? object.dict : null;
    if (!dict) continue;
    const mask = dict.get(name("SMask"));
    if (mask instanceof PDFRef) softMasks.add(key(mask));
    if (dict.get(name("Type")) !== name("Font") || !(object instanceof PDFDict)) continue;
    const subtype = dict.get(name("Subtype"));
    const kind = subtype instanceof PDFName ? subtype.decodeText() : "Unknown";
    if (kind === "CIDFontType0" || kind === "CIDFontType2") continue; // Reported through their Type0 parent.
    let descriptorOwner: Dict = dict;
    let type = kind === "TrueType" ? "TrueType" : kind === "Type3" ? "Type 3" : kind === "MMType1" ? "Multiple Master" : kind;
    if (kind === "Type0") {
      const descendant = dict.lookupMaybe(name("DescendantFonts"), PDFArray)?.lookupMaybe(0, PDFDict);
      if (descendant) {
        descriptorOwner = descendant;
        const inner = descendant.get(name("Subtype"));
        type = inner === name("CIDFontType2") ? "TrueType (CID)" : "Type 1 / CFF (CID)";
      }
    }
    const descriptor = descriptorOwner.lookupMaybe(name("FontDescriptor"), PDFDict);
    let bytes = 0;
    let embedded = kind === "Type3";
    for (const fileKey of ["FontFile", "FontFile2", "FontFile3"]) {
      const file = descriptor?.get(name(fileKey));
      if (!(file instanceof PDFRef)) continue;
      embedded = true;
      const stream = context.lookup(file);
      if (stream instanceof PDFRawStream) { bytes = stream.contents.length; fontFiles.set(key(file), bytes); }
      if (fileKey === "FontFile3") {
        const sub = stream instanceof PDFRawStream ? stream.dict.get(name("Subtype")) : undefined;
        if (sub === name("OpenType")) type = "OpenType";
        else if (kind === "Type1") type = "Type 1 (CFF)";
      }
    }
    if (type === "Type1") type = "Type 1";
    const base = dict.get(name("BaseFont"));
    const rawName = base instanceof PDFName ? unescapeName(base.decodeText()) : kind === "Type3" ? "Type 3 font" : "Unnamed font";
    const encodingValue = dict.lookup(name("Encoding"));
    const encoding = encodingValue instanceof PDFName ? encodingValue.decodeText()
      : encodingValue instanceof PDFDict ? (() => { const baseEncoding = encodingValue.get(name("BaseEncoding")); return (baseEncoding instanceof PDFName ? baseEncoding.decodeText() + " + " : "") + "custom differences"; })()
      : encodingValue instanceof PDFRawStream ? "Embedded CMap" : "Built-in";
    fonts.push({ name: rawName.replace(/^[A-Z]{6}\+/, ""), type, embedded, subset: /^[A-Z]{6}\+/.test(rawName), encoding, pages: pagesOf(fontPages, key(ref)), bytes });
  }
  fonts.sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type));

  const attachments: AttachmentRow[] = [];
  const text = (value: PDFObject | undefined) => value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "";
  const readFileSpec = (spec: Dict | undefined, label: string, where: string) => {
    if (!spec) return;
    const files = spec.lookupMaybe(name("EF"), PDFDict);
    const streamRef = files?.get(name("UF")) ?? files?.get(name("F"));
    if (streamRef instanceof PDFRef) {
      if (attachmentStreams.has(key(streamRef))) return;
      attachmentStreams.add(key(streamRef));
    }
    const stream = streamRef ? context.lookup(streamRef) : undefined;
    const data = decodeStream(lib, stream);
    const streamDict = stream instanceof PDFRawStream ? stream.dict : undefined;
    const params = streamDict?.lookupMaybe(name("Params"), PDFDict);
    const subtype = streamDict?.get(name("Subtype"));
    const declared = params ? numberOf(lib, params, "Size") : 0;
    let modified: Date | null = null;
    const stamp = text(params?.lookup(name("ModDate")));
    const parts = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(stamp);
    if (parts) modified = new Date(Date.UTC(+parts[1], (+(parts[2] ?? 1)) - 1, +(parts[3] ?? 1), +(parts[4] ?? 0), +(parts[5] ?? 0), +(parts[6] ?? 0)));
    attachments.push({
      name: text(spec.lookup(name("UF"))) || text(spec.lookup(name("F"))) || label || "attachment",
      description: text(spec.lookup(name("Desc"))),
      mime: subtype instanceof PDFName ? unescapeName(subtype.decodeText()) : "",
      size: data?.length ?? declared,
      modified,
      data,
      where,
    });
  };
  const visitNames = (node: Dict | undefined, depth = 0) => {
    if (!node || depth > 32) return;
    const pairs = node.lookupMaybe(name("Names"), PDFArray);
    if (pairs) for (let index = 0; index + 1 < pairs.size(); index += 2) readFileSpec(pairs.lookupMaybe(index + 1, PDFDict), text(pairs.lookup(index)), "Document");
    const kids = node.lookupMaybe(name("Kids"), PDFArray);
    if (kids) for (let index = 0; index < kids.size(); index++) visitNames(kids.lookupMaybe(index, PDFDict), depth + 1);
  };
  visitNames(doc.catalog.lookupMaybe(name("Names"), PDFDict)?.lookupMaybe(name("EmbeddedFiles"), PDFDict));
  doc.getPages().forEach((page, index) => {
    const annotations = page.node.Annots();
    if (!annotations) return;
    for (let item = 0; item < annotations.size(); item++) {
      const annotation = annotations.lookupMaybe(item, PDFDict);
      if (annotation?.get(name("Subtype")) !== name("FileAttachment")) continue;
      const spec = annotation.lookup(name("FS"));
      readFileSpec(spec instanceof PDFDict ? spec : undefined, "", "Page " + (index + 1));
    }
  });

  // Byte breakdown. Stream sizes are exact; everything else (objects, cross-references, compression of small objects) is overhead.
  const totals: Record<SizeCategory["key"], { bytes: number; count: number }> = {
    images: { bytes: 0, count: 0 }, fonts: { bytes: 0, count: 0 }, content: { bytes: 0, count: 0 }, attachments: { bytes: 0, count: 0 },
    metadata: { bytes: 0, count: 0 }, other: { bytes: 0, count: 0 }, overhead: { bytes: 0, count: 0 },
  };
  const images: ImageRow[] = [];
  const spaceCounts = new Map<string, number>();
  let streamBytes = 0;
  for (const [ref, object] of indirect) {
    if (!(object instanceof PDFRawStream)) continue;
    const dict = object.dict;
    const type = dict.get(name("Type"));
    if (type === name("ObjStm") || type === name("XRef")) continue;
    const bytes = object.contents.length;
    const id = key(ref);
    streamBytes += bytes;
    let bucket: SizeCategory["key"] = "other";
    if (dict.get(name("Subtype")) === name("Image")) {
      bucket = "images";
      const imageMask = dict.get(name("ImageMask")) === lib.PDFBool.True;
      const filter = filterName(lib, dict);
      const declared = describeColorSpace(lib, context, dict.get(name("ColorSpace")));
      const space = softMasks.has(id) ? "Transparency mask" : imageMask ? "Stencil mask" : declared === "Unknown" && /JPX/.test(filter) ? "Set inside the JPEG 2000 data" : declared;
      const row = { width: numberOf(lib, dict, "Width"), height: numberOf(lib, dict, "Height"), filter, space, bytes, pages: pagesOf(imagePages, id) };
      images.push(row);
      if (!softMasks.has(id)) spaceCounts.set(row.space, (spaceCounts.get(row.space) ?? 0) + 1);
    }
    else if (fontFiles.has(id)) bucket = "fonts";
    else if (contentRefs.has(id) || formRefs.has(id)) bucket = "content";
    else if (attachmentStreams.has(id) || type === name("EmbeddedFile")) bucket = "attachments";
    else if (type === name("Metadata")) bucket = "metadata";
    totals[bucket].bytes += bytes;
    totals[bucket].count++;
  }
  totals.overhead.bytes = Math.max(0, fileSize - streamBytes);
  const labels: Record<SizeCategory["key"], string> = {
    images: "Images", fonts: "Embedded fonts", content: "Page content", attachments: "Attachments", metadata: "Metadata", other: "Other streams", overhead: "Structure & overhead",
  };
  const categories = (Object.keys(totals) as SizeCategory["key"][])
    .map((bucket) => ({ key: bucket, label: labels[bucket], ...totals[bucket] }))
    .filter((category) => category.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);

  const modelOrder = ["CMYK", "RGB", "Gray", "Spot", "Other"];
  return {
    fonts,
    attachments,
    images: images.sort((a, b) => b.bytes - a.bytes),
    imageSpaces: [...spaceCounts].map(([space, count]) => ({ space, count })).sort((a, b) => b.count - a.count),
    contentColors: [...colorPages].map(([model, pages]) => ({ model, pages: [...pages].sort((a, b) => a - b) })).sort((a, b) => modelOrder.indexOf(a.model) - modelOrder.indexOf(b.model)),
    size: { total: fileSize, categories },
  };
}

export type TreeEntry = {
  key: string;
  /** Short type label, such as "Dictionary" or "Stream". */
  type: string;
  /** One-line preview of the value. */
  summary: string;
  ref?: string;
  /** The resolved value when it can be expanded. */
  children?: PDFObject;
};

/** Lists the entries of a dictionary, array, or stream for the structure browser, resolving references one level. */
export async function treeEntries(context: PDFContext, object: PDFObject): Promise<TreeEntry[]> {
  const lib = await import("pdf-lib");
  const { PDFDict, PDFArray, PDFRawStream } = lib;
  const items: [string, PDFObject][] = object instanceof PDFRawStream ? object.dict.entries().map(([k, v]) => ["/" + unescapeName(k.decodeText()), v])
    : object instanceof PDFDict ? object.entries().map(([k, v]) => ["/" + unescapeName(k.decodeText()), v])
    : object instanceof PDFArray ? object.asArray().map((value, index) => ["[" + index + "]", value])
    : [];
  return items.map(([label, value]) => describeEntry(lib, context, label, value));
}

function describeEntry(lib: Lib, context: PDFContext, label: string, value: PDFObject): TreeEntry {
  const { PDFRef, PDFDict, PDFArray, PDFRawStream, PDFName, PDFString, PDFHexString, PDFNumber, PDFBool, PDFNull } = lib;
  const ref = value instanceof PDFRef ? value.objectNumber + " " + value.generationNumber + " R" : undefined;
  const target = value instanceof PDFRef ? context.lookup(value) : value;
  const typeName = (dict: Dict) => {
    const type = dict.get(PDFName.of("Type")) ?? dict.get(PDFName.of("Subtype"));
    return type instanceof PDFName ? "/" + type.decodeText() : "";
  };
  if (target instanceof PDFRawStream) {
    return { key: label, type: "Stream", ref, children: target, summary: [typeName(target.dict), formatSize(target.contents.length), filterName(lib, target.dict)].filter((part) => part && part !== "None").join(" · ") };
  }
  if (target instanceof PDFDict) return { key: label, type: "Dictionary", ref, children: target, summary: [typeName(target), target.entries().length + (target.entries().length === 1 ? " entry" : " entries")].filter(Boolean).join(" · ") };
  if (target instanceof PDFArray) {
    const preview = target.size() <= 6 && target.asArray().every((item) => item instanceof PDFNumber || item instanceof PDFName) ? "[" + target.asArray().map((item) => item instanceof PDFName ? "/" + item.decodeText() : String(item)).join(" ") + "]" : target.size() + (target.size() === 1 ? " item" : " items");
    return { key: label, type: "Array", ref, children: target.size() ? target : undefined, summary: preview };
  }
  if (target instanceof PDFName) return { key: label, type: "Name", ref, summary: "/" + unescapeName(target.decodeText()) };
  if (target instanceof PDFString || target instanceof PDFHexString) {
    let textValue = "";
    try { textValue = target.decodeText(); } catch { textValue = target.asString(); }
    return { key: label, type: "String", ref, summary: JSON.stringify(textValue.length > 200 ? textValue.slice(0, 200) + "…" : textValue) };
  }
  if (target instanceof PDFNumber) return { key: label, type: "Number", ref, summary: String(target.asNumber()) };
  if (target instanceof PDFBool) return { key: label, type: "Boolean", ref, summary: String(target.asBoolean()) };
  if (target === PDFNull || target === undefined) return { key: label, type: "Null", ref, summary: ref ? "Missing object" : "null" };
  return { key: label, type: "Object", ref, summary: String(target) };
}

export function formatSize(bytes: number) {
  return bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
}
