"use client";

import Link from "@/app/locale-link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, FileUp, Layers, LoaderCircle } from "lucide-react";
import { isPdfFile, toolPath } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { flattenPdf, readForm } from "@/lib/pdf-forms";
import type { FormInfo } from "@/lib/pdf-forms";
import { runQpdf } from "@/lib/qpdf";
import { Alert, button, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Opened = { name: string; bytes: Uint8Array; form: FormInfo };

export function PdfFlattenTool({ tool }: { tool: Extract<Tool, { kind: "pdf-flatten" }> }) {
  const job = useRef(0);
  const [file, setFile] = useState<Opened | null>(null);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [comments, setComments] = useState(false);
  const [done, setDone] = useState<{ name: string; fields: number; annotations: number } | null>(null);

  const choose = useCallback(async (picked: File) => {
    const ticket = ++job.current;
    setOpening(true); setError(""); setDone(null);
    try {
      if (!isPdfFile(picked)) throw new Error("Choose a file in PDF format.");
      const bytes = new Uint8Array(await picked.arrayBuffer());
      const form = await readForm(bytes);
      if (job.current === ticket) setFile({ name: picked.name, bytes, form });
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be read.");
    } finally {
      if (job.current === ticket) setOpening(false);
    }
  }, []);
  const intake = useFileIntake({ slug: tool.slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: opening || busy, onFiles: ([picked]) => { void choose(picked); } });
  useEffect(() => () => { job.current++; }, []);

  if (!file) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title="Drop a PDF form to flatten it" formats="Filled-in values become part of the page, so they print correctly and can’t be changed.">
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading the form…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const { form } = file;
  const nothing = form.fields.length === 0 && (!comments || form.annotations === 0);
  const flatten = async () => {
    setBusy(true); setError(""); setDone(null);
    try {
      const output = await flattenPdf(runQpdf, file.bytes, comments);
      const after = await readForm(output);
      const name = file.name.replace(/\.pdf$/i, "").trim() + "-flattened.pdf";
      downloadBlob(new Blob([new Uint8Array(output)], { type: "application/pdf" }), name);
      setDone({ name, fields: after.fields.length, annotations: after.annotations });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The PDF could not be flattened.");
    } finally { setBusy(false); }
  };

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{file.name}</span>}>
        <button type="button" className={linkButton} disabled={busy} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
        <button type="button" className={button("primary")} disabled={busy || nothing} onClick={() => { void flatten(); }}>
          {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Layers aria-hidden="true" />}Flatten and download
        </button>
      </PanelHeader>
      <div className="grid max-w-3xl gap-4 p-4">
        {form.xfa && <Alert>This is an XFA form. Some viewers show XFA fields differently, so check the flattened copy before sending it.</Alert>}
        {form.fields.length ? <>
          <p className="text-sm"><strong>{form.fields.length} {form.fields.length === 1 ? "field" : "fields"}</strong> will become part of the page, with the values below.</p>
          <div className="max-h-[50svh] overflow-auto rounded-xl border border-line" tabIndex={0} role="region" aria-label="Form fields">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-surface-2"><tr className="text-left">{["Field", "Type", "Value"].map((label) => <th key={label} scope="col" className="px-3 py-2 font-semibold">{label}</th>)}</tr></thead>
              <tbody>{form.fields.map((field, index) => <tr key={index} className="border-t border-line">
                <td className="px-3 py-2 font-semibold [overflow-wrap:break-word]">{field.name}</td><td className="px-3 py-2 text-muted">{field.type}</td>
                <td className="px-3 py-2 [overflow-wrap:break-word]">{field.value || <span className="text-muted">Empty</span>}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </> : <p className="text-sm">This PDF has no form fields.{form.annotations ? "" : " There’s nothing to flatten."}</p>}
        {form.annotations > 0 && <label className="inline-flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={comments} onChange={(event) => setComments(event.target.checked)} />
          <span><strong>Also flatten comments and markup</strong><span className="block text-muted">{form.annotations} {form.annotations === 1 ? "comment, highlight, or stamp" : "comments, highlights, and stamps"} will become part of the page.</span></span>
        </label>}
        {error && <Alert>{error}</Alert>}
        {done && <Alert tone="success"><span className="inline-flex items-start gap-1.5"><CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /><span>
          Saved {done.name} and checked it: {done.fields === 0 ? "no editable fields remain" : done.fields + " fields could not be flattened"}{comments ? (done.annotations === 0 ? ", and all markup is part of the page." : ", " + done.annotations + " annotations remain.") : "."}
        </span></span></Alert>}
        <p className={subtle}>Flattening can’t be undone, so keep the original if you may need to edit it. Protected PDFs need <Link className="underline underline-offset-4" href={toolPath("pdf-unlock")}>unlocking</Link> first.</p>
      </div>
    </Panel>
  </div>;
}
