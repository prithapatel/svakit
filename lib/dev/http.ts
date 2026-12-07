// One request model, read from cURL commands and written as cURL, fetch, Axios, HTTPie, or Python.

export type BodyType = "none" | "json" | "form" | "multipart" | "raw";
export type HttpRequest = {
  method: string;
  url: string;
  headers: [string, string][];
  body: string;
  bodyType: BodyType;
  /** For form and multipart bodies. */
  fields: [string, string][];
  auth: { type: "none" | "basic" | "bearer"; user: string; password: string; token: string };
  insecure: boolean;
  followRedirects: boolean;
};
export const emptyRequest = (): HttpRequest => ({ method: "GET", url: "", headers: [], body: "", bodyType: "none", fields: [], auth: { type: "none", user: "", password: "", token: "" }, insecure: false, followRedirects: true });

/** Splits a shell command into words like a POSIX shell: quotes, escapes, and line continuations. */
export function shellWords(command: string) {
  const words: string[] = [];
  let word = "", inWord = false, quote: "'" | '"' | null = null;
  const text = command.replace(/\\\r?\n/g, " ").replace(/\^\r?\n/g, " ");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote === "'") { if (char === "'") quote = null; else word += char; continue; }
    if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === "\\" && /["\\$`]/.test(text[i + 1] ?? "")) word += text[++i];
      else word += char;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; inWord = true; continue; }
    // $'…' ANSI-C quoting, as browsers' "Copy as cURL (bash)" uses for special characters.
    if (char === "$" && text[i + 1] === "'") {
      let j = i + 2;
      for (; j < text.length && text[j] !== "'"; j++) {
        if (text[j] === "\\") { const next = text[++j]; word += next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next; }
        else word += text[j];
      }
      i = j; inWord = true; continue;
    }
    if (char === "\\") { word += text[++i] ?? ""; inWord = true; continue; }
    if (/\s/.test(char)) { if (inWord) { words.push(word); word = ""; inWord = false; } continue; }
    word += char; inWord = true;
  }
  if (quote) throw new Error("A quote in the command isn’t closed.");
  if (inWord) words.push(word);
  return words;
}

const header = (request: HttpRequest, name: string) => request.headers.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];

/** Reads a cURL command (as copied from browser dev tools or API docs). */
export function parseCurl(command: string): HttpRequest {
  const words = shellWords(command.trim());
  if (words[0] !== "curl") throw new Error("Paste a command that starts with curl.");
  const request = emptyRequest();
  const data: string[] = [];
  let methodSet = false, getWithData = false;
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    const next = () => { if (i + 1 >= words.length) throw new Error(`${word} needs a value.`); return words[++i]; };
    const long = word.startsWith("--") ? word.split("=")[0] : word;
    const inline = word.startsWith("--") && word.includes("=") ? word.slice(word.indexOf("=") + 1) : null;
    const value = () => inline ?? next();
    switch (long) {
      case "-X": case "--request": request.method = value().toUpperCase(); methodSet = true; break;
      case "-H": case "--header": {
        const raw = value(), colon = raw.indexOf(":");
        if (colon > 0) request.headers.push([raw.slice(0, colon).trim(), raw.slice(colon + 1).trim()]);
        break;
      }
      case "-d": case "--data": case "--data-raw": case "--data-ascii": case "--data-binary": data.push(value()); break;
      case "--data-urlencode": { const raw = value(); const eq = raw.indexOf("="); data.push(eq >= 0 ? raw.slice(0, eq + 1) + encodeURIComponent(raw.slice(eq + 1)) : encodeURIComponent(raw)); break; }
      case "--json": data.push(value()); request.headers.push(["Content-Type", "application/json"], ["Accept", "application/json"]); break;
      case "-F": case "--form": { const raw = value(), eq = raw.indexOf("="); request.bodyType = "multipart"; request.fields.push([raw.slice(0, eq), raw.slice(eq + 1)]); break; }
      case "-u": case "--user": { const raw = value(), colon = raw.indexOf(":"); request.auth = { ...request.auth, type: "basic", user: colon >= 0 ? raw.slice(0, colon) : raw, password: colon >= 0 ? raw.slice(colon + 1) : "" }; break; }
      case "-A": case "--user-agent": request.headers.push(["User-Agent", value()]); break;
      case "-b": case "--cookie": request.headers.push(["Cookie", value()]); break;
      case "-e": case "--referer": request.headers.push(["Referer", value()]); break;
      case "-k": case "--insecure": request.insecure = true; break;
      case "-L": case "--location": request.followRedirects = true; break;
      case "-G": case "--get": getWithData = true; break;
      case "-I": case "--head": request.method = "HEAD"; methodSet = true; break;
      case "--url": request.url = value(); break;
      case "--compressed": case "-s": case "--silent": case "-v": case "--verbose": case "-i": case "--include": case "-S": case "--show-error": case "-f": case "--fail": break;
      case "-o": case "--output": case "-m": case "--max-time": case "--connect-timeout": case "-w": case "--write-out": value(); break;
      default:
        if (word.startsWith("-")) break; // unknown flag without value: ignore
        if (!request.url) request.url = word;
    }
  }
  if (!request.url) throw new Error("The command has no URL.");
  if (!/^[a-z]+:\/\//i.test(request.url)) request.url = "http://" + request.url;
  const bearer = /^Bearer\s+(.+)$/i.exec(header(request, "Authorization") ?? "");
  if (bearer) { request.auth = { ...request.auth, type: "bearer", token: bearer[1] }; request.headers = request.headers.filter(([key]) => key.toLowerCase() !== "authorization"); }
  if (data.length) {
    const joined = data.join("&");
    if (getWithData) { request.url += (request.url.includes("?") ? "&" : "?") + joined; }
    else {
      request.body = joined;
      const type = (header(request, "Content-Type") ?? "").toLowerCase();
      request.bodyType = type.includes("json") || (!type && /^\s*[[{]/.test(joined)) ? "json" : type.includes("x-www-form-urlencoded") || (!type && /^[^=&\s]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(joined)) ? "form" : "raw";
      if (request.bodyType === "form") request.fields = [...new URLSearchParams(joined)];
      if (!methodSet) request.method = "POST";
    }
  } else if (request.bodyType === "multipart" && !methodSet) request.method = "POST";
  return request;
}

// ---------- Code generation ----------

const shellQuote = (value: string) => /^[\w@%+=:,./-]+$/.test(value) ? value : "'" + value.replace(/'/g, "'\\''") + "'";
const js = (value: string) => JSON.stringify(value);
const indent = (text: string, spaces: number) => text.split("\n").map((line, index) => index ? " ".repeat(spaces) + line : line).join("\n");
function prettyJson(body: string) { try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return null; } }
const effectiveHeaders = (request: HttpRequest) => {
  const headers = [...request.headers];
  const has = (name: string) => headers.some(([key]) => key.toLowerCase() === name);
  if (request.bodyType === "json" && !has("content-type")) headers.push(["Content-Type", "application/json"]);
  if (request.bodyType === "form" && !has("content-type")) headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
  return headers;
};
const formBody = (request: HttpRequest) => request.fields.length ? new URLSearchParams(request.fields).toString() : request.body;
const hasBody = (request: HttpRequest) => request.bodyType !== "none" && !["GET", "HEAD"].includes(request.method);

export function toCurl(request: HttpRequest) {
  // -X is implied for GET without a body and POST with one.
  const implied = (request.method === "GET" && !hasBody(request)) || (request.method === "POST" && hasBody(request));
  const parts = ["curl " + (implied ? "" : "-X " + request.method + " ") + shellQuote(request.url)];
  for (const [key, value] of effectiveHeaders(request)) parts.push("-H " + shellQuote(`${key}: ${value}`));
  if (request.auth.type === "basic") parts.push("-u " + shellQuote(`${request.auth.user}:${request.auth.password}`));
  if (request.auth.type === "bearer") parts.push("-H " + shellQuote(`Authorization: Bearer ${request.auth.token}`));
  if (hasBody(request)) {
    if (request.bodyType === "multipart") for (const [key, value] of request.fields) parts.push("-F " + shellQuote(`${key}=${value}`));
    else parts.push("--data-raw " + shellQuote(request.bodyType === "form" ? formBody(request) : request.body));
  }
  if (request.insecure) parts.push("-k");
  if (request.followRedirects) parts.push("-L");
  return parts.join(" \\\n  ") + "\n";
}

export function toFetch(request: HttpRequest, asyncAwait = true) {
  const headers = effectiveHeaders(request).filter(([key]) => !(request.bodyType === "multipart" && key.toLowerCase() === "content-type"));
  if (request.auth.type === "bearer") headers.push(["Authorization", `Bearer ${request.auth.token}`]);
  if (request.auth.type === "basic") headers.push(["Authorization", `Basic \${btoa(${js(`${request.auth.user}:${request.auth.password}`)})}`]);
  const lines: string[] = [];
  if (hasBody(request) && request.bodyType === "multipart") lines.push("const body = new FormData();", ...request.fields.map(([key, value]) => `body.append(${js(key)}, ${js(value)});`), "");
  const options: string[] = [`method: ${js(request.method)}`];
  if (headers.length) options.push(`headers: {\n${headers.map(([key, value]) => `  ${js(key)}: ${value.includes("${") ? "`" + value + "`" : js(value)}`).join(",\n")}\n}`);
  if (hasBody(request)) {
    const pretty = request.bodyType === "json" ? prettyJson(request.body) : null;
    options.push(request.bodyType === "multipart" ? "body" : request.bodyType === "json" && pretty ? `body: JSON.stringify(${pretty})` : `body: ${js(request.bodyType === "form" ? formBody(request) : request.body)}`);
  }
  if (!request.followRedirects) options.push(`redirect: "manual"`);
  const call = `fetch(${js(request.url)}, {\n  ${options.map((option) => indent(option, 2)).join(",\n  ")}\n})`;
  if (asyncAwait) lines.push(`const response = await ${call};`, "", "if (!response.ok) throw new Error(`HTTP ${response.status}`);", `const data = await response.${isJsonish(request) ? "json" : "text"}();`, "console.log(data);");
  else lines.push(`${call}\n  .then((response) => response.${isJsonish(request) ? "json" : "text"}())\n  .then((data) => console.log(data));`);
  return lines.join("\n") + "\n";
}
const isJsonish = (request: HttpRequest) => request.bodyType === "json" || /json/i.test(header(request, "Accept") ?? "") || /\/api\//.test(request.url);

export function toAxios(request: HttpRequest) {
  const config: string[] = [`method: ${js(request.method.toLowerCase())}`, `url: ${js(request.url)}`];
  const headers = effectiveHeaders(request).filter(([key]) => !(request.bodyType === "json" && key.toLowerCase() === "content-type"));
  if (request.auth.type === "bearer") headers.push(["Authorization", `Bearer ${request.auth.token}`]);
  if (headers.length) config.push(`headers: {\n${headers.map(([key, value]) => `  ${js(key)}: ${js(value)}`).join(",\n")}\n}`);
  if (request.auth.type === "basic") config.push(`auth: { username: ${js(request.auth.user)}, password: ${js(request.auth.password)} }`);
  const lines = ['import axios from "axios";', ""];
  if (hasBody(request)) {
    if (request.bodyType === "multipart") { lines.push("const form = new FormData();", ...request.fields.map(([key, value]) => `form.append(${js(key)}, ${js(value)});`), ""); config.push("data: form"); }
    else if (request.bodyType === "json") config.push(`data: ${prettyJson(request.body) ?? js(request.body)}`);
    else if (request.bodyType === "form") config.push(`data: new URLSearchParams(${JSON.stringify(Object.fromEntries(request.fields.length ? request.fields : new URLSearchParams(request.body)), null, 2)})`);
    else config.push(`data: ${js(request.body)}`);
  }
  if (!request.followRedirects) config.push("maxRedirects: 0");
  lines.push(`const { data } = await axios({\n  ${config.map((item) => indent(item, 2)).join(",\n  ")}\n});`, "console.log(data);");
  return lines.join("\n") + "\n";
}

export function toHttpie(request: HttpRequest) {
  const parts = ["http"];
  if (request.bodyType === "form") parts.push("--form");
  if (request.bodyType === "multipart") parts.push("--multipart");
  if (request.insecure) parts.push("--verify=no");
  if (request.followRedirects) parts.push("--follow");
  if (request.auth.type === "basic") parts.push("-a " + shellQuote(`${request.auth.user}:${request.auth.password}`));
  if (request.auth.type === "bearer") parts.push("-A bearer -a " + shellQuote(request.auth.token));
  parts.push(request.method, shellQuote(request.url));
  for (const [key, value] of request.headers) if (!(key.toLowerCase() === "content-type" && request.bodyType !== "raw")) parts.push(shellQuote(`${key}:${value}`));
  if (hasBody(request)) {
    const parsed = request.bodyType === "json" ? (() => { try { return JSON.parse(request.body); } catch { return undefined; } })() : undefined;
    if (request.bodyType === "json" && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) parts.push(typeof value === "string" ? shellQuote(`${key}=${value}`) : shellQuote(`${key}:=${JSON.stringify(value)}`));
    } else if (request.bodyType === "form" || request.bodyType === "multipart") {
      for (const [key, value] of request.fields.length ? request.fields : [...new URLSearchParams(request.body)]) parts.push(shellQuote(value.startsWith("@") ? `${key}@${value.slice(1)}` : `${key}=${value}`));
    } else { parts.push("--raw " + shellQuote(request.body)); }
  }
  return parts.join(" ") + "\n";
}

export function toPython(request: HttpRequest) {
  const py = (value: string) => JSON.stringify(value);
  const lines = ["import requests", ""];
  const args = [py(request.url)];
  const headers = effectiveHeaders(request).filter(([key]) => !(request.bodyType === "json" && key.toLowerCase() === "content-type"));
  if (request.auth.type === "bearer") headers.push(["Authorization", `Bearer ${request.auth.token}`]);
  if (headers.length) { lines.push("headers = {", ...headers.map(([key, value]) => `    ${py(key)}: ${py(value)},`), "}", ""); args.push("headers=headers"); }
  if (hasBody(request)) {
    if (request.bodyType === "json") {
      const pretty = prettyJson(request.body);
      lines.push(`payload = ${pretty ? pretty.replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None") : py(request.body)}`, ""); args.push(pretty ? "json=payload" : "data=payload");
    } else if (request.bodyType === "form" || request.bodyType === "multipart") {
      const fields = request.fields.length ? request.fields : [...new URLSearchParams(request.body)];
      lines.push("data = {", ...fields.map(([key, value]) => `    ${py(key)}: ${py(value)},`), "}", ""); args.push(request.bodyType === "multipart" ? "files={k: (None, v) for k, v in data.items()}" : "data=data");
    } else { lines.push(`data = ${py(request.body)}`, ""); args.push("data=data"); }
  }
  if (request.auth.type === "basic") args.push(`auth=(${py(request.auth.user)}, ${py(request.auth.password)})`);
  if (request.insecure) args.push("verify=False");
  if (!request.followRedirects) args.push("allow_redirects=False");
  lines.push(`response = requests.${["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(request.method) ? request.method.toLowerCase() : "request"}(${request.method && !["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(request.method) ? py(request.method) + ", " : ""}${args.join(", ")})`, "response.raise_for_status()", `print(response.${isJsonish(request) ? "json()" : "text"})`);
  return lines.join("\n") + "\n";
}

export type Target = "curl" | "fetch" | "axios" | "httpie" | "python";
export const generators: Record<Target, (request: HttpRequest) => string> = { curl: toCurl, fetch: (request) => toFetch(request), axios: toAxios, httpie: toHttpie, python: toPython };
