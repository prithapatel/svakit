"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "../shell";
import { Bold, Code, Download, FileUp, Heading2, Italic, Link2, List, ListOrdered, ListTodo, Quote, Table } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { headings, markdownToHtml } from "@/lib/text/markdown";
import { textStats } from "@/lib/text/stats";
import { button, cx, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton, editField, editorClasses } from "./common";
import { useFileIntake } from "./file-intake";
import { downloadText } from "./workspace-panels";

const sample = `# Release notes

Version **2.4** brings a faster editor and a few *quality-of-life* fixes.

## What’s new

- Search is up to 3× faster
- Dark mode follows your system
- [x] Export to PDF
- [ ] Offline sync (coming soon)

## Example

\`\`\`js
const notes = await load("2.4");
console.log(notes.length);
\`\`\`

| Feature | Status |
| --- | --- |
| Editor | Done |
| Sync | Planned |

> Questions? Read the [FAQ](https://example.com/faq).
`;
const storageKey = "svakit-markdown-draft";
const isMarkdown = (file: File) => /\.(md|markdown|mdown|txt)$/i.test(file.name) || file.type.startsWith("text/");
const filenameFor = (markdown: string) => (headings(markdown)[0]?.text ?? "document").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "document";

type Action = { label: string; icon: typeof Bold; keys?: string; run: (area: HTMLTextAreaElement) => void };

const wrap = (before: string, after: string, placeholder: string) => (area: HTMLTextAreaElement) => {
  const { selectionStart: start, selectionEnd: end, value } = area;
  const chosen = value.slice(start, end) || placeholder;
  editField(area, start, end, before + chosen + after, [start + before.length, start + before.length + chosen.length]);
};
const prefix = (marker: (index: number) => string) => (area: HTMLTextAreaElement) => {
  const { selectionStart, selectionEnd, value } = area;
  const start = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const endBreak = value.indexOf("\n", selectionEnd);
  const end = endBreak === -1 ? value.length : endBreak;
  const lines = value.slice(start, end).split("\n");
  const text = lines.map((line, index) => marker(index) + line).join("\n");
  editField(area, start, end, text, [start, start + text.length]);
};
const actions: Action[] = [
  { label: "Bold", icon: Bold, keys: "b", run: wrap("**", "**", "bold text") },
  { label: "Italic", icon: Italic, keys: "i", run: wrap("*", "*", "italic text") },
  { label: "Heading", icon: Heading2, run: prefix(() => "## ") },
  { label: "Link", icon: Link2, keys: "k", run: (area) => { const chosen = area.value.slice(area.selectionStart, area.selectionEnd) || "link text"; const start = area.selectionStart; editField(area, start, area.selectionEnd, `[${chosen}](https://)`, [start + chosen.length + 3, start + chosen.length + 11]); } },
  { label: "Code", icon: Code, run: (area) => (area.value.slice(area.selectionStart, area.selectionEnd).includes("\n") ? wrap("```\n", "\n```", "code") : wrap("`", "`", "code"))(area) },
  { label: "Quote", icon: Quote, run: prefix(() => "> ") },
  { label: "Bulleted list", icon: List, run: prefix(() => "- ") },
  { label: "Numbered list", icon: ListOrdered, run: prefix((index) => index + 1 + ". ") },
  { label: "Checklist", icon: ListTodo, run: prefix(() => "- [ ] ") },
  { label: "Table", icon: Table, run: (area) => { const start = area.selectionStart; const table = "\n| Column | Column |\n| --- | --- |\n| Cell | Cell |\n"; editField(area, start, area.selectionEnd, table, [start + 3, start + 9]); } },
];

export function MarkdownTool({ tool }: { tool: Tool }) {
  const editor = tool.slug === "markdown-editor";
  const [source, setSource] = useState(() => editor ? (localStorage.getItem(storageKey) ?? sample) : sample);
  const [view, setView] = useState<"write" | "preview">("write");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: ".md,.markdown,.txt,text/markdown,text/plain", allows: isMarkdown, onFiles: ([file]) => { void file.text().then(setSource); } });
  const deferred = useDeferredValue(source);
  const html = useMemo(() => markdownToHtml(deferred, { gfm: true, breaks: false, headingIds: true, document: true }), [deferred]);
  // The preview frame can't see the app's theme, so it gets dark styles to match (forced, or following the system).
  const { theme } = useWorkspace();
  const preview = useMemo(() => {
    const dark = "body{background:#15201c;color:#e6ede8}a{color:#c6ed85}pre,code{background:#1c2a25!important}th,td{border-color:#44594f!important}blockquote{border-color:#44594f!important;color:#a9bdb0!important}";
    const style = theme === "dark" ? `<style>${dark}</style>` : theme === "system" ? `<style>@media (prefers-color-scheme: dark){${dark}}</style>` : "";
    return html.replace("<head>", '<head>\n<base target="_blank">').replace("</head>", style + "</head>");
  }, [html, theme]);
  const stats = useMemo(() => textStats(deferred), [deferred]);
  const name = filenameFor(source);

  useEffect(() => {
    if (!editor) return;
    // The draft stays on this device between visits.
    const timer = setTimeout(() => { try { localStorage.setItem(storageKey, source); } catch { /* storage full or blocked */ } }, 400);
    return () => clearTimeout(timer);
  }, [editor, source]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const action = actions.find((candidate) => candidate.keys === event.key.toLowerCase());
    if (!action) return;
    event.preventDefault();
    action.run(event.currentTarget);
  };
  const tab = (active: boolean) => cx("flex min-h-11 flex-1 items-center justify-center rounded-lg font-semibold", active ? "bg-surface text-ink shadow-sm" : "text-muted");

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <div role="group" aria-label="View" className="flex gap-1 rounded-xl border border-line bg-surface-2 p-1 lg:hidden">
      <button type="button" className={tab(view === "write")} aria-pressed={view === "write"} onClick={() => setView("write")}>Write</button>
      <button type="button" className={tab(view === "preview")} aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview</button>
    </div>
    <div className={cx("grid grid-cols-[minmax(0,1fr)] gap-3", editor ? "lg:grid-cols-2" : "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]")}>
      <Panel className={cx(view === "preview" && "max-lg:hidden")}>
        <PanelHeader as="div" title={<label htmlFor="markdown-source">Markdown</label>}>
          <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open</button>
          <button type="button" className={linkButton} onClick={() => setSource(sample)}>Sample</button>
          <button type="button" className={linkButton} disabled={!source} onClick={() => { setSource(""); areaRef.current?.focus(); }}>Clear</button>
        </PanelHeader>
        {editor && <div role="toolbar" aria-label="Formatting" aria-controls="markdown-source" className="flex flex-wrap gap-0.5 border-b border-line px-2 py-1">
          {actions.map((action) => <button key={action.label} type="button" className={button("ghost")} title={action.label + (action.keys ? ` (Ctrl+${action.keys.toUpperCase()})` : "")} aria-label={action.label}
            onClick={() => areaRef.current && action.run(areaRef.current)}><action.icon aria-hidden="true" /></button>)}
        </div>}
        <textarea ref={areaRef} id="markdown-source" className={editorClasses({ height: "h-[clamp(20rem,62svh,46rem)]" })} spellCheck value={source} onKeyDown={editor ? onKeyDown : undefined}
          onChange={(event) => setSource(event.target.value)} placeholder="Write Markdown here: # Heading, **bold**, - list…" />
        <p className={cx(subtle, "border-t border-line px-4 py-2 tabular-nums")}>{stats.words.toLocaleString()} words · {stats.characters.toLocaleString()} characters{editor && " · Draft saved on this device"}</p>
      </Panel>
      <Panel className={cx(view === "write" && "max-lg:hidden")}>
        <PanelHeader title="Preview">
          <CopyButton text={source ? markdownToHtml(source, { gfm: true, breaks: false, headingIds: true, document: false }) : null} label="Copy HTML" />
          <button type="button" className={button("secondary")} disabled={!source} onClick={() => downloadText(source, "text/markdown;charset=utf-8", name + ".md")}><Download aria-hidden="true" />.md</button>
          <button type="button" className={button("primary")} disabled={!source} onClick={() => downloadText(html, "text/html;charset=utf-8", name + ".html")}><Download aria-hidden="true" />.html</button>
        </PanelHeader>
        {/* No scripts run in the preview; links open in a new tab. */}
        <iframe title="Markdown preview" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={preview} className="block h-[clamp(20rem,62svh,46rem)] w-full border-0 bg-surface" />
        <p className={cx(subtle, "border-t border-line px-4 py-2")}>GitHub-flavored Markdown: tables, task lists, strikethrough, and links.</p>
      </Panel>
    </div>
  </div>;
}
