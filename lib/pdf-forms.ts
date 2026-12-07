import type { QpdfRunner } from "./pdf-security";

export type FieldInfo = { name: string; type: string; value: string };
export type FormInfo = { fields: FieldInfo[]; annotations: number; xfa: boolean };

/** Lists form fields with their current values, and counts other annotations such as comments. */
export async function readForm(bytes: Uint8Array): Promise<FormInfo> {
  const lib = await import("pdf-lib");
  const { PDFDocument, PDFName, PDFDict, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList, PDFSignature, PDFButton } = lib;
  let doc;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch (cause) {
    if (cause instanceof lib.EncryptedPDFError) throw new Error("This PDF is protected. Unlock it first, then flatten it.");
    throw new Error("This file could not be opened as a PDF. Try another copy.");
  }
  const acroForm = doc.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  const fields: FieldInfo[] = [];
  if (acroForm) {
    for (const field of doc.getForm().getFields()) {
      let type = "Field", value = "";
      try {
        if (field instanceof PDFTextField) { type = "Text"; value = field.getText() ?? ""; }
        else if (field instanceof PDFCheckBox) { type = "Checkbox"; value = field.isChecked() ? "Checked" : "Not checked"; }
        else if (field instanceof PDFRadioGroup) { type = "Choice"; value = field.getSelected() ?? ""; }
        else if (field instanceof PDFDropdown || field instanceof PDFOptionList) { type = "List"; value = field.getSelected().join(", "); }
        else if (field instanceof PDFSignature) type = "Signature";
        else if (field instanceof PDFButton) type = "Button";
      } catch { value = ""; }
      fields.push({ name: field.getName(), type, value });
    }
  }
  let annotations = 0;
  for (const page of doc.getPages()) {
    const list = page.node.Annots();
    if (!list) continue;
    for (let index = 0; index < list.size(); index++) {
      const annotation = list.lookupMaybe(index, PDFDict);
      const subtype = annotation?.get(PDFName.of("Subtype"));
      if (subtype && subtype !== PDFName.of("Widget") && subtype !== PDFName.of("Link") && subtype !== PDFName.of("Popup")) annotations++;
    }
  }
  return { fields, annotations, xfa: Boolean(acroForm?.has(PDFName.of("XFA"))) };
}

/**
 * Turns form fields (and, with `includeAnnotations`, comments and stamps) into ordinary page content.
 * qpdf generates missing field appearances first, so typed values are kept exactly as shown.
 */
export async function flattenPdf(run: QpdfRunner, bytes: Uint8Array, includeAnnotations: boolean) {
  if (!includeAnnotations) {
    // Fields only: pdf-lib flattens widgets and leaves comments untouched.
    const { PDFDocument, PDFName, PDFDict } = await import("pdf-lib");
    const prepared = await run(["--generate-appearances", "input.pdf", "output.pdf"], { "input.pdf": bytes }, ["output.pdf"]);
    const source = prepared.outputs["output.pdf"]?.length ? prepared.outputs["output.pdf"] : bytes;
    const doc = await PDFDocument.load(source, { updateMetadata: false });
    doc.getForm().flatten({ updateFieldAppearances: false });
    // pdf-lib draws the widgets into the page but leaves references to them behind; remove them.
    for (const page of doc.getPages()) {
      const list = page.node.Annots();
      if (!list) continue;
      for (let index = list.size() - 1; index >= 0; index--) {
        const annotation = list.lookup(index);
        // Deleted widgets leave dangling references; drop those too.
        if (!(annotation instanceof PDFDict) || annotation.get(PDFName.of("Subtype")) === PDFName.of("Widget")) list.remove(index);
      }
      if (list.size() === 0) page.node.delete(PDFName.of("Annots"));
    }
    doc.catalog.delete(PDFName.of("AcroForm"));
    return doc.save();
  }
  const result = await run(["--generate-appearances", "--flatten-annotations=all", "input.pdf", "output.pdf"], { "input.pdf": bytes }, ["output.pdf"]);
  if ((result.code !== 0 && result.code !== 3) || !result.outputs["output.pdf"]?.length) throw new Error("The PDF could not be flattened.");
  return result.outputs["output.pdf"];
}
