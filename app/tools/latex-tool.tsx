"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  Bold, CircleAlert, Download, FileArchive, FileImage, FilePlus, FileText, FolderOpen, Hash, Image as ImageIcon, Italic, Link2, List, ListOrdered,
  LoaderCircle, MessageSquareQuote, Minus, Omega, Percent, Play, Plus, Quote, Radical, SquareFunction, Table, TriangleAlert, Type, Upload, X,
} from "lucide-react";
import type { Tool } from "@/lib/tools";
import {
  compilerFiles, isTextPath, latexEngineVersion, mainFile, newProject, outline, parseTexLog, safeProjectPath, snippets, symbols,
  templates, type LatexEngine, type LatexFile, type LatexIssue, type LatexProject, type TemplateId,
} from "@/lib/latex";
import { useStorageReady, useStored, writeStored } from "../local-store";
import { deleteProject, listProjects, loadProject, saveProject } from "../latex-store";
import { button, cx, Panel, PanelHeader, Segmented, subtle, Switch } from "../ui";
import { useFileIntake } from "./file-intake";
import type { LatexEditor } from "./latex-codemirror";
import { usePdfRenderer } from "./pdf-preview";
import { downloadBlob, downloadZip } from "./workspace-panels";

const lastKey = "svakit-latex-last", autoKey = "svakit-latex-auto";
/**
 * The code and the PDF grow to fill their panels (at least this tall). The two panels share a grid row, so whichever
 * is taller sets the height and both footers end on the same line.
 */
const pane = "min-h-[clamp(24rem,68svh,52rem)] flex-1";

type EngineState = { status: "idle" } | { status: "loading"; loaded: number; total: number } | { status: "ready" } | { status: "failed"; message: string };
type Compiled = { pdf: ArrayBuffer | null; log: string; issues: LatexIssue[]; ms: number };

/** The busytex worker: started on the first compile, kept for the rest of the visit. */
function useLatexEngine() {
  const worker = useRef<Worker | null>(null);
  const waiting = useRef(new Map<number, (result: { pdf: ArrayBuffer | null; log: string }) => void>());
  const next = useRef(1);
  const [state, setState] = useState<EngineState>({ status: "idle" });
  const failAll = useCallback((message: string) => {
    setState({ status: "failed", message });
    for (const resolve of waiting.current.values()) resolve({ pdf: null, log: message });
    waiting.current.clear();
    worker.current?.terminate();
    worker.current = null;
  }, []);
  const ensure = useCallback(() => {
    if (worker.current) return worker.current;
    const created = new Worker(`/latex-worker.js?engine=${latexEngineVersion}`);
    created.onmessage = ({ data }) => {
      if (data.type === "progress") setState({ status: "loading", loaded: data.loaded, total: data.total });
      else if (data.type === "ready") setState({ status: "ready" });
      else if (data.type === "error") failAll(data.message);
      else if (data.type === "result") {
        waiting.current.get(data.id)?.({ pdf: data.pdf, log: data.log ?? "" });
        waiting.current.delete(data.id);
      }
    };
    created.onerror = (event) => { event.preventDefault(); failAll("The LaTeX engine stopped. This can happen when the device runs out of memory."); };
    worker.current = created;
    setState({ status: "loading", loaded: 0, total: 0 });
    created.postMessage({ type: "start" });
    return created;
  }, [failAll]);
  useEffect(() => () => worker.current?.terminate(), []);
  const compile = useCallback((files: LatexFile[], main: string, engine: LatexEngine, project: string) => new Promise<{ pdf: ArrayBuffer | null; log: string }>((resolve) => {
    const target = ensure();
    const id = next.current++;
    waiting.current.set(id, resolve);
    target.postMessage({ type: "compile", id, engine, main, project, files: compilerFiles(files) });
  }), [ensure]);
  return { state, compile, retry: () => { setState({ status: "idle" }); ensure(); } };
}

const actions: { label: string; icon: typeof Bold; keys?: string; run: (editor: LatexEditor) => void }[] = [
  { label: "Bold", icon: Bold, keys: "B", run: (editor) => editor.wrap(...snippets.bold) },
  { label: "Italic", icon: Italic, keys: "I", run: (editor) => editor.wrap(...snippets.italic) },
  { label: "Section", icon: Type, run: (editor) => editor.wrap(...snippets.section) },
  { label: "Bulleted list", icon: List, run: (editor) => editor.wrap(...snippets.itemize) },
  { label: "Numbered list", icon: ListOrdered, run: (editor) => editor.wrap(...snippets.enumerate) },
  { label: "Inline math", icon: Radical, run: (editor) => editor.wrap(...snippets.inlineMath) },
  { label: "Equation", icon: SquareFunction, run: (editor) => editor.wrap(...snippets.equation) },
  { label: "Figure", icon: ImageIcon, run: (editor) => editor.wrap(...snippets.figure) },
  { label: "Table", icon: Table, run: (editor) => editor.wrap(...snippets.table) },
  { label: "Link", icon: Link2, run: (editor) => editor.wrap(...snippets.link) },
  { label: "Citation", icon: Quote, run: (editor) => editor.wrap(...snippets.cite) },
  { label: "Reference", icon: Hash, run: (editor) => editor.wrap(...snippets.ref) },
  { label: "Comment or uncomment", icon: Percent, keys: "/", run: (editor) => editor.comment() },
];

const iconButton = "grid size-8 shrink-0 place-items-center rounded-lg text-ink/85 hover:bg-surface-2 hover:text-ink disabled:opacity-40 [&_svg]:size-[1.05rem]";
const megabytes = (bytes: number) => Math.round(bytes / 1048576);
const fileSize = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(1) + " MB";
const slug = (name: string) => name.trim().replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "document";

export function LatexTool({ tool }: { tool: Tool }) {
  const engine = useLatexEngine();
  const [project, setProject] = useState<LatexProject | null>(null);
  const [active, setActive] = useState("main.tex");
  const [compiled, setCompiled] = useState<Compiled | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"write" | "preview">("write");
  const [projects, setProjects] = useState<LatexProject[] | null>(null);
  const [notice, setNotice] = useState("");
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [zoom, setZoom] = useState(1);
  const [editor, setEditor] = useState<LatexEditor | null>(null);
  const editorBox = useRef<HTMLDivElement>(null);
  const importing = useRef(false);
  const again = useRef(false);
  /** A line to show once a file opens (jumping to an error in another file). */
  const pendingLine = useRef<number | null>(null);
  const storageReady = useStorageReady();
  const auto = useStored(autoKey) !== "off";

  // Open the last project (or a new article) once the browser's storage is readable.
  useEffect(() => {
    let live = true;
    void (async () => {
      let opened: LatexProject | undefined;
      try { const last = localStorage.getItem(lastKey); if (last) opened = await loadProject(last); } catch { /* No storage. */ }
      if (!live) return;
      const start = opened ?? newProject("article", crypto.randomUUID(), Date.now());
      setProject(start);
      setActive(mainFile(start.files, start.main) ?? start.files[0]?.path ?? "main.tex");
    })();
    return () => { live = false; };
  }, []);

  // Saved on this device a moment after each change.
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      void saveProject(project).then(() => writeStored(lastKey, project.id)).catch(() => setNotice("This browser couldn’t save the project. It stays open until you close the page."));
    }, 500);
    return () => clearTimeout(timer);
  }, [project]);

  const update = useCallback((change: (current: LatexProject) => LatexProject) => {
    setProject((current) => current && { ...change(current), updated: Date.now() });
  }, []);
  const file = project?.files.find((entry) => entry.path === active);
  const source = file?.text ?? "";
  const editable = file?.text !== undefined;
  const main = project ? mainFile(project.files, project.main) : undefined;
  const sections = editable ? outline(source) : [];

  // The code editor (CodeMirror, loaded only on this page) is created once the project is open.
  const activeRef = useRef(active);
  const compileRef = useRef<() => void>(() => {});
  useEffect(() => { activeRef.current = active; });
  const hasProject = !!project;
  useEffect(() => {
    if (!hasProject || !editorBox.current) return;
    let created: LatexEditor | null = null;
    let live = true;
    void import("./latex-codemirror").then(({ createLatexEditor }) => {
      if (!live || !editorBox.current) return;
      created = createLatexEditor(editorBox.current, {
        onChange: (text) => update((current) => ({ ...current, files: current.files.map((entry) => entry.path === activeRef.current ? { ...entry, text } : entry) })),
        onCursor: (line, column) => setCursor({ line, column }),
        onCompile: () => compileRef.current(),
      });
      setEditor(created);
    });
    return () => { live = false; created?.destroy(); setEditor(null); };
  }, [hasProject, update]);

  // A different file or project: show it in the editor (its text is read once, then the editor owns it).
  const projectId = project?.id;
  const sourceRef = useRef(source);
  useEffect(() => { sourceRef.current = source; });
  useEffect(() => {
    if (!editor || !editable) return;
    editor.open(active, sourceRef.current);
    if (pendingLine.current) { editor.goToLine(pendingLine.current); pendingLine.current = null; }
  }, [editor, active, projectId, editable]);

  const compile = async () => {
    if (!project || !main) return;
    if (busy) { again.current = true; return; }
    setBusy(true);
    compiledFiles.current = project.files;
    const started = performance.now();
    const result = await engine.compile(project.files, main, project.engine, project.id);
    const parsed = parseTexLog(result.log, main);
    // A failed compile always shows at least one error, and the last PDF that compiled stays in view.
    const issues: LatexIssue[] = result.pdf || parsed.some((issue) => issue.severity === "error") ? parsed
      : [{ severity: "error", message: "The document didn’t compile. See the full log for details." }, ...parsed];
    setCompiled((previous) => ({ pdf: result.pdf ?? previous?.pdf ?? null, log: result.log, issues, ms: performance.now() - started }));
    setBusy(false);
  };
  // The files the last compile used, so Auto only reacts to edits made since.
  const compiledFiles = useRef<LatexFile[] | null>(null);
  // Effects and the editor's Ctrl+Enter call the latest compile (it changes with every edit).
  const latestCompile = useRef(compile);
  useEffect(() => { latestCompile.current = compile; compileRef.current = () => void compile(); });
  const failed = compiled ? !!compiled.issues.find((issue) => issue.severity === "error") : false;

  // Compile errors and warnings appear in the editor's gutter, on the lines they name.
  useEffect(() => { if (editor && editable) editor.showIssues(compiled?.issues ?? [], active); }, [editor, compiled, active, editable, projectId]);

  // A change made while compiling is compiled right after.
  useEffect(() => {
    if (!busy && again.current) { again.current = false; void latestCompile.current(); }
  }, [busy]);

  // Auto compile: only once the engine is downloaded (the first compile is always a click), and only after edits.
  const files = project?.files;
  useEffect(() => {
    if (!auto || engine.state.status !== "ready" || !files || files === compiledFiles.current) return;
    const timer = setTimeout(() => void latestCompile.current(), 1200);
    return () => clearTimeout(timer);
  }, [auto, engine.state.status, files]);

  const addFiles = useCallback(async (incoming: File[], asNewProject: boolean) => {
    const added: LatexFile[] = [];
    for (const upload of incoming) {
      if (/\.zip$/i.test(upload.name)) {
        const { openArchive, extract } = await import("@/lib/files/archive");
        try {
          const opened = openArchive(new Uint8Array(await upload.arrayBuffer()), upload.name);
          // A ZIP with everything inside one folder: drop that folder from the paths.
          const paths = opened.archive.entries.filter((entry) => !entry.dir).map((entry) => entry.path);
          const shared = paths.length && paths.every((path) => path.includes("/") && path.split("/")[0] === paths[0].split("/")[0]) ? paths[0].split("/")[0] + "/" : "";
          for (const entry of opened.archive.entries) {
            if (entry.dir || entry.encrypted || /(^|\/)(__MACOSX|\.DS_Store)/.test(entry.path)) continue;
            const path = safeProjectPath(entry.path.slice(shared.length));
            if (!path) continue;
            const bytes = extract(opened, entry);
            added.push(isTextPath(path) ? { path, text: new TextDecoder().decode(bytes) } : { path, data: bytes });
          }
        } catch { setNotice(`${upload.name} couldn’t be opened as a ZIP file.`); }
        continue;
      }
      const path = safeProjectPath(upload.name);
      if (!path) continue;
      added.push(isTextPath(path) ? { path, text: await upload.text() } : { path, data: new Uint8Array(await upload.arrayBuffer()) });
    }
    if (!added.length) return;
    if (asNewProject) {
      const name = incoming[0].name.replace(/\.(zip|tex)$/i, "") || "Imported project";
      const created: LatexProject = { id: crypto.randomUUID(), name, main: mainFile(added) ?? added[0].path, files: added, engine: "pdftex", updated: Date.now() };
      setProject(created);
      setActive(mainFile(created.files, created.main) ?? created.files[0].path);
      setCompiled(null);
      setNotice(`Imported ${added.length} ${added.length === 1 ? "file" : "files"} into a new project.`);
      return;
    }
    update((current) => {
      const merged = [...current.files.filter((entry) => !added.some((item) => item.path === entry.path)), ...added];
      return { ...current, files: merged, main: mainFile(merged, current.main) ?? current.main };
    });
    setNotice(`Added ${added.map((item) => item.path).join(", ")}.`);
  }, [update]);

  const intake = useFileIntake({
    slug: tool.slug, multiple: true, accept: ".tex,.bib,.sty,.cls,.bst,.zip,image/png,image/jpeg,application/pdf,.eps",
    allows: (candidate) => /\.(tex|bib|sty|cls|bst|zip|png|jpe?g|pdf|eps|txt|csv)$/i.test(candidate.name),
    onFiles: (incoming) => { const asNew = importing.current; importing.current = false; void addFiles(incoming, asNew); },
  });

  const goToLine = (target: number, path = active) => {
    setView("write");
    if (path !== active && project?.files.some((entry) => entry.path === path)) { pendingLine.current = target; setActive(path); return; }
    editor?.goToLine(target);
  };

  // --- Files ---
  const newFile = () => {
    const name = window.prompt("Name of the new file (for example chapter1.tex or references.bib)", "chapter.tex");
    if (!name || !project) return;
    const path = safeProjectPath(/\.\w+$/.test(name) ? name : name + ".tex");
    if (!path || !isTextPath(path)) { setNotice("Use a text file name such as chapter1.tex, references.bib, or style.sty."); return; }
    if (project.files.some((entry) => entry.path === path)) { setActive(path); return; }
    update((current) => ({ ...current, files: [...current.files, { path, text: "" }] }));
    setActive(path);
  };
  const removeFile = (path: string) => {
    if (!project || !window.confirm(`Remove ${path} from this project?`)) return;
    update((current) => {
      const remaining = current.files.filter((entry) => entry.path !== path);
      return { ...current, files: remaining, main: mainFile(remaining, current.main) ?? "" };
    });
    if (active === path) setActive(main && main !== path ? main : project.files.find((entry) => entry.path !== path)?.path ?? "");
  };

  // --- Projects ---
  const openProjects = () => { void listProjects().then(setProjects).catch(() => setProjects([])); };
  const switchTo = (next: LatexProject) => {
    setProject(next);
    setActive(mainFile(next.files, next.main) ?? next.files[0]?.path ?? "");
    setCompiled(null);
    setProjects(null);
  };
  const create = (template: TemplateId) => { switchTo(newProject(template, crypto.randomUUID(), Date.now())); setNotice(`New ${templates[template].name.toLowerCase()} project.`); };
  const remove = async (target: LatexProject) => {
    if (!window.confirm(`Delete the project “${target.name}”? This can’t be undone.`)) return;
    await deleteProject(target.id).catch(() => {});
    if (target.id === project?.id) create("article");
    openProjects();
  };

  if (!project) return <div className="grid min-h-80 place-items-center text-muted"><LoaderCircle className="size-6 animate-spin" aria-label="Opening your project" /></div>;

  const exportZip = () => void downloadZip(project.files.map((entry) => ({ name: entry.path, data: entry.text ?? entry.data ?? "" })), slug(project.name) + ".zip");
  const downloadPdf = () => compiled?.pdf && downloadBlob(new Blob([compiled.pdf], { type: "application/pdf" }), slug(project.name) + ".pdf");
  const errors = compiled?.issues.filter((issue) => issue.severity === "error").length ?? 0;
  const warnings = compiled?.issues.filter((issue) => issue.severity === "warning").length ?? 0;
  const tab = (on: boolean) => cx("flex min-h-11 flex-1 items-center justify-center rounded-lg font-semibold", on ? "bg-surface text-ink shadow-sm" : "text-muted");
  const fileIssues = (path: string) => compiled?.issues.filter((issue) => issue.severity === "error" && (issue.file ?? main) === path).length ?? 0;

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    {/* Project bar: name, projects, new, import, export. */}
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="latex-project-name">Project name</label>
      <input id="latex-project-name" className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 font-semibold sm:w-64" value={project.name}
        onChange={(event) => update((current) => ({ ...current, name: event.target.value }))} />
      <button type="button" className={button("secondary")} onClick={openProjects}><FolderOpen aria-hidden="true" />Projects</button>
      <NewProjectMenu onCreate={create} />
      <button type="button" className={button("secondary")} onClick={() => { importing.current = true; intake.pick(); }}><Upload aria-hidden="true" />Import</button>
      <button type="button" className={button("secondary")} onClick={exportZip}><FileArchive aria-hidden="true" />Export ZIP</button>
    </div>
    {notice && <p role="status" className="flex items-start justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm">
      <span>{notice}</span><button type="button" aria-label="Dismiss" className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-surface-2" onClick={() => setNotice("")}><X className="size-4" aria-hidden="true" /></button>
    </p>}
    {projects && <ProjectsDialog projects={projects} current={project.id} onOpen={switchTo} onDelete={(target) => void remove(target)} onClose={() => setProjects(null)} />}

    <div role="group" aria-label="View" className="flex gap-1 rounded-xl border border-line bg-surface-2 p-1 lg:hidden">
      <button type="button" className={tab(view === "write")} aria-pressed={view === "write"} onClick={() => setView("write")}>Write</button>
      <button type="button" className={tab(view === "preview")} aria-pressed={view === "preview"} onClick={() => setView("preview")}>
        PDF{errors > 0 && <span className="ms-1.5 rounded-full bg-danger-soft px-1.5 text-xs text-danger">{errors}</span>}
      </button>
    </div>

    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      {/* Editor: files and outline in a sidebar (wide screens), the code, and a status bar. */}
      <Panel className={cx("@container flex flex-col", view === "preview" && "max-lg:hidden")}>
        {/* The sidebar appears when the panel (not the screen) is at least 50rem wide, so the code keeps ~600px or more. */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] @[50rem]:grid-cols-[12rem_minmax(0,1fr)]">
        <aside aria-label="Project" className="hidden min-h-0 flex-col border-e border-line bg-surface-2/50 @[50rem]:flex">
          <div className="flex items-center justify-between px-3 pt-2.5 pb-1">
            <h2 className="text-xs font-bold tracking-wide text-muted uppercase">Files</h2>
            <div className="-me-1.5 flex">
              <button type="button" className={iconButton} aria-label="New file" title="New file" onClick={newFile}><FilePlus aria-hidden="true" /></button>
              <button type="button" className={iconButton} aria-label="Upload files (images, .bib, .tex, .zip)" title="Upload files (images, .bib, .tex, .zip)" onClick={intake.pick}><Upload aria-hidden="true" /></button>
            </div>
          </div>
          <ul className="grid gap-0.5 px-1.5">{project.files.map((entry) => {
            const Icon = entry.text === undefined ? FileImage : FileText;
            const issues = fileIssues(entry.path);
            return <li key={entry.path} className={cx("group flex items-center rounded-lg", entry.path === active ? "bg-surface-3" : "hover:bg-surface-2")}>
              <button type="button" aria-current={entry.path === active ? "true" : undefined} onClick={() => setActive(entry.path)}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-2 px-2 text-start text-sm font-semibold">
                <Icon className="size-4 shrink-0 text-muted" aria-hidden="true" />
                <span className="truncate">{entry.path}</span>
                {entry.path === main && <span className="rounded bg-surface px-1 text-[0.65rem] font-bold text-muted uppercase">Main</span>}
                {issues > 0 && <span className="ms-auto rounded-full bg-danger-soft px-1.5 text-xs text-danger" aria-label={`${issues} ${issues === 1 ? "error" : "errors"}`}>{issues}</span>}
              </button>
              {entry.path !== main && <button type="button" aria-label={`Remove ${entry.path}`} title={`Remove ${entry.path}`} onClick={() => removeFile(entry.path)}
                className="grid size-8 shrink-0 place-items-center rounded-md text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-ink"><X className="size-3.5" aria-hidden="true" /></button>}
            </li>;
          })}</ul>
          {sections.length > 0 && <>
            <h2 className="mt-3 px-3 pb-1 text-xs font-bold tracking-wide text-muted uppercase">Outline</h2>
            <ol className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">{sections.map((item) => <li key={item.line}>
              <button type="button" onClick={() => goToLine(item.line)} style={{ paddingInlineStart: `${0.5 + Math.max(0, item.level - 2) * 0.75}rem` }}
                className={cx("block min-h-8 w-full truncate rounded-md pe-2 text-start text-sm hover:bg-surface-2", cursor.line >= item.line && (sections.find((other) => other.line > item.line)?.line ?? Infinity) > cursor.line ? "font-semibold text-ink" : "text-muted")}>
                {item.title}
              </button>
            </li>)}</ol>
          </>}
        </aside>

        <div className="flex min-w-0 flex-col">
          {/* Narrower screens: files and sections as menus. */}
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-2 py-1.5 @[50rem]:hidden">
            <label className="flex min-w-0 items-center gap-1.5 text-sm"><span className="sr-only">File</span>
              <select className="min-h-9 max-w-56 ps-2.5 font-semibold" value={active} onChange={(event) => setActive(event.target.value)}>
                {project.files.map((entry) => <option key={entry.path} value={entry.path}>{entry.path}{entry.path === main ? " (main)" : ""}</option>)}
              </select>
            </label>
            {sections.length > 0 && <label className="flex min-w-0 items-center text-sm"><span className="sr-only">Jump to section</span>
              <select className="min-h-9 max-w-52 ps-2.5" value="" onChange={(event) => event.target.value && goToLine(Number(event.target.value))}>
                <option value="">Sections…</option>
                {sections.map((item) => <option key={item.line} value={item.line}>{" ".repeat(Math.max(0, item.level - 2))}{item.title}</option>)}
              </select>
            </label>}
            <div className="ms-auto flex">
              <button type="button" className={iconButton} aria-label="New file" title="New file" onClick={newFile}><FilePlus aria-hidden="true" /></button>
              <button type="button" className={iconButton} aria-label="Upload files" title="Upload files (images, .bib, .tex, .zip)" onClick={intake.pick}><Upload aria-hidden="true" /></button>
              {active !== main && <button type="button" className={iconButton} aria-label={`Remove ${active}`} title={`Remove ${active}`} onClick={() => removeFile(active)}><X aria-hidden="true" /></button>}
            </div>
          </div>
          <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-px border-b border-line px-1.5 py-1">
            {actions.map((item) => <button key={item.label} type="button" className={iconButton} disabled={!editor || !editable}
              title={item.label + (item.keys ? ` (Ctrl+${item.keys})` : "")} aria-label={item.label} onClick={() => editor && item.run(editor)}><item.icon aria-hidden="true" /></button>)}
            <SymbolMenu onPick={(text) => editor?.insert(text)} />
          </div>
          <div className={cx(pane, "relative")}>
            <div ref={editorBox} className={cx("absolute inset-0", !editable && "invisible")} />
            {!editor && editable && <div className="absolute inset-0 grid place-items-center text-muted"><LoaderCircle className="size-5 animate-spin" aria-label="Loading the editor" /></div>}
            {!editable && <div className="absolute inset-0 grid place-items-center p-6 text-center text-muted">
              {file ? <p><span className="font-semibold text-ink">{file.path}</span> ({fileSize(file.data?.length ?? 0)})<br />Included when the document compiles, for example with <code>\includegraphics{"{"}{file.path}{"}"}</code>.</p> : <p>Choose a file.</p>}
            </div>}
          </div>
          <p className={cx(subtle, "flex min-h-12 items-center gap-4 overflow-hidden border-t border-line px-3 whitespace-nowrap tabular-nums")}>
            <span className="min-w-0 truncate font-semibold text-ink">{active}</span>
            {editable && <span>Ln {cursor.line}, Col {cursor.column}</span>}
            <span className="ms-auto hidden sm:inline">Saved on this device</span>
          </p>
        </div>
        </div>
      </Panel>

      <Panel className={cx("flex flex-col", view === "write" && "max-lg:hidden")}>
        <PanelHeader as="div" title="PDF">
          <button type="button" className={button("primary")} disabled={busy || !main || engine.state.status === "loading"} onClick={() => void compile()}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}{busy ? "Compiling…" : "Compile"}
          </button>
        </PanelHeader>
        {/* Compile settings in a toolbar row, like the editor's formatting row beside it. */}
        <div className="flex items-center gap-3 border-b border-line px-2 py-1">
          <div className="w-48"><Segmented label="TeX engine" hideLabel value={project.engine} onChange={(value) => update((current) => ({ ...current, engine: value }))}
            options={[["pdftex", "pdfLaTeX"], ["xetex", "XeLaTeX"]]} /></div>
          <label className="ms-auto flex min-h-10 items-center gap-2 px-1 text-sm font-semibold">
            <span>Auto compile</span><Switch checked={storageReady ? auto : undefined} onChange={(on) => writeStored(autoKey, on ? null : "off")} />
          </label>
        </div>
        <Preview compiled={compiled} state={engine.state} busy={busy} zoom={zoom} onRetry={engine.retry} onCompile={() => void compile()} hasMain={!!main} />
        <div className="flex min-h-12 items-center gap-2 border-t border-line px-2">
          <div className="flex shrink-0 items-center">
            <button type="button" className={iconButton} aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((value) => Math.max(0.5, Math.round((value - 0.25) * 100) / 100))}><Minus aria-hidden="true" /></button>
            <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
            <button type="button" className={iconButton} aria-label="Zoom in" title="Zoom in" disabled={zoom >= 2} onClick={() => setZoom((value) => Math.min(2, Math.round((value + 0.25) * 100) / 100))}><Plus aria-hidden="true" /></button>
          </div>
          {compiled && <IssueSummary compiled={compiled} errors={errors} warnings={warnings} onGo={(issue) => issue.line && goToLine(issue.line, issue.file)} />}
          <button type="button" className={button("secondary", "ms-auto shrink-0", "sm")} disabled={!compiled?.pdf} onClick={downloadPdf}><Download aria-hidden="true" />PDF</button>
        </div>
      </Panel>
    </div>
    <p className={subtle}>
      {failed && compiled?.pdf && "The PDF shows the last version that compiled. "}
      Compiled on this device by TeX Live 2023 (<a href="/licenses/texlive-busytex-GPL-2.0.txt" className="underline underline-offset-2">busytex, GPL</a>), with PGF/TikZ (<a href="/licenses/pgf-LPPL-1.3c.txt" className="underline underline-offset-2">LPPL</a>). Shortcuts: Ctrl+Enter compiles, Ctrl+F finds and replaces, Ctrl+Space suggests commands, Ctrl+/ comments.
    </p>
  </div>;
}

function NewProjectMenu({ onCreate }: { onCreate: (template: TemplateId) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  return <div ref={box} className="relative">
    <button type="button" className={button("secondary")} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}><FilePlus aria-hidden="true" />New</button>
    {open && <div className="absolute start-0 top-full z-20 mt-1 grid w-48 gap-0.5 rounded-xl border border-line bg-surface p-1 shadow-lg">
      {(Object.keys(templates) as TemplateId[]).map((id) => <button key={id} type="button" className="min-h-10 rounded-lg px-3 text-start text-sm font-semibold hover:bg-surface-2"
        onClick={() => { setOpen(false); onCreate(id); }}>{templates[id].name}</button>)}
    </div>}
  </div>;
}

function SymbolMenu({ onPick }: { onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  return <div ref={box} className="relative">
    <button type="button" className={iconButton} aria-label="Symbols" title="Symbols" aria-expanded={open} onClick={() => setOpen(!open)}><Omega aria-hidden="true" /></button>
    {open && <div className="absolute end-0 top-full z-20 mt-1 grid w-72 grid-cols-8 gap-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-lg sm:start-0 sm:end-auto">
      {symbols.map(([glyph, command]) => <button key={command} type="button" title={command} aria-label={command} className="grid size-8 place-items-center rounded-md text-base hover:bg-surface-2"
        onClick={() => { onPick(command.endsWith("}") || command.startsWith("^") || command.startsWith("_") ? command : command + " "); setOpen(false); }}>{glyph}</button>)}
    </div>}
  </div>;
}

function ProjectsDialog({ projects, current, onOpen, onDelete, onClose }: {
  projects: LatexProject[]; current: string; onOpen: (project: LatexProject) => void; onDelete: (project: LatexProject) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onClose={onClose} aria-labelledby="latex-projects-title" className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink backdrop:bg-black/40">
    <div className="flex items-center justify-between border-b border-line px-4 py-2">
      <h2 id="latex-projects-title" className="font-bold">Projects on this device</h2>
      <button type="button" aria-label="Close" className="grid size-10 place-items-center rounded-lg hover:bg-surface-2" onClick={() => dialog.current?.close()}><X className="size-4" aria-hidden="true" /></button>
    </div>
    {projects.length ? <ul className="max-h-[60svh] divide-y divide-line overflow-auto">{projects.map((item) => <li key={item.id} className="flex items-center gap-2 px-2 py-1.5">
      <button type="button" className="flex min-h-11 min-w-0 flex-1 flex-col items-start rounded-lg px-2 text-start hover:bg-surface-2" onClick={() => onOpen(item)}>
        <span className="truncate font-semibold">{item.name}{item.id === current && <span className="ms-2 text-xs font-normal text-muted">Open now</span>}</span>
        <span className="text-xs text-muted">{item.files.length} {item.files.length === 1 ? "file" : "files"} · {new Date(item.updated).toLocaleString()}</span>
      </button>
      <button type="button" className={button("ghost")} aria-label={`Delete ${item.name}`} title={`Delete ${item.name}`} onClick={() => onDelete(item)}><X aria-hidden="true" /></button>
    </li>)}</ul> : <p className="p-4 text-sm text-muted">No saved projects yet. Projects are saved here as you edit.</p>}
  </dialog>;
}

function IssueSummary({ compiled, errors, warnings, onGo }: { compiled: Compiled; errors: number; warnings: number; onGo: (issue: LatexIssue) => void }) {
  return <details className="group relative min-w-0">
    <summary title={`Compiled in ${(compiled.ms / 1000).toFixed(1)} s`} className={cx("flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 text-sm font-semibold whitespace-nowrap hover:bg-surface-2", errors ? "text-danger" : "text-muted")}>
      {errors ? <CircleAlert className="size-4" aria-hidden="true" /> : warnings ? <TriangleAlert className="size-4" aria-hidden="true" /> : <MessageSquareQuote className="size-4" aria-hidden="true" />}
      {errors} {errors === 1 ? "error" : "errors"} · {warnings} {warnings === 1 ? "warning" : "warnings"}
    </summary>
    {/* Opens upward over the PDF, so the footer keeps its height. */}
    <div className="absolute start-0 bottom-full z-20 mb-2 grid max-h-80 w-[min(34rem,calc(100vw-2rem))] gap-1 overflow-auto rounded-xl border border-line bg-surface p-2 shadow-lg">
      {compiled.issues.length === 0 && <p className="px-2 py-1 text-sm text-muted">No errors or warnings.</p>}
      {compiled.issues.map((issue, index) => <button key={index} type="button" disabled={!issue.line} onClick={() => onGo(issue)}
        className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-start text-sm enabled:hover:bg-surface-2">
        {issue.severity === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Error" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Warning" />}
        <span className="min-w-0 break-words">{issue.line && <span className="font-semibold">{issue.file} line {issue.line}: </span>}{issue.message}</span>
      </button>)}
      <details className="mt-1">
        <summary className="cursor-pointer px-2 py-1 text-sm font-semibold text-muted">Full log</summary>
        <pre className="max-h-64 overflow-auto px-2 py-1 font-mono text-xs whitespace-pre-wrap">{compiled.log}</pre>
      </details>
    </div>
  </details>;
}

function Preview({ compiled, state, busy, zoom, onRetry, onCompile, hasMain }: {
  compiled: Compiled | null; state: EngineState; busy: boolean; zoom: number; onRetry: () => void; onCompile: () => void; hasMain: boolean;
}) {
  const height = pane;
  if (state.status === "failed") return <div className={cx(height, "grid place-items-center p-6 text-center")}>
    <div className="grid max-w-sm justify-items-center gap-3"><CircleAlert className="size-6 text-danger" aria-hidden="true" /><p>{state.message}</p>
      <button type="button" className={button("secondary")} onClick={onRetry}>Try again</button></div>
  </div>;
  if (state.status === "loading" && !compiled) {
    const percent = state.total ? Math.round(state.loaded / state.total * 100) : 0;
    return <div className={cx(height, "grid place-items-center p-6")} role="status">
      <div className="grid w-full max-w-sm gap-2 text-center">
        <p className="font-semibold">{state.total && state.loaded >= state.total ? "Starting TeX Live…" : "Downloading the LaTeX engine…"}</p>
        <span className="block h-2 overflow-clip rounded-full bg-surface-3"><span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: percent + "%" }} /></span>
        <p className="text-sm text-muted tabular-nums">{state.total ? `${megabytes(state.loaded)} of ${megabytes(state.total)} MB` : "Starting…"} · only needed once, your browser keeps it</p>
      </div>
    </div>;
  }
  if (!compiled) return <div className={cx(height, "grid place-items-center p-6 text-center")}>
    <div className="grid max-w-sm justify-items-center gap-3">
      <p className="font-semibold">{busy ? "Compiling…" : "Compile to see your PDF"}</p>
      <p className="text-sm text-muted">The first compile downloads TeX Live (about 190 MB) and your browser keeps it for next time. Your files never leave this device.</p>
      {!busy && <button type="button" className={button("primary")} disabled={!hasMain} onClick={onCompile}><Play aria-hidden="true" />Compile</button>}
    </div>
  </div>;
  if (!compiled.pdf) return <div className={cx(height, "grid place-items-center p-6 text-center text-muted")}>
    <p>The document didn’t compile yet. Open the errors below to see what to fix.</p>
  </div>;
  return <PdfPages bytes={compiled.pdf} zoom={zoom} className={height} busy={busy} />;
}

/** Every page of the PDF, drawn by pdf.js at the panel's width × zoom. */
function PdfPages({ bytes, zoom, className, busy }: { bytes: ArrayBuffer; zoom: number; className: string; busy: boolean }) {
  const document = usePdfRenderer(bytes);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const pages = document ? Math.min(document.numPages, 200) : 0;
  return <div ref={box} className={cx(className, "relative overflow-auto bg-stage p-3")} aria-busy={busy}>
    {document === null && <p className="p-4 text-center text-muted">This PDF couldn’t be shown. Download it to open it in another app.</p>}
    {document && width > 0 && <div className="grid justify-items-center gap-3" style={{ width: Math.max(width - 24, (width - 24) * zoom) }}>
      {Array.from({ length: pages }, (_, index) => <PdfPageCanvas key={index} document={document} index={index} width={Math.round((width - 24) * zoom)} />)}
    </div>}
  </div>;
}

function PdfPageCanvas({ document, index, width }: { document: PDFDocumentProxy; index: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let task: RenderTask | undefined;
    let live = true;
    void document.getPage(index + 1).then((page) => {
      const surface = canvas.current;
      if (!live || !surface) return;
      const base = page.getViewport({ scale: 1 });
      const scale = width / base.width;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: scale * ratio });
      surface.width = Math.round(viewport.width); surface.height = Math.round(viewport.height);
      surface.style.width = Math.round(base.width * scale) + "px"; surface.style.height = Math.round(base.height * scale) + "px";
      task = page.render({ canvas: surface, viewport });
      task.promise.catch(() => {});
    });
    return () => { live = false; task?.cancel(); };
  }, [document, index, width]);
  return <canvas ref={canvas} role="img" aria-label={`Page ${index + 1}`} className="bg-white shadow-sm" />;
}
