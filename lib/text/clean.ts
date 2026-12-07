// Line tools, cleanup, extraction, redaction, and find & replace.
import { TransformError, htmlDecode, regexEscape } from "../transforms/encode.ts";

const splitLines = (text: string) => text.split(/\r\n|\r|\n/);
const collator = (ignoreCase: boolean, numeric = false) => new Intl.Collator(undefined, { sensitivity: ignoreCase ? "base" : "variant", numeric });

export function removeDuplicateLines(text: string, options: { ignoreCase: boolean; trim: boolean; keepBlank: boolean; keep: "first" | "last" }) {
  const lines = splitLines(text);
  const key = (line: string) => { const value = options.trim ? line.trim() : line; return options.ignoreCase ? value.toLocaleLowerCase() : value; };
  const order = options.keep === "last" ? [...lines].reverse() : lines;
  const seen = new Set<string>();
  const kept = order.filter((line) => {
    if (options.keepBlank && !line.trim()) return true;
    const k = key(line);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (options.keep === "last" ? kept.reverse() : kept).join("\n");
}

export function removeEmptyLines(text: string, options: { whitespaceIsEmpty: boolean; collapse: boolean }) {
  const empty = (line: string) => options.whitespaceIsEmpty ? !line.trim() : !line;
  const lines = splitLines(text);
  if (!options.collapse) return lines.filter((line) => !empty(line)).join("\n");
  return lines.filter((line, index) => !empty(line) || (index > 0 && !empty(lines[index - 1]))).join("\n").replace(/^\s*\n|\n\s*$/g, "");
}

export function removeExtraSpaces(text: string, options: { keepIndent: boolean; trimLines: boolean; tabs: boolean }) {
  return splitLines(text).map((line) => {
    const indent = options.keepIndent ? line.match(/^[ \t]*/)![0] : "";
    let body = line.slice(indent.length);
    body = body.replace(options.tabs ? /[ \t\u00a0]{2,}|\t|\u00a0/g : / {2,}/g, " ");
    if (options.trimLines) body = body.replace(/^[ \t]+|[ \t]+$/g, "");
    return indent + body;
  }).join("\n");
}

const graphemes = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment);

export function reverseText(text: string, mode: "lines" | "words" | "characters" | "all") {
  if (mode === "lines") return splitLines(text).reverse().join("\n");
  if (mode === "words") return splitLines(text).map((line) => line.split(/(\s+)/).reverse().join("")).join("\n");
  if (mode === "characters") return splitLines(text).map((line) => graphemes(line).reverse().join("")).join("\n");
  return graphemes(text).reverse().join("");
}

export function shuffleLines(text: string, options: { keepHeader: boolean; random?: () => number }) {
  const lines = splitLines(text);
  const head = options.keepHeader ? lines.splice(0, 1) : [];
  const random = options.random ?? (() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
  for (let i = lines.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [lines[i], lines[j]] = [lines[j], lines[i]];
  }
  return [...head, ...lines].join("\n");
}

export type SortOrder = "az" | "za" | "natural" | "length" | "length-desc" | "numeric";
export function sortLines(text: string, options: { order: SortOrder; ignoreCase: boolean; unique: boolean; dropBlank: boolean }) {
  let lines = splitLines(text);
  if (options.dropBlank) lines = lines.filter((line) => line.trim());
  const compare = collator(options.ignoreCase, options.order === "natural").compare;
  const number = (line: string) => { const match = line.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return match ? Number(match[0]) : Number.POSITIVE_INFINITY; };
  const sorters: Record<SortOrder, (a: string, b: string) => number> = {
    az: compare, za: (a, b) => compare(b, a), natural: compare,
    length: (a, b) => graphemes(a).length - graphemes(b).length || compare(a, b),
    "length-desc": (a, b) => graphemes(b).length - graphemes(a).length || compare(a, b),
    numeric: (a, b) => number(a) - number(b) || compare(a, b),
  };
  lines.sort(sorters[options.order]);
  if (options.unique) lines = lines.filter((line, index) => index === 0 || compare(line, lines[index - 1]) !== 0 || (options.order !== "az" && options.order !== "za" && options.order !== "natural" && line !== lines[index - 1]));
  return lines.join("\n");
}

export function trimWhitespace(text: string, options: { where: "both" | "start" | "end"; outer: boolean }) {
  const pattern = options.where === "both" ? /^[ \t\u00a0\u3000]+|[ \t\u00a0\u3000]+$/g : options.where === "start" ? /^[ \t\u00a0\u3000]+/ : /[ \t\u00a0\u3000]+$/;
  const out = splitLines(text).map((line) => line.replace(pattern, "")).join("\n");
  return options.outer ? out.replace(/^\n+|\n+$/g, "") : out;
}

const invisibleCharacters = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\u00ad\u180e]/g;

export function curlyToStraight(text: string, options: { quotes: boolean; dashes: boolean; ellipsis: boolean }) {
  let out = text;
  if (options.quotes) out = out.replace(/[‘’‚‛′`´]/g, "'").replace(/[“”„‟″«»]/g, '"');
  if (options.dashes) out = out.replace(/[–—―−]/g, "-");
  if (options.ellipsis) out = out.replace(/…/g, "...");
  return out;
}

export function straightToCurly(text: string, options: { quotes: boolean; dashes: boolean; ellipsis: boolean }) {
  let out = text;
  if (options.quotes) out = out
    .replace(/(^|[\s([{<—–-])"/g, "$1“").replace(/"/g, "”")
    .replace(/(\p{L})'(\p{L})/gu, "$1’$2") // contractions: don't
    .replace(/(^|[\s([{<—–-])'/g, "$1‘").replace(/'/g, "’");
  if (options.dashes) out = out.replace(/--/g, "—").replace(/ - /g, " – ");
  if (options.ellipsis) out = out.replace(/\.\.\./g, "…");
  return out;
}

export type CleanOptions = { lineEndings: boolean; invisible: boolean; nbsp: boolean; quotes: boolean; spaces: boolean; trimLines: boolean; blankLines: boolean; emoji: boolean; nonAscii: boolean };
export function cleanText(text: string, options: CleanOptions) {
  let out = options.lineEndings ? text.replace(/\r\n?/g, "\n") : text;
  if (options.invisible) out = out.replace(invisibleCharacters, "");
  if (options.nbsp) out = out.replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ");
  if (options.quotes) out = curlyToStraight(out, { quotes: true, dashes: true, ellipsis: true });
  if (options.emoji) out = out.replace(/\p{Extended_Pictographic}(?:\ufe0f|\u200d\p{Extended_Pictographic}|[\u{1f3fb}-\u{1f3ff}])*/gu, "").replace(/[\ufe0f\u20e3]/g, "");
  if (options.nonAscii) out = out.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x00-\x7f]/g, "");
  if (options.spaces) out = out.replace(/[ \t]{2,}/g, " ");
  if (options.trimLines) out = out.split("\n").map((line) => line.trim()).join("\n");
  if (options.blankLines) out = out.replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
  return out;
}

export function stripHtml(html: string, options: { lineBreaks: boolean; links: boolean }) {
  let out = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|template|noscript|svg)\b[\s\S]*?<\/\1\s*>/gi, "");
  if (options.links) out = out.replace(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi, (all, _q, href: string, body: string) => {
    const text = body.replace(/<[^>]+>/g, "").trim();
    return text && text !== href && !href.startsWith("#") ? `${body} (${href})` : body;
  });
  if (options.lineBreaks) out = out
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|h[1-6]|tr|blockquote|pre|section|article|header|footer|ul|ol|table|dt|dd)\s*>/gi, "\n")
    .replace(/<(p|div|h[1-6]|tr|blockquote|pre|section|article|ul|ol|table)\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]\s*>/gi, "\t");
  out = out.replace(/<\/?[a-z][^>]*>/gi, options.lineBreaks ? "" : " ");
  out = htmlDecode(out).replace(/\u00a0/g, " ");
  if (options.lineBreaks) return out.split("\n").map((line) => line.replace(/[ \t]+/g, (space) => space.includes("\t") ? "\t" : " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return out.replace(/\s+/g, " ").trim();
}

// --- Extraction ---

export type ListOptions = { unique: boolean; sort: "found" | "az" | "count"; caseInsensitive?: boolean; separator?: "newline" | "comma" | "space"; counts?: boolean };

export function listOutput(items: string[], options: ListOptions) {
  const key = (item: string) => options.caseInsensitive ? item.toLocaleLowerCase() : item;
  const counts = new Map<string, { item: string; count: number }>();
  for (const item of items) { const k = key(item); const entry = counts.get(k); if (entry) entry.count++; else counts.set(k, { item, count: 1 }); }
  let list = options.unique || options.sort === "count" ? [...counts.values()] : items.map((item) => ({ item, count: counts.get(key(item))!.count }));
  if (options.sort === "az") list = [...list].sort((a, b) => a.item.localeCompare(b.item, undefined, { sensitivity: "base", numeric: true }));
  if (options.sort === "count") list = [...list].sort((a, b) => b.count - a.count || a.item.localeCompare(b.item));
  const separator = options.separator === "comma" ? ", " : options.separator === "space" ? " " : "\n";
  return list.map(({ item, count }) => options.counts ? `${item} (${count})` : item).join(separator);
}

const matches = (text: string, pattern: RegExp) => Array.from(text.matchAll(pattern), (match) => match[0]);

export const extractEmails = (text: string) => matches(text, /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu)
  .map((email) => email.replace(/^\.+|\.+$/g, ""));

/** Trims punctuation that ends a sentence but keeps balanced brackets inside the URL. */
function trimUrl(url: string) {
  let out = url.replace(/[.,;:!?'"’”]+$/, "");
  while (/[)\]]$/.test(out)) {
    const close = out.at(-1)!, open = close === ")" ? "(" : "[";
    if (out.split(open).length >= out.split(close).length) break;
    out = out.slice(0, -1).replace(/[.,;:!?'"’”]+$/, "");
  }
  return out;
}
export function extractUrls(text: string, options: { www: boolean; domainsOnly: boolean }) {
  const pattern = options.www ? /\b(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>"'`]+/gi : /\b(?:https?|ftp):\/\/[^\s<>"'`]+/gi;
  const urls = matches(text, pattern).map(trimUrl).filter((url) => /[a-z0-9]\.[a-z]/i.test(url) || /\/\/localhost/i.test(url));
  if (!options.domainsOnly) return urls;
  return urls.map((url) => { try { return new URL(/^www\./i.test(url) ? "https://" + url : url).hostname.replace(/^www\./, ""); } catch { return url; } });
}

/** Digit runs that are phone-number shaped: 7–15 digits, and not a date, decimal, or IP address. */
function looksLikePhone(raw: string) {
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 && !/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(raw) && !/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(raw)
    && !/^\d+\.\d+$/.test(raw) && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw);
}
const phonePattern = /(?<![\w+(])(?:\+|00)?\(?\d[\d\s().\-/]{5,}\d(?!\w)/g;

export function extractPhones(text: string, format: "as-written" | "digits" | "e164") {
  const found = matches(text, phonePattern).map((raw) => raw.trim()).filter(looksLikePhone);
  if (format === "as-written") return found;
  return found.map((raw) => {
    const digits = raw.replace(/\D/g, "");
    if (format === "digits") return digits;
    return raw.startsWith("+") ? "+" + digits : raw.startsWith("00") ? "+" + digits.slice(2) : digits;
  });
}

export function extractNumbers(text: string, options: { decimals: boolean; negatives: boolean; separators: boolean }) {
  const pattern = options.separators ? /(?<![\p{L}\d.])-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\d|\.\d)/gu : /(?<![\p{L}\d.])-?\d+(?:\.\d+)?(?!\d|\.\d)/gu;
  return matches(text, pattern)
    .map((raw) => options.negatives ? raw : raw.replace(/^-/, ""))
    .map((raw) => raw.replace(/,/g, ""))
    .map((raw) => options.decimals ? raw : raw.split(".")[0])
    .filter((raw) => raw !== "" && raw !== "-");
}

export function numberSummary(numbers: string[]) {
  const values = numbers.map(Number).filter(Number.isFinite);
  if (!values.length) return "";
  const sum = values.reduce((a, b) => a + b, 0);
  const round = (value: number) => String(Math.round(value * 1e10) / 1e10);
  return `\n\nCount: ${values.length}\nSum: ${round(sum)}\nAverage: ${round(sum / values.length)}\nMin: ${round(Math.min(...values))}\nMax: ${round(Math.max(...values))}`;
}

export const extractHashtags = (text: string) => matches(text, /(?<![\p{L}\p{N}_&/#])#[\p{L}\p{M}\p{N}_]*\p{L}[\p{L}\p{M}\p{N}_]*/gu);
export const extractMentions = (text: string) => matches(text, /(?<![\p{L}\p{N}_.@/])@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?/gu);

// --- Redaction ---

export type RedactOptions = { emails: boolean; phones: boolean; urls: boolean; cards: boolean; ips: boolean; numbers: boolean; words: string; style: "block" | "label" | "stars"; ignoreCase: boolean };

export function redactText(text: string, options: RedactOptions) {
  const ranges: { start: number; end: number; label: string }[] = [];
  const add = (pattern: RegExp, label: string, check?: (match: string) => boolean) => {
    for (const match of text.matchAll(pattern)) if (!check || check(match[0])) ranges.push({ start: match.index, end: match.index + match[0].length, label });
  };
  if (options.emails) add(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu, "EMAIL");
  if (options.urls) add(/\b(?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)]/gi, "URL");
  if (options.cards) add(/\b(?:\d[ -]?){12,18}\d\b/g, "CARD", (match) => { const digits = match.replace(/\D/g, ""); return digits.length >= 13 && digits.length <= 19; });
  if (options.ips) add(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, "IP");
  if (options.phones) add(phonePattern, "PHONE", (match) => looksLikePhone(match.trim()));
  if (options.numbers) add(/\d+(?:[.,]\d+)*/g, "NUMBER");
  const custom = options.words.split(/[,\n]/).map((word) => word.trim()).filter(Boolean);
  if (custom.length) add(new RegExp(custom.sort((a, b) => b.length - a.length).map((word) => (/^\w/.test(word) ? "\\b" : "") + regexEscape(word) + (/\w$/.test(word) ? "\\b" : "")).join("|"), options.ignoreCase ? "giu" : "gu"), "REDACTED");
  // Earlier (more specific) matches win; overlapping later ones are skipped.
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  let out = "", at = 0, count = 0;
  for (const range of ranges) {
    if (range.start < at) continue;
    const original = text.slice(range.start, range.end);
    out += text.slice(at, range.start) + (options.style === "label" ? `[${range.label}]` : Array.from(original, (char) => /\s/.test(char) ? char : options.style === "block" ? "█" : "*").join(""));
    at = range.end; count++;
  }
  return { text: out + text.slice(at), count };
}

// --- Find & replace ---

/** "Colour" → "Color", "COLOUR" → "COLOR": a case-insensitive replacement follows the case of what it replaces. */
function matchCase(found: string, replacement: string) {
  if (!/\p{L}/u.test(found) || !/\p{L}/u.test(replacement)) return replacement;
  if (found === found.toLocaleUpperCase() && found !== found.toLocaleLowerCase() && Array.from(found.replace(/\P{L}/gu, "")).length > 1) return replacement.toLocaleUpperCase();
  const first = found.match(/\p{L}/u)![0];
  if (first === first.toLocaleUpperCase() && first !== first.toLocaleLowerCase() && replacement === replacement.toLocaleLowerCase()) return replacement.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase());
  return replacement;
}

export function findReplace(text: string, options: { find: string; replace: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean }) {
  if (!options.find) return { text, count: 0 };
  let source = options.regex ? options.find : regexEscape(options.find);
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  let pattern: RegExp;
  try { pattern = new RegExp(source, "gu" + (options.caseSensitive ? "" : "i") + (options.regex ? "m" : "")); }
  catch (cause) { throw new TransformError("This pattern isn’t a valid regular expression: " + (cause instanceof Error ? cause.message.replace(/^Invalid regular expression: /, "") : "")); }
  let count = 0;
  // Plain mode inserts the replacement literally ($ has no special meaning); regex mode supports $1 and $<name>.
  const result = text.replace(pattern, (...args) => {
    count++;
    if (!options.regex) return options.caseSensitive ? options.replace : matchCase(args[0] as string, options.replace);
    const named = typeof args.at(-1) === "object" ? args.at(-1) as Record<string, string> : undefined;
    const groups = args.slice(1, named ? -3 : -2) as (string | undefined)[];
    return options.replace.replace(/\$(\$|&|\d{1,2}|<([^>]+)>)/g, (token, key: string, name?: string) => {
      if (key === "$") return "$";
      if (key === "&") return args[0];
      if (name !== undefined) return named?.[name] ?? "";
      const index = Number(key);
      return index >= 1 && index <= groups.length ? groups[index - 1] ?? "" : token;
    }).replace(/\\n/g, "\n").replace(/\\t/g, "\t");
  });
  return { text: result, count };
}

export function lineNumbers(text: string, options: { mode: "add" | "remove"; start: number; separator: string; pad: boolean; skipBlank: boolean }) {
  const lines = splitLines(text);
  if (options.mode === "remove") return lines.map((line) => line.replace(/^\s*\d+\s*(?:[.:)|\]-]\s?|\t| )/, "")).join("\n");
  const total = options.skipBlank ? lines.filter((line) => line.trim()).length : lines.length;
  const width = String(options.start + Math.max(0, total - 1)).length;
  let n = options.start;
  return lines.map((line) => {
    if (options.skipBlank && !line.trim()) return line;
    const label = String(n++);
    return ((options.pad ? label.padStart(width, " ") : label) + options.separator + line).replace(/[ ]+$/, (space) => line.trim() ? space : "");
  }).join("\n");
}
