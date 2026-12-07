import type { PDFDict as Dict, PDFDocument } from "pdf-lib";

const paperSizes: [string, number, number][] = [
  ["A3", 841.89, 1190.55], ["A4", 595.28, 841.89], ["A5", 419.53, 595.28], ["A6", 297.64, 419.53],
  ["B5", 498.9, 708.66], ["Letter", 612, 792], ["Legal", 612, 1008], ["Tabloid", 792, 1224], ["Executive", 521.86, 756],
];

/** Names a page size, such as "A4" or "Letter", when it matches a standard paper size within 2 points. */
export function paperName(width: number, height: number) {
  const [short, long] = width < height ? [width, height] : [height, width];
  return paperSizes.find(([, a, b]) => Math.abs(short - a) <= 2 && Math.abs(long - b) <= 2)?.[0] ?? null;
}

export type PageFacts = { index: number; width: number; height: number; rotation: number; orientation: "portrait" | "landscape" | "square"; paper: string | null };

export type PdfFacts = {
  version: string;
  pages: PageFacts[];
  encrypted: boolean;
  tagged: boolean;
  linearized: boolean;
  formFields: number;
  javascript: boolean;
  fonts: { name: string; embedded: boolean }[];
  attachments: string[];
  annotations: number;
  images: number;
  objects: number;
  xmp: boolean;
  metadata: PdfMetadata;
  created: Date | null;
  modified: Date | null;
};

export type PdfMetadata = { title: string; author: string; subject: string; keywords: string; creator: string; producer: string };

/** Reads document facts without changing the file. Encrypted files are opened read-only to report what can be read. */
export async function inspectPdf(bytes: ArrayBuffer | Uint8Array, loaded?: PDFDocument): Promise<PdfFacts> {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, PDFBool, PDFString, PDFHexString } = await import("pdf-lib");
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = new TextDecoder("latin1").decode(data.subarray(0, 1024));
  let doc: PDFDocument;
  try { doc = loaded ?? await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false }); }
  catch { throw new Error("This file could not be opened as a PDF. Try another copy."); }
  const context = doc.context;
  const name = (value: string) => PDFName.of(value);
  const catalog = doc.catalog;
  const versionOverride = catalog.get(name("Version"));
  const headerVersion = /%PDF-(\d\.\d)/.exec(head)?.[1] ?? "unknown";
  const version = versionOverride instanceof PDFName && Number(versionOverride.decodeText()) > Number(headerVersion) ? versionOverride.decodeText() : headerVersion;
  const markInfo = catalog.lookupMaybe(name("MarkInfo"), PDFDict);
  const fonts = new Map<string, boolean>();
  let images = 0;
  let javascript = false;
  const objects = context.enumerateIndirectObjects();
  for (const [, object] of objects) {
    const dict = object instanceof PDFDict ? object : object instanceof PDFRawStream ? object.dict : null;
    if (!dict) continue;
    const type = dict.get(name("Type"));
    const subtype = dict.get(name("Subtype"));
    if (type === name("Font") && subtype !== name("Type0")) {
      const base = dict.get(name("BaseFont"));
      const label = base instanceof PDFName ? base.decodeText().replace(/^[A-Z]{6}\+/, "") : "Unnamed font";
      const descriptor = dict.lookupMaybe(name("FontDescriptor"), PDFDict);
      const embedded = Boolean(descriptor && ["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor.has(name(key))));
      fonts.set(label, (fonts.get(label) ?? false) || embedded);
    }
    if (subtype === name("Image")) images++;
    if (dict.has(name("JS")) || dict.get(name("S")) === name("JavaScript")) javascript = true;
  }
  const names = catalog.lookupMaybe(name("Names"), PDFDict);
  if (names?.has(name("JavaScript"))) javascript = true;
  const attachments: string[] = [];
  const collect = (node: Dict | undefined, depth = 0) => {
    if (!node || depth > 32) return;
    const pairs = node.lookupMaybe(name("Names"), PDFArray);
    if (pairs) for (let index = 0; index < pairs.size(); index += 2) {
      const label = pairs.lookup(index);
      if (label instanceof PDFString || label instanceof PDFHexString) attachments.push(label.decodeText());
    }
    const kids = node.lookupMaybe(name("Kids"), PDFArray);
    if (kids) for (let index = 0; index < kids.size(); index++) collect(kids.lookupMaybe(index, PDFDict), depth + 1);
  };
  collect(names?.lookupMaybe(name("EmbeddedFiles"), PDFDict));
  let annotations = 0;
  const pages = doc.getPages().map((page, index): PageFacts => {
    const box = page.getCropBox();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const turned = rotation === 90 || rotation === 270;
    const width = Math.round((turned ? box.height : box.width) * 100) / 100;
    const height = Math.round((turned ? box.width : box.height) * 100) / 100;
    annotations += page.node.Annots()?.size() ?? 0;
    return { index, width, height, rotation, paper: paperName(width, height), orientation: Math.abs(width - height) < 1 ? "square" : width > height ? "landscape" : "portrait" };
  });
  let formFields = 0;
  // getForm() adds an empty form to documents without one, so only call it when a form exists.
  try { formFields = catalog.has(name("AcroForm")) ? doc.getForm().getFields().length : 0; } catch { formFields = 0; }
  const read = (value: string | undefined) => value ?? "";
  const safe = <T,>(get: () => T) => { try { return get(); } catch { return undefined; } };
  return {
    version,
    pages,
    encrypted: Boolean(context.trailerInfo.Encrypt),
    tagged: markInfo?.get(name("Marked")) === PDFBool.True,
    linearized: /\/Linearized\s/.test(head),
    formFields,
    javascript,
    fonts: [...fonts].map(([font, embedded]) => ({ name: font, embedded })).sort((a, b) => a.name.localeCompare(b.name)),
    attachments,
    annotations,
    images,
    objects: objects.length,
    xmp: catalog.has(name("Metadata")),
    metadata: {
      title: read(safe(() => doc.getTitle())), author: read(safe(() => doc.getAuthor())), subject: read(safe(() => doc.getSubject())),
      keywords: read(safe(() => doc.getKeywords())), creator: read(safe(() => doc.getCreator())), producer: read(safe(() => doc.getProducer())),
    },
    created: safe(() => doc.getCreationDate()) ?? null,
    modified: safe(() => doc.getModificationDate()) ?? null,
  };
}

async function openEditable(bytes: ArrayBuffer | Uint8Array) {
  const { PDFDocument, EncryptedPDFError } = await import("pdf-lib");
  try { return await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch (cause) {
    if (cause instanceof EncryptedPDFError) throw new Error("This PDF is protected. Open an unlocked copy to change its metadata.");
    throw new Error("This file could not be opened as a PDF. Try another copy.");
  }
}

/** Writes the given document properties. Empty fields are removed rather than saved as blank text. */
export async function writeMetadata(bytes: ArrayBuffer | Uint8Array, metadata: PdfMetadata, now = new Date()) {
  const { PDFName } = await import("pdf-lib");
  const doc = await openEditable(bytes);
  const info = doc.context.lookup(doc.context.trailerInfo.Info) as Dict | undefined;
  const set = (key: string, value: string, apply: (text: string) => void) => {
    if (value.trim()) apply(value.trim());
    else info?.delete(PDFName.of(key));
  };
  set("Title", metadata.title, (value) => doc.setTitle(value));
  set("Author", metadata.author, (value) => doc.setAuthor(value));
  set("Subject", metadata.subject, (value) => doc.setSubject(value));
  set("Keywords", metadata.keywords, (value) => doc.setKeywords(value.split(",").map((word) => word.trim()).filter(Boolean)));
  set("Creator", metadata.creator, (value) => doc.setCreator(value));
  set("Producer", metadata.producer, (value) => doc.setProducer(value));
  doc.setModificationDate(now);
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
}

/** Removes the document information dictionary and the XMP metadata stream. Page content is untouched. */
export async function removeMetadata(bytes: ArrayBuffer | Uint8Array) {
  const { PDFName, PDFDict } = await import("pdf-lib");
  const doc = await openEditable(bytes);
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  if (info instanceof PDFDict) for (const key of info.keys()) info.delete(key);
  doc.catalog.delete(PDFName.of("Metadata"));
  for (const page of doc.getPages()) page.node.delete(PDFName.of("Metadata"));
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
}
