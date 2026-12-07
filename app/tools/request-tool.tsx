"use client";

import { useState } from "react";
import { LoaderCircle, Plus, Send, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { emptyRequest, generators } from "@/lib/dev/http";
import { httpStatuses } from "@/lib/dev/reference";
import type { BodyType, HttpRequest, Target } from "@/lib/dev/http";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { useTabs } from "./tabs";
import { CopyButton } from "./common";

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const sample = (): HttpRequest => ({ ...emptyRequest(), method: "POST", url: "https://api.example.com/v1/orders", headers: [["Accept", "application/json"]], bodyType: "json", body: '{\n  "item": "coffee",\n  "quantity": 2\n}', auth: { type: "bearer", user: "", password: "", token: "YOUR_TOKEN" } });

function Pairs({ label, pairs, onChange, keyHint }: { label: string; pairs: [string, string][]; onChange: (pairs: [string, string][]) => void; keyHint: string }) {
  const set = (index: number, part: 0 | 1, value: string) => onChange(pairs.map((pair, at) => at === index ? (part ? [pair[0], value] : [value, pair[1]]) as [string, string] : pair));
  return <fieldset className="grid gap-2"><legend className="mb-1 flex w-full items-center justify-between text-sm font-semibold">{label}<button type="button" className={linkButton} onClick={() => onChange([...pairs, ["", ""]])}><Plus aria-hidden="true" />Add</button></legend>
    {pairs.map(([key, value], index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2">
      <input type="text" aria-label={`${label} ${index + 1} name`} value={key} placeholder={keyHint} onChange={(event) => set(index, 0, event.target.value)} className="font-mono text-sm" />
      <input type="text" aria-label={`${label} ${index + 1} value`} value={value} placeholder="value" onChange={(event) => set(index, 1, event.target.value)} className="font-mono text-sm" />
      <button type="button" aria-label={`Remove ${label.toLowerCase()} ${index + 1}`} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" onClick={() => onChange(pairs.filter((_, at) => at !== index))}><Trash2 className="size-4" /></button>
    </div>)}
    {!pairs.length && <p className="text-xs text-muted">None.</p>}
  </fieldset>;
}

function RequestForm({ request, onChange }: { request: HttpRequest; onChange: (request: HttpRequest) => void }) {
  const set = (patch: Partial<HttpRequest>) => onChange({ ...request, ...patch });
  const hasBody = !["GET", "HEAD"].includes(request.method);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
      <select aria-label="Method" value={request.method} onChange={(event) => set({ method: event.target.value })} className="font-mono font-semibold">{methods.map((method) => <option key={method}>{method}</option>)}</select>
      <input type="url" aria-label="URL" value={request.url} placeholder="https://api.example.com/path?query=1" onChange={(event) => set({ url: event.target.value })} className="font-mono text-sm" />
    </div>
    <Pairs label="Headers" pairs={request.headers} keyHint="Header" onChange={(headers) => set({ headers })} />
    <div className="grid gap-2">
      <Segmented label="Authentication" value={request.auth.type} options={[["none", "None"], ["bearer", "Bearer token"], ["basic", "Basic"]]} onChange={(type) => set({ auth: { ...request.auth, type } })} />
      {request.auth.type === "bearer" && <input type="text" aria-label="Token" value={request.auth.token} onChange={(event) => set({ auth: { ...request.auth, token: event.target.value } })} className="font-mono text-sm" placeholder="token" />}
      {request.auth.type === "basic" && <div className="grid grid-cols-2 gap-2"><input type="text" aria-label="Username" placeholder="username" value={request.auth.user} onChange={(event) => set({ auth: { ...request.auth, user: event.target.value } })} /><input type="text" aria-label="Password" placeholder="password" value={request.auth.password} onChange={(event) => set({ auth: { ...request.auth, password: event.target.value } })} /></div>}
    </div>
    {hasBody && <div className="grid gap-2">
      <Field label="Body" className="max-w-56"><select value={request.bodyType} onChange={(event) => set({ bodyType: event.target.value as BodyType })}><option value="none">None</option><option value="json">JSON</option><option value="form">Form (URL-encoded)</option><option value="multipart">Multipart (files)</option><option value="raw">Raw text</option></select></Field>
      {(request.bodyType === "json" || request.bodyType === "raw") && <textarea aria-label="Body" rows={6} value={request.body} onChange={(event) => set({ body: event.target.value })} className="font-mono text-sm" spellCheck={false} />}
      {(request.bodyType === "form" || request.bodyType === "multipart") && <Pairs label="Fields" pairs={request.fields} keyHint="field" onChange={(fields) => set({ fields })} />}
      {request.bodyType === "multipart" && <p className={subtle}>For a file, use @path/to/file as the value (cURL and HTTPie read it from disk).</p>}
    </div>}
    <div className="flex flex-wrap gap-x-4">
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={request.followRedirects} onChange={(event) => set({ followRedirects: event.target.checked })} />Follow redirects</label>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={request.insecure} onChange={(event) => set({ insecure: event.target.checked })} />Skip TLS check (testing only)</label>
    </div>
  </div>;
}

const targetNames: Record<Target, string> = { curl: "cURL", fetch: "fetch()", axios: "Axios", httpie: "HTTPie", python: "Python" };
const presetTarget: Record<string, Target> = { "curl-generator": "curl", "fetch-generator": "fetch", "axios-generator": "axios", "httpie-generator": "httpie" };

export function RequestBuilderTool({ tool }: { tool: Tool }) {
  const [request, setRequest] = useState<HttpRequest>(sample);
  const [target, setTarget] = useState<Target>(presetTarget[tool.slug] ?? "curl");
  const tabs = useTabs(Object.keys(targetNames) as Target[], target, setTarget, { focusablePanel: true });
  let code = "", error = "";
  try { code = request.url ? generators[target](request) : ""; } catch (cause) { error = cause instanceof Error ? cause.message : "Could not generate code."; }
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel><PanelHeader title="Request"><button type="button" className={linkButton} onClick={() => setRequest(emptyRequest())}>Clear</button></PanelHeader><div className="p-4"><RequestForm request={request} onChange={setRequest} /></div></Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Code"><CopyButton text={code || null} /></PanelHeader>
      <div {...tabs.list} aria-label="Language" className="flex gap-1 overflow-x-auto border-b border-line p-1.5">{(Object.keys(targetNames) as Target[]).map((id) => <button key={id} {...tabs.tab(id)} className={cx("min-h-10 shrink-0 rounded-lg px-3 text-sm font-semibold", target === id ? "bg-surface-2 text-ink" : "text-muted hover:text-ink")}>{targetNames[id]}</button>)}</div>
      <div {...tabs.panel} className="max-h-[70svh] overflow-auto">
        {error ? <Alert className="m-4">{error}</Alert> : <pre className="p-4 font-mono text-[0.82rem] leading-relaxed">{code || <span className="text-muted">Enter a URL.</span>}</pre>}
      </div>
    </Panel>
  </div>;
}

type Result = { status: number; statusText: string; ms: number; headers: [string, string][]; body: string; type: string; size: number };
export function HttpClientTool() {
  const [request, setRequest] = useState<HttpRequest>(() => ({ ...emptyRequest(), url: "https://httpbin.org/anything?hello=world", headers: [["Accept", "application/json"]] }));
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<"body" | "headers">("body");
  const parts = useTabs(["body", "headers"] as const, view, setView, { focusablePanel: true });
  const send = async () => {
    setBusy(true); setError(""); setResult(null);
    const headers = new Headers();
    for (const [key, value] of request.headers) if (key.trim()) headers.append(key.trim(), value);
    if (request.auth.type === "bearer") headers.set("Authorization", `Bearer ${request.auth.token}`);
    if (request.auth.type === "basic") headers.set("Authorization", `Basic ${btoa(`${request.auth.user}:${request.auth.password}`)}`);
    let body: BodyInit | undefined;
    if (!["GET", "HEAD"].includes(request.method)) {
      if (request.bodyType === "json") { body = request.body; if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json"); }
      else if (request.bodyType === "raw") body = request.body;
      else if (request.bodyType === "form") body = new URLSearchParams(request.fields);
      else if (request.bodyType === "multipart") { const form = new FormData(); for (const [key, value] of request.fields) form.append(key, value); body = form; }
    }
    const started = performance.now();
    try {
      const response = await fetch(request.url, { method: request.method, headers, body, redirect: request.followRedirects ? "follow" : "manual", signal: AbortSignal.timeout(30000) });
      const buffer = await response.arrayBuffer();
      const type = response.headers.get("content-type") ?? "";
      let text = new TextDecoder().decode(buffer);
      if (type.includes("json")) { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON after all */ } }
      // HTTP/2 has no reason phrase, so fall back to the standard name.
      setResult({ status: response.status, statusText: response.statusText || (httpStatuses.find(([code]) => code === response.status)?.[1] ?? ""), ms: Math.round(performance.now() - started), headers: [...response.headers], body: text, type, size: buffer.byteLength });
    } catch (cause) {
      const timeout = cause instanceof DOMException && cause.name === "TimeoutError";
      setError(timeout ? "The server didn’t answer within 30 seconds." : !navigator.onLine ? "You’re offline. The HTTP client needs a network connection." : "The request failed. The usual cause is CORS: the server doesn’t allow requests from web pages. Other causes are a wrong URL, no network, or mixed content (http:// from an https:// page). Use the cURL Generator to run it from a terminal instead.");
    } finally { setBusy(false); }
  };
  const tone = result ? result.status < 300 ? "text-success" : result.status < 400 ? "text-amber-600 dark:text-amber-400" : "text-danger" : "";
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader title="Request"><button type="button" className={button("primary")} disabled={busy || !request.url} onClick={() => { void send(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}Send</button></PanelHeader>
      <div className="grid gap-3 p-4">
        <RequestForm request={request} onChange={setRequest} />
        <p className={subtle}>Requests go straight from your browser to the server you enter; nothing passes through Svakit. Browsers only show responses from servers that allow cross-origin requests (CORS).</p>
      </div>
    </Panel>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title={result ? <span className="flex flex-wrap items-baseline gap-x-3"><span className={tone}>{result.status} {result.statusText}</span><span className="text-sm font-normal text-muted">{result.ms} ms · {(result.size / 1024).toFixed(1)} KB</span></span> : "Response"}>{result && <CopyButton text={view === "body" ? result.body : result.headers.map(([key, value]) => `${key}: ${value}`).join("\n")} />}</PanelHeader>
      {error && <Alert className="m-4">{error}</Alert>}
      {!result && !error && <p className="p-6 text-center text-sm text-muted">{busy ? "Waiting for the server…" : "Send a request to see the response."}</p>}
      {result && <>
        <div {...parts.list} aria-label="Response part" className="flex gap-1 border-b border-line p-1.5">{(["body", "headers"] as const).map((id) => <button key={id} {...parts.tab(id)} className={cx("min-h-10 rounded-lg px-3 text-sm font-semibold capitalize", view === id ? "bg-surface-2 text-ink" : "text-muted")}>{id === "headers" ? `Headers (${result.headers.length})` : "Body"}</button>)}</div>
        <div {...parts.panel} className="max-h-[65svh] overflow-auto">
        {view === "body" ? (result.type.startsWith("image/") ? <p className="p-4 text-sm text-muted">Image response ({result.type}).</p> : <pre className="p-4 font-mono text-[0.82rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{result.body || <span className="text-muted">(empty)</span>}</pre>)
          : <dl className="divide-y divide-line text-sm">{result.headers.map(([key, value]) => <div key={key} className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-3 px-4 py-1.5"><dt className="font-mono text-muted">{key}</dt><dd className="font-mono [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>}
        </div>
        {result.headers.length < 3 && view === "headers" && <p className={subtle + " px-4 pb-3"}>Browsers only expose a few headers unless the server lists more in Access-Control-Expose-Headers.</p>}
      </>}
    </Panel>
  </div>;
}

