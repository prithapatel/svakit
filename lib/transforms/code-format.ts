import { TransformError } from "./encode.ts";

const indentString = (indent: string | number) => indent === "tab" ? "\t" : " ".repeat(Number(indent));

export async function formatCss(input: string, indent: string | number) {
  const beautify = (await import("js-beautify")).default;
  return beautify.css(input, { indent_size: indent === "tab" ? 1 : Number(indent), indent_char: indent === "tab" ? "\t" : " ", end_with_newline: true, newline_between_rules: true });
}
export async function formatHtml(input: string, indent: string | number, wrap: number) {
  const beautify = (await import("js-beautify")).default;
  return beautify.html(input, { indent_size: indent === "tab" ? 1 : Number(indent), indent_char: indent === "tab" ? "\t" : " ", wrap_line_length: wrap, end_with_newline: true, indent_inner_html: true, extra_liners: [] });
}

/**
 * Splits code into string literals and comments vs. everything else, so minifiers never touch
 * the inside of a string. `comment` patterns are dropped unless they start with "/*!" (license).
 */
function tokens(input: string, strings: RegExp) {
  const parts: { text: string; kind: "code" | "string" | "comment" }[] = [];
  let at = 0;
  strings.lastIndex = 0;
  for (let match = strings.exec(input); match; match = strings.exec(input)) {
    if (match.index > at) parts.push({ text: input.slice(at, match.index), kind: "code" });
    parts.push({ text: match[0], kind: match[0].startsWith("/*") || match[0].startsWith("--") || match[0].startsWith("#") ? "comment" : "string" });
    at = match.index + match[0].length;
  }
  if (at < input.length) parts.push({ text: input.slice(at), kind: "code" });
  return parts;
}

/**
 * Applies `code` to everything outside strings. Comments become a space (or are kept, if `keep`
 * says so) and are merged into the neighboring code first, so whitespace around a removed comment
 * collapses as one, and string contents are never touched.
 */
function minifyParts(parts: ReturnType<typeof tokens>, keep: (comment: string) => boolean, code: (text: string) => string) {
  const merged: { text: string; kind: "code" | "string" }[] = [];
  for (const part of parts) {
    const next = part.kind === "comment" ? (keep(part.text) ? { text: part.text, kind: "string" as const } : { text: " ", kind: "code" as const }) : { text: part.text, kind: part.kind as "code" | "string" };
    const last = merged[merged.length - 1];
    if (next.kind === "code" && last?.kind === "code") last.text += next.text;
    else merged.push(next);
  }
  return merged.map((part) => part.kind === "string" ? part.text : code(part.text)).join("");
}

/** Removes comments and unneeded whitespace from CSS. Strings and url() values are left exactly as written. */
export function minifyCss(input: string) {
  const parts = tokens(input, /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\(\s*[^)'"]*\)/g);
  // Spaces around + and - stay (calc() needs them), and so does a space before ":" ("div :hover" ≠ "div:hover").
  return minifyParts(parts, (comment) => comment.startsWith("/*!"),
    (text) => text.replace(/\s+/g, " ").replace(/\s*([{};,>])\s*/g, "$1").replace(/:\s+/g, ":").replace(/;}/g, "}").replace(/\s*!important/g, "!important")).trim();
}

/** Conservative HTML minifier: drops comments (not conditional ones) and whitespace between tags; leaves pre, textarea, script, and style content alone. */
export function minifyHtml(input: string, options: { comments: boolean }) {
  const keep: string[] = [];
  const protectedText = input.replace(/<(pre|textarea|script|style)\b[\s\S]*?<\/\1>/gi, (block) => { keep.push(block); return `\u0000${keep.length - 1}\u0000`; });
  let out = protectedText;
  if (options.comments) out = out.replace(/<!--(?!\[if|<!|>)[\s\S]*?-->/g, "");
  out = out.replace(/>\s+</g, "><").replace(/\s{2,}/g, " ").replace(/\s+\/>/g, "/>").trim();
  return out.replace(/\u0000(\d+)\u0000/g, (_, index) => keep[Number(index)]);
}

async function validateXml(input: string) {
  if (!input.trim()) return { ok: true as const };
  const { XMLValidator } = await import("fast-xml-parser");
  const result = XMLValidator.validate(input, { allowBooleanAttributes: true });
  if (result === true) return { ok: true as const };
  return { ok: false as const, error: new TransformError(result.err.msg, result.err.line, result.err.col) };
}

/** Pretty-prints XML: one element per line, text kept inline, comments, CDATA, and processing instructions preserved. */
export async function formatXml(input: string, indent: string | number) {
  const check = await validateXml(input);
  if (!check.ok) throw check.error;
  const pad = indentString(indent);
  const parts = input.replace(/>\s+</g, "><").trim().match(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/?[^>]+>|[^<]+/gi) ?? [];
  const lines: string[] = [];
  let depth = 0;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    if (/^<\//.test(part)) { depth = Math.max(0, depth - 1); lines.push(pad.repeat(depth) + part); continue; }
    const opening = /^<[^!?/][^>]*[^/]>$|^<[^!?/]>$/.test(part);
    // <a>text</a> stays on one line.
    if (opening && parts[index + 1] && !parts[index + 1].startsWith("<") && parts[index + 2]?.startsWith("</")) {
      lines.push(pad.repeat(depth) + part + parts[index + 1].trim() + parts[index + 2]);
      index += 2;
      continue;
    }
    lines.push(pad.repeat(depth) + part.trim());
    if (opening) depth++;
  }
  return lines.filter((line) => line.trim()).join("\n") + "\n";
}

export async function xmlReport(input: string) {
  if (!input.trim()) return "";
  const check = await validateXml(input);
  if (!check.ok) throw check.error;
  const elements = (input.match(/<[A-Za-z_][^\s/>]*/g) ?? []).length;
  const root = /<([A-Za-z_][\w.:-]*)/.exec(input.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[\s\S]*?>/g, ""))?.[1];
  return `✓ Well-formed XML\n\nRoot element: <${root}>\nElements: ${elements.toLocaleString()}\nSize: ${new TextEncoder().encode(input).length.toLocaleString()} bytes`;
}

export async function formatYaml(input: string, indent: number) {
  const { parseAllDocuments } = await import("yaml");
  const parsed = parseAllDocuments(input);
  const docs = Array.isArray(parsed) ? parsed : [parsed];
  for (const doc of docs) if (doc.errors.length) { const error = doc.errors[0]; throw new TransformError(error.message.split("\n")[0], error.linePos?.[0].line, error.linePos?.[0].col); }
  // Comments are kept, because the documents are re-printed rather than converted to plain data.
  return docs.map((doc) => doc.toString({ indent, lineWidth: 0 })).join("");
}

export async function formatSql(input: string, options: { language: string; keywordCase: "upper" | "lower" | "preserve"; indent: string | number }) {
  const { format } = await import("sql-formatter");
  try {
    return format(input, { language: options.language as "sql", keywordCase: options.keywordCase, tabWidth: options.indent === "tab" ? 2 : Number(options.indent), useTabs: options.indent === "tab" }) + "\n";
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "This SQL could not be formatted.";
    const where = /line (\d+) column (\d+)/i.exec(message);
    throw new TransformError(message.split("\n")[0], where ? Number(where[1]) : undefined, where ? Number(where[2]) : undefined);
  }
}

/** Removes comments and collapses whitespace in SQL, without touching quoted strings or identifiers. */
export function minifySql(input: string) {
  const parts = tokens(input, /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]/g);
  // Not around "-" or "/": "x - -1" would become the comment "--1", and "/ *" would open a comment.
  const flat = minifyParts(parts, () => false, (text) => text.replace(/\s+/g, " ").replace(/\s*([(),;=<>+*])\s*/g, "$1").replace(/;/g, ";\n"));
  return flat.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}
