"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { CircleCheck, Download, FilePlus, FileUp, LoaderCircle, Save, X } from "lucide-react";
import { isPdfFile } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { inspectPdf, removeMetadata, writeMetadata } from "@/lib/pdf-info";
import type { PdfFacts, PdfMetadata } from "@/lib/pdf-info";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "pdf-info" }>["slug"];
type Opened = { id: number; name: string; size: number; bytes: ArrayBuffer; facts: PdfFacts | null; error: string };

const presets: Record<Slug, { title: string; formats: string }> = {
  "pdf-inspector": { title: "Drop a PDF to see its metadata", formats: "Edit the title, author, subject, and keywords, then save a copy." },
  "pdf-remove-metadata": { title: "Drop a PDF to remove its metadata", formats: "See exactly what’s stored before you remove it. Pages are not changed." },
  "pdf-page-counter": { title: "Drop PDFs to count their pages", formats: "Add one file or many at once. You get a count per file and a total." },
  "pdf-page-dimensions": { title: "Drop a PDF to measure its pages", formats: "Every page’s size in points, millimeters, and inches, with its paper name and orientation." },
  "pdf-version": { title: "Drop a PDF to check its version", formats: "Version, encryption, accessibility tags, fonts, attachments, and more." },
};
const metadataFields: [keyof PdfMetadata, string, string][] = [
  ["title", "Title", ""], ["author", "Author", ""], ["subject", "Subject", ""],
  ["keywords", "Keywords", "Separate keywords with commas."], ["creator", "Creator", "The app that made the original document."], ["producer", "Producer", "The app that wrote the PDF file."],
];
const formatBytes = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
const formatDate = (date: Date | null) => date ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date) : "Not set";
const round = (value: number, digits: number) => Number(value.toFixed(digits)).toString();

export function PdfInfoTool({ tool }: { tool: Extract<Tool, { kind: "pdf-info" }> }) {
  const slug: Slug = tool.slug;
  const counting = slug === "pdf-page-counter";
  const nextId = useRef(1);
  const job = useRef(0);
  const [files, setFiles] = useState<Opened[]>([]);
  const [opening, setOpening] = useState(false);
  const [draft, setDraft] = useState<PdfMetadata | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ bytes: Uint8Array; facts: PdfFacts } | null>(null);
  const [error, setError] = useState("");

  const choose = useCallback(async (incoming: File[]) => {
    const ticket = ++job.current;
    setOpening(true);
    setError("");
    setDone(null);
    const opened: Opened[] = [];
    for (const file of incoming) {
      if (!isPdfFile(file)) { opened.push({ id: nextId.current++, name: file.name, size: file.size, bytes: new ArrayBuffer(0), facts: null, error: "Not a PDF file." }); continue; }
      const bytes = await file.arrayBuffer();
      try { opened.push({ id: nextId.current++, name: file.name, size: file.size, bytes, facts: await inspectPdf(bytes), error: "" }); }
      catch (cause) { opened.push({ id: nextId.current++, name: file.name, size: file.size, bytes, facts: null, error: cause instanceof Error ? cause.message : "Could not be read." }); }
    }
    if (job.current !== ticket) return;
    setFiles((current) => counting ? [...current, ...opened] : opened.slice(0, 1));
    const first = opened[0]?.facts;
    if (!counting && first) setDraft({ ...first.metadata });
    setOpening(false);
  }, [counting]);
  const intake = useFileIntake({ slug, accept: "application/pdf,.pdf", allows: isPdfFile, multiple: counting, disabled: opening || busy, onFiles: (incoming) => { void choose(incoming); } });
  useEffect(() => () => { job.current++; }, []);

  const file = files[0];
  if (!file) return <>
    <FileDrop tool={tool} intake={intake} action={counting ? "Choose PDFs" : "Choose PDF"} title={presets[slug].title} formats={presets[slug].formats}>
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading…</p>}
    </FileDrop>
  </>;

  const base = file.name.replace(/\.pdf$/i, "").trim() || "document";
  const facts = file.facts;
  const save = async (mode: "write" | "strip") => {
    if (!facts || busy) return;
    setBusy(true);
    setError("");
    try {
      const bytes = mode === "write" && draft ? await writeMetadata(file.bytes, draft) : await removeMetadata(file.bytes);
      const verified = await inspectPdf(bytes);
      setDone({ bytes, facts: verified });
      downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), base + (mode === "write" ? "-metadata" : "-clean") + ".pdf");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The PDF could not be saved.");
    } finally { setBusy(false); }
  };

  const header = (title: string, actions?: ReactNode) => <PanelHeader title={title}>
    {actions}
    <button type="button" className={linkButton} disabled={opening} onClick={intake.pick}>{counting ? <><FilePlus aria-hidden="true" />Add PDFs</> : <><FileUp aria-hidden="true" />Replace</>}</button>
  </PanelHeader>;
  const unreadable = !counting && !facts && <Alert>{file.name}: {file.error}</Alert>;

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {error && <Alert>{error}</Alert>}
    {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Reading…</p>}

    {counting && <CounterView files={files} onRemove={(id) => setFiles(files.filter((item) => item.id !== id))} header={header} />}

    {slug === "pdf-inspector" && (unreadable || facts && draft && <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-start">
      <Panel>
        {header("Properties")}
        <form className="grid gap-3 p-4" onSubmit={(event) => { event.preventDefault(); void save("write"); }}>
          <FileLine file={file} />
          {facts.encrypted && <Alert>This PDF is protected, so its properties can be read but not changed.</Alert>}
          {metadataFields.map(([key, label, hint]) => <Field key={key} label={label} hint={hint || undefined}>
            <input type="text" value={draft[key]} disabled={facts.encrypted} onChange={(event) => { setDraft({ ...draft, [key]: event.target.value }); setDone(null); }} />
          </Field>)}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={button("primary")} disabled={busy || facts.encrypted}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}Save PDF with these properties</button>
            <button type="button" className={linkButton} onClick={() => setDraft({ ...facts.metadata })}>Reset</button>
          </div>
          {done && <Alert tone="success"><span className="inline-flex items-center gap-1.5"><CircleCheck className="size-4 text-success" aria-hidden="true" />Saved and checked: the downloaded copy has the new properties.</span></Alert>}
        </form>
      </Panel>
      <Panel>
        {header("Document")}
        <Facts rows={[["Created", formatDate(facts.created)], ["Modified", formatDate(facts.modified)], ["PDF version", facts.version], ["Pages", String(facts.pages.length)], ["File size", formatBytes(file.size)], ["XMP metadata", facts.xmp ? "Present" : "None"]]} />
      </Panel>
    </div>)}

    {slug === "pdf-remove-metadata" && (unreadable || facts && <Panel>
      {header("Stored metadata", <button type="button" className={button("primary")} disabled={busy || facts.encrypted} onClick={() => { void save("strip"); }}>
        {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}Remove and download
      </button>)}
      <div className="grid gap-3 p-4">
        <FileLine file={file} />
        {facts.encrypted && <Alert>This PDF is protected. Open an unlocked copy to remove its metadata.</Alert>}
        {(() => {
          const stored = [...metadataFields.map(([key, label]) => [label, facts.metadata[key]] as const), ["Created", facts.created ? formatDate(facts.created) : ""] as const, ["Modified", facts.modified ? formatDate(facts.modified) : ""] as const, ["XMP metadata block", facts.xmp ? "Present" : ""] as const].filter(([, value]) => value);
          return stored.length ? <>
            <p className="text-sm">These {stored.length} items will be removed:</p>
            <Facts rows={stored.map(([label, value]) => [label, value])} />
          </> : <Alert tone="success">This PDF has no document metadata. You can still save a copy to be sure.</Alert>;
        })()}
        {done && <Alert tone="success"><span className="inline-flex items-center gap-1.5"><CircleCheck className="size-4 text-success" aria-hidden="true" />Removed and checked: the downloaded copy has {Object.values(done.facts.metadata).some(Boolean) || done.facts.created || done.facts.xmp ? "some metadata left" : "no document metadata"}. All {done.facts.pages.length} pages are unchanged.</span></Alert>}
        <p className={subtle}>This removes the document properties and the XMP block. Text inside the pages, comments, and form fields are not changed.</p>
      </div>
    </Panel>)}

    {slug === "pdf-page-dimensions" && (unreadable || facts && <DimensionsView facts={facts} header={header} file={file} />)}
    {slug === "pdf-version" && (unreadable || facts && <VersionView facts={facts} header={header} file={file} />)}
  </div>;
}

function FileLine({ file }: { file: Opened }) {
  return <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{file.name}</strong><span className="text-muted">{file.facts ? file.facts.pages.length + (file.facts.pages.length === 1 ? " page" : " pages") + " · " : ""}{formatBytes(file.size)}</span></p>;
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="grid gap-x-4 gap-y-2.5 p-4 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
    {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted">{label}</dt><dd className="font-semibold [overflow-wrap:anywhere]">{value}</dd></div>)}
  </dl>;
}

function CounterView({ files, onRemove, header }: { files: Opened[]; onRemove: (id: number) => void; header: (title: string, actions?: ReactNode) => ReactNode }) {
  const counted = files.filter((file) => file.facts);
  const total = counted.reduce((sum, file) => sum + (file.facts?.pages.length ?? 0), 0);
  const report = files.map((file) => file.name + "\t" + (file.facts ? file.facts.pages.length : file.error)).join("\n") + "\nTotal\t" + total;
  return <Panel>
    {header(files.length === 1 ? "Page count" : files.length + " files", <CopyButton text={report} label="Copy" />)}
    <div className="grid gap-4 p-4">
      <div role="status" className="rounded-2xl bg-surface-2 p-5 text-center">
        <p className="text-5xl font-extrabold tracking-tight tabular-nums">{total.toLocaleString()}</p>
        <p className="mt-1 text-muted">{total === 1 ? "page" : "pages"}{counted.length > 1 ? " in " + counted.length + " PDFs" : ""}</p>
      </div>
      {files.length > 1 && <table className="w-full text-sm">
        <thead><tr className="text-left text-muted"><th className="py-2 font-semibold">File</th><th className="py-2 text-right font-semibold">Pages</th><th className="w-10"><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>{files.map((file) => <tr key={file.id} className="border-t border-line">
          <td className="py-2 pr-3 [overflow-wrap:anywhere]">{file.name}</td>
          <td className={cx("py-2 text-right font-semibold tabular-nums", !file.facts && "text-danger")}>{file.facts ? file.facts.pages.length.toLocaleString() : file.error}</td>
          <td className="text-right"><button type="button" aria-label={"Remove " + file.name} onClick={() => onRemove(file.id)} className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger"><X className="size-4" /></button></td>
        </tr>)}</tbody>
      </table>}
      {files.length === 1 && !files[0].facts && <Alert>{files[0].name}: {files[0].error}</Alert>}
      <p className={subtle}>Drop more PDFs to add them to the total.</p>
    </div>
  </Panel>;
}

function DimensionsView({ facts, header, file }: { facts: PdfFacts; header: (title: string, actions?: ReactNode) => ReactNode; file: Opened }) {
  const describe = (page: PdfFacts["pages"][number]) => (page.paper ?? "Custom") + " " + page.orientation;
  const groups = new Map<string, number>();
  for (const page of facts.pages) groups.set(describe(page), (groups.get(describe(page)) ?? 0) + 1);
  const csv = "Page,Width (pt),Height (pt),Width (mm),Height (mm),Width (in),Height (in),Paper,Orientation,Rotation\n" + facts.pages.map((page) =>
    [page.index + 1, round(page.width, 2), round(page.height, 2), round(page.width / 72 * 25.4, 1), round(page.height / 72 * 25.4, 1), round(page.width / 72, 2), round(page.height / 72, 2), page.paper ?? "Custom", page.orientation, page.rotation].join(",")).join("\n");
  return <Panel>
    {header("Page sizes", <CopyButton text={csv} label="Copy CSV" />)}
    <div className="grid gap-4 p-4">
      <FileLine file={file} />
      <ul className="flex flex-wrap gap-2" aria-label="Summary">{[...groups].map(([label, count]) => <li key={label} className="rounded-full bg-surface-2 px-3 py-1 text-sm font-semibold">{count} × {label}</li>)}</ul>
      <div className="max-h-[60svh] overflow-auto rounded-xl border border-line" tabIndex={0} role="region" aria-label="Page sizes table">
        <table className="w-full border-collapse text-sm tabular-nums">
          <thead className="sticky top-0 bg-surface-2"><tr className="text-left">{["Page", "Points", "Millimeters", "Inches", "Paper", "Orientation"].map((label) => <th key={label} scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">{label}</th>)}</tr></thead>
          <tbody>{facts.pages.map((page) => <tr key={page.index} className="border-t border-line">
            <td className="px-3 py-2 font-semibold">{page.index + 1}</td>
            <td className="px-3 py-2 whitespace-nowrap">{round(page.width, 1)} × {round(page.height, 1)}</td>
            <td className="px-3 py-2 whitespace-nowrap">{round(page.width / 72 * 25.4, 1)} × {round(page.height / 72 * 25.4, 1)}</td>
            <td className="px-3 py-2 whitespace-nowrap">{round(page.width / 72, 2)} × {round(page.height / 72, 2)}</td>
            <td className="px-3 py-2">{page.paper ?? "Custom"}</td>
            <td className="px-3 py-2 whitespace-nowrap capitalize">{page.orientation}{page.rotation ? " (rotated " + page.rotation + "°)" : ""}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className={subtle}>Sizes are as displayed, after page rotation. 72 points = 1 inch = 25.4 mm.</p>
    </div>
  </Panel>;
}

function VersionView({ facts, header, file }: { facts: PdfFacts; header: (title: string, actions?: ReactNode) => ReactNode; file: Opened }) {
  const yesNo = (value: boolean) => value ? "Yes" : "No";
  const embedded = facts.fonts.filter((font) => font.embedded).length;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <Panel>
      {header("Overview")}
      <div className="grid gap-3 p-4">
        <FileLine file={file} />
        <div role="status" className="rounded-2xl bg-surface-2 p-5 text-center">
          <p className="text-sm text-muted">PDF version</p>
          <p className="text-5xl font-extrabold tracking-tight">{facts.version}</p>
        </div>
      </div>
      <Facts rows={[["Encrypted", yesNo(facts.encrypted)], ["Tagged (accessible)", yesNo(facts.tagged)], ["Fast web view", yesNo(facts.linearized)], ["Form fields", String(facts.formFields)],
        ["JavaScript", facts.javascript ? "Found" : "None found"], ["Annotations", String(facts.annotations)], ["Images", String(facts.images)], ["Objects", String(facts.objects)]]} />
    </Panel>
    <Panel>
      {header("Fonts and attachments")}
      <div className="grid gap-4 p-4 text-sm">
        <div>
          <h3 className="font-semibold">{facts.fonts.length} {facts.fonts.length === 1 ? "font" : "fonts"} · {embedded} embedded</h3>
          {facts.fonts.length ? <ul className="mt-2 grid gap-1">{facts.fonts.map((font) => <li key={font.name} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
            <span className="[overflow-wrap:anywhere]">{font.name}</span><span className={cx("shrink-0 text-xs font-semibold", font.embedded ? "text-success" : "text-muted")}>{font.embedded ? "Embedded" : "Not embedded"}</span>
          </li>)}</ul> : <p className="mt-1 text-muted">No fonts. The pages may be images only.</p>}
        </div>
        <div>
          <h3 className="font-semibold">{facts.attachments.length} {facts.attachments.length === 1 ? "attachment" : "attachments"}</h3>
          {facts.attachments.length > 0 && <ul className="mt-2 grid gap-1">{facts.attachments.map((name, index) => <li key={index} className="rounded-lg bg-surface-2 px-3 py-2 [overflow-wrap:anywhere]">{name}</li>)}</ul>}
        </div>
        <p className="text-muted">Fonts that aren’t embedded may look different on other computers.</p>
      </div>
    </Panel>
  </div>;
}
