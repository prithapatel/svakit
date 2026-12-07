"use client";

import { useEffect, useRef, useState } from "react";
import { Play, RotateCcw, Trash2 } from "lucide-react";
import { button, cx, Panel, PanelHeader, subtle } from "../ui";
import { useTabs } from "./tabs";
import { editField, editorClass } from "./common";

type Log = { level: "log" | "info" | "warn" | "error" | "result"; text: string };

/**
 * The sandboxed page: user code runs in an iframe with allow-scripts but not allow-same-origin,
 * so it can't read this site, its storage, or other tabs. Console output is sent back with
 * postMessage, tagged with a per-run id.
 */
function sandboxDocument(html: string, css: string, js: string, runId: string) {
  const bridge = `<script>(function(){
  var id=${JSON.stringify(runId)};
  function fmt(v){ if (v instanceof Error) return v.name+": "+v.message; if (typeof v==="string") return v; try { var seen=new WeakSet(); return JSON.stringify(v,function(k,x){ if (typeof x==="object"&&x!==null){ if(seen.has(x)) return "[Circular]"; seen.add(x);} if (typeof x==="function") return "ƒ "+(x.name||"anonymous")+"()"; if (typeof x==="bigint") return x+"n"; if (x===undefined) return "undefined"; return x; },2); } catch(e) { return String(v); } }
  function send(level,args){ parent.postMessage({ playground:id, level:level, text:Array.prototype.map.call(args,fmt).join(" ") },"*"); }
  ["log","info","warn","error","debug"].forEach(function(level){ var original=console[level]; console[level]=function(){ send(level==="debug"?"log":level,arguments); original.apply(console,arguments); }; });
  var offset=__OFFSET__;
  window.addEventListener("error",function(e){ var line=e.lineno>offset?e.lineno-offset:0; send("error",[e.message+(line?" (JavaScript line "+line+")":"")]); });
  window.addEventListener("unhandledrejection",function(e){ send("error",["Unhandled promise rejection: "+fmt(e.reason)]); });
})();<\/script>`;
  const before = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${bridge}<style>${css}</style></head><body>${html}<script>`;
  const offset = (before.match(/\n/g) ?? []).length;
  return `${before.replace("__OFFSET__", String(offset))}${js.replace(/<\/script/gi, "<\\/script")}<\/script></body></html>`;
}

const starter = {
  html: `<main class="card">\n  <h1>Hello, playground</h1>\n  <p>Edit HTML, CSS, and JavaScript. The preview updates as you type.</p>\n  <button id="count">Clicked 0 times</button>\n</main>`,
  css: `body { font: 16px/1.5 system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #f4f4f5; }\n.card { background: white; padding: 2rem; border-radius: 1rem; box-shadow: 0 4px 24px rgb(0 0 0 / 0.08); }\nbutton { font: inherit; padding: .5rem 1rem; border-radius: .5rem; border: 0; background: #4f46e5; color: white; cursor: pointer; }`,
  js: `let clicks = 0;\nconst button = document.querySelector("#count");\nbutton.addEventListener("click", () => {\n  clicks++;\n  button.textContent = \`Clicked \${clicks} time\${clicks === 1 ? "" : "s"}\`;\n  console.log("clicks:", clicks);\n});`,
  script: `// Write JavaScript and press Run (or Ctrl+Enter).\nconst words = ["offline", "private", "fast"];\nconsole.log(words.map((word) => word.toUpperCase()));\n\nconst total = [3, 4, 5].reduce((sum, n) => sum + n, 0);\nconsole.log("total:", total);\n\n// The value of the last expression is shown too.\n({ ok: true, at: new Date().toISOString() });`,
};

const cssStarter = {
  html: `<header class="bar">
  <strong>Layout lab</strong>
  <nav><a href="#">Docs</a> <a href="#">Blog</a></nav>
</header>
<main class="grid">
  <article class="card">One</article>
  <article class="card">Two</article>
  <article class="card">Three</article>
  <article class="card">Four</article>
</main>`,
  css: `:root {
  --accent: #4f46e5;
  --radius: 14px;
}

body {
  margin: 0;
  font: 16px/1.5 system-ui, sans-serif;
  background: #f4f4f5;
}

.bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem clamp(1rem, 4vw, 2rem);
  background: white;
}

.bar a { color: var(--accent); margin-left: 1rem; }

/* Resize the preview: the grid reflows on its own. */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
  gap: 1rem;
  padding: clamp(1rem, 4vw, 2rem);
}

.card {
  aspect-ratio: 4 / 3;
  display: grid;
  place-items: center;
  border-radius: var(--radius);
  background: white;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.08);
  transition: transform 0.2s;
}

.card:hover { transform: translateY(-4px); }`,
  js: `// Optional: JavaScript runs in the sandbox too.`,
};
const widths: [string, number | null][] = [["Phone", 375], ["Tablet", 768], ["Full", null]];

function Console({ logs, onClear }: { logs: Log[]; onClear: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [logs]);
  const color = { log: "", info: "text-sky-600 dark:text-sky-400", warn: "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-400/10", error: "text-danger bg-danger-soft", result: "text-muted" };
  return <Panel>
    <PanelHeader title={`Console${logs.length ? ` (${logs.length})` : ""}`}><button type="button" className={button("ghost")} onClick={onClear} disabled={!logs.length}><Trash2 aria-hidden="true" />Clear</button></PanelHeader>
    <div tabIndex={0} role="log" aria-live="polite" className="max-h-72 min-h-24 overflow-auto font-mono text-[0.82rem]">
      {logs.map((log, index) => <div key={index} className={cx("border-b border-line px-4 py-1 whitespace-pre-wrap [overflow-wrap:anywhere]", color[log.level])}>{log.level === "result" ? "← " : ""}{log.text}</div>)}
      {!logs.length && <p className="px-4 py-3 text-muted">console.log output appears here.</p>}
      <div ref={end} />
    </div>
  </Panel>;
}

function useSandboxLogs(frame: React.RefObject<HTMLIFrameElement | null>, runId: string) {
  const [logs, setLogs] = useState<Log[]>([]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      // Only messages from this sandbox and this run count.
      if (event.source !== frame.current?.contentWindow || event.data?.playground !== runId) return;
      setLogs((current) => [...current.slice(-499), { level: event.data.level, text: String(event.data.text) }]);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [frame, runId]);
  return [logs, setLogs] as const;
}

export function HtmlPlaygroundTool({ variant }: { variant?: "css" }) {
  const base = variant === "css" ? cssStarter : starter;
  const [code, setCode] = useState({ html: base.html, css: base.css, js: base.js });
  const [tab, setTab] = useState<"html" | "css" | "js">(variant === "css" ? "css" : "html");
  const tabs = useTabs(["html", "css", "js"] as const, tab, setTab);
  const [width, setWidth] = useState<number | null>(null);
  const [doc, setDoc] = useState({ srcdoc: "", runId: "" });
  const frame = useRef<HTMLIFrameElement>(null);
  const [logs, setLogs] = useSandboxLogs(frame, doc.runId);
  useEffect(() => {
    const timer = setTimeout(() => { const runId = crypto.randomUUID(); setLogs([]); setDoc({ srcdoc: sandboxDocument(code.html, code.css, code.js, runId), runId }); }, 400);
    return () => clearTimeout(timer);
  }, [code, setLogs]);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <div className="flex min-w-0 items-center gap-1 border-b border-line p-1.5">
        <div {...tabs.list} aria-label="Language" className="flex min-w-0 gap-1">
        {(["html", "css", "js"] as const).map((id) => <button key={id} {...tabs.tab(id)} className={cx("min-h-10 rounded-lg px-3 text-sm font-semibold uppercase sm:px-4", tab === id ? "bg-surface-2 text-ink" : "text-muted hover:text-ink")}>{id === "js" ? "JavaScript" : id}</button>)}
        </div>
        <button type="button" aria-label="Reset to the starter code" className={cx(button("ghost"), "ml-auto")} onClick={() => setCode({ html: base.html, css: base.css, js: base.js })}><RotateCcw aria-hidden="true" /><span className="max-sm:hidden">Reset</span></button>
      </div>
      <div {...tabs.panel}><textarea aria-label={tab.toUpperCase() + " code"} className={editorClass} spellCheck={false} value={code[tab]} onChange={(event) => setCode({ ...code, [tab]: event.target.value })}
        onKeyDown={(event) => { if (event.key === "Tab" && !event.shiftKey) { event.preventDefault(); const target = event.currentTarget; editField(target, target.selectionStart, target.selectionEnd, "  "); } }} /></div>
      <p className={subtle + " border-t border-line px-4 py-2"}>Tab indents; press Esc then Tab to move focus out of the editor.</p>
    </Panel>
    <div className="grid gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title={width ? `Preview · ${width}px` : "Preview"}>
          {variant === "css" && <div role="group" aria-label="Preview width" className="flex gap-1 rounded-lg bg-surface-2 p-0.5">{widths.map(([name, w]) => <button key={name} type="button" aria-pressed={width === w} onClick={() => setWidth(w)} className={cx("min-h-9 rounded-md px-2.5 text-xs font-semibold", width === w ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}>{name}</button>)}</div>}
        </PanelHeader>
        <div className={cx("overflow-auto", width !== null && "bg-stage p-2")}>
          <iframe ref={frame} title="Preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={doc.srcdoc} className="mx-auto block h-[clamp(18rem,45svh,32rem)] w-full max-w-full bg-white" style={width ? { width, maxWidth: "none" } : undefined} />
        </div>
      </Panel>
      <Console logs={logs} onClear={() => setLogs([])} />
    </div>
  </div>;
}

export function JsPlaygroundTool() {
  const [script, setScript] = useState(starter.script);
  const [doc, setDoc] = useState({ srcdoc: "", runId: "" });
  const frame = useRef<HTMLIFrameElement>(null);
  const [logs, setLogs] = useSandboxLogs(frame, doc.runId);
  // The last expression's value is shown as a result, like a browser console (eval returns it).
  const wrapped = (code: string, runId: string) => `try {
const __result = eval(${JSON.stringify(code)});
if (__result !== undefined) parent.postMessage({ playground: ${JSON.stringify(runId)}, level: "result", text: (function(v){ if (typeof v === "string") return JSON.stringify(v); try { return JSON.stringify(v, null, 2) ?? String(v); } catch (e) { return String(v); } })(__result) }, "*");
} catch (error) { console.error(error); }`;
  const run = () => { const runId = crypto.randomUUID(); setLogs([]); setDoc({ srcdoc: sandboxDocument("", "", wrapped(script, runId), runId), runId }); };
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="JavaScript"><button type="button" className={button("ghost")} onClick={() => setScript(starter.script)}><RotateCcw aria-hidden="true" />Reset</button><button type="button" className={button("primary")} onClick={run}><Play aria-hidden="true" />Run</button></PanelHeader>
      <textarea aria-label="JavaScript code" className={editorClass} spellCheck={false} value={script} onChange={(event) => setScript(event.target.value)}
        onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); run(); } }} />
      <p className={subtle + " border-t border-line px-4 py-2"}>Ctrl+Enter runs the code. It runs in an isolated sandbox that can’t access this site or your data.</p>
    </Panel>
    <div className="grid gap-3 lg:sticky lg:top-4">
      <Console logs={logs} onClear={() => setLogs([])} />
      <iframe ref={frame} title="JavaScript sandbox" sandbox="allow-scripts" srcDoc={doc.srcdoc} className="hidden" />
    </div>
  </div>;
}
