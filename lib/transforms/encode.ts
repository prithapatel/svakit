export class TransformError extends Error {
  line?: number;
  column?: number;
  constructor(message: string, line?: number, column?: number) { super(message); this.line = line; this.column = column; }
}

const utf8 = new TextEncoder();
const decodeUtf8 = (bytes: Uint8Array) => {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new TransformError("These bytes are not valid UTF-8 text."); }
};

/** Text to numbers in a base, one group per UTF-8 byte (binary, octal, hex) or per character (code points). */
export function bytesToText(input: string, base: 2 | 8 | 16) {
  const name = base === 2 ? "binary" : base === 8 ? "octal" : "hexadecimal";
  const digits = base === 2 ? "[01]" : base === 8 ? "[0-7]" : "[0-9a-f]";
  let clean = input.trim().replace(/\b0[xob]/gi, "").replace(/\\x/gi, " ");
  if (!clean) return "";
  const width = base === 2 ? 8 : base === 8 ? 3 : 2;
  // Without separators, read fixed-width groups.
  if (!/[\s,;:-]/.test(clean)) clean = clean.match(new RegExp(`.{1,${width}}`, "g"))!.join(" ");
  const groups = clean.split(/[\s,;:-]+/).filter(Boolean);
  const bad = groups.find((group) => !new RegExp(`^${digits}+$`, "i").test(group) || parseInt(group, base) > 255);
  if (bad) throw new TransformError(`“${bad}” is not a ${name} byte (00–FF).`);
  return decodeUtf8(Uint8Array.from(groups, (group) => parseInt(group, base)));
}
export function textToBytes(input: string, base: 2 | 8 | 16, separator = " ", upper = false) {
  const width = base === 2 ? 8 : base === 8 ? 3 : 2;
  // Uppercase only the digits, never the separator (like "\x").
  return Array.from(utf8.encode(input), (byte) => { const digits = byte.toString(base).padStart(width, "0"); return upper ? digits.toUpperCase() : digits; }).join(separator);
}

/** Characters to their numeric codes (code points), decimal or hex, and back. */
export const textToCodes = (input: string, format: "decimal" | "hex") => Array.from(input, (char) => format === "hex" ? "0x" + char.codePointAt(0)!.toString(16).toUpperCase() : String(char.codePointAt(0))).join(" ");
export function codesToText(input: string) {
  const parts = input.trim().split(/[\s,;]+/).filter(Boolean);
  return parts.map((part) => {
    const value = /^(0x|u\+|\\u|#x)/i.test(part) ? parseInt(part.replace(/^(0x|u\+|\\u|#x)/i, ""), 16) : Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) throw new TransformError(`“${part}” is not a character code.`);
    return String.fromCodePoint(value);
  }).join("");
}
export const textToCodePoints = (input: string) => Array.from(input, (char) => "U+" + char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ");

// RFC 4648 Base32.
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(input: string, padding = true) {
  const bytes = utf8.encode(input);
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return padding ? out.padEnd(Math.ceil(out.length / 8) * 8, "=") : out;
}
export function base32Decode(input: string) {
  const clean = input.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0, value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new TransformError(`“${char}” is not a Base32 character (A–Z, 2–7).`);
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return decodeUtf8(Uint8Array.from(bytes));
}

/** Escapes characters outside printable ASCII in the chosen syntax. */
export function unicodeEscape(input: string, format: "js" | "es6" | "css" | "html-hex" | "html-dec" | "python", all = false) {
  return Array.from(input, (char) => {
    const code = char.codePointAt(0)!;
    if (!all && code >= 0x20 && code < 0x7f) return char;
    if (!all && (char === "\n" || char === "\t")) return char;
    const hex = code.toString(16).toUpperCase();
    switch (format) {
      case "js": return code > 0xffff ? [...char.split("")].map((unit) => "\\u" + unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")).join("") : "\\u" + hex.padStart(4, "0");
      case "es6": return "\\u{" + hex + "}";
      case "css": return "\\" + hex + " ";
      case "html-hex": return "&#x" + hex + ";";
      case "html-dec": return "&#" + code + ";";
      case "python": return code > 0xffff ? "\\U" + hex.padStart(8, "0") : "\\u" + hex.padStart(4, "0");
    }
  }).join("");
}
/** Decodes every common escape syntax: \uXXXX (with surrogate pairs), \u{…}, \UXXXXXXXX, \xXX, CSS \XXXX, and HTML numeric references. */
export function unicodeUnescape(input: string) {
  return input
    .replace(/\\u\{([0-9a-f]{1,6})\}/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\U([0-9a-fA-F]{8})/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/(?:\\u[0-9a-f]{4})+/gi, (run) => String.fromCharCode(...run.split("\\u").filter(Boolean).map((hex) => parseInt(hex, 16))))
    .replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    // CSS escapes: 2–6 hex digits, ended by a space or a non-hex character.
    .replace(/\\([0-9a-f]{2,6})(?: |(?![0-9a-f]))/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

// HTML entities: the full Latin-1 set (160–255) plus the most used others.
const latin1 = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ");
const named: Record<string, number> = { quot: 34, amp: 38, apos: 39, lt: 60, gt: 62, OElig: 338, oelig: 339, Scaron: 352, scaron: 353, Yuml: 376, fnof: 402, circ: 710, tilde: 732, ensp: 8194, emsp: 8195, thinsp: 8201, zwnj: 8204, zwj: 8205, ndash: 8211, mdash: 8212, lsquo: 8216, rsquo: 8217, sbquo: 8218, ldquo: 8220, rdquo: 8221, bdquo: 8222, dagger: 8224, Dagger: 8225, bull: 8226, hellip: 8230, permil: 8240, prime: 8242, Prime: 8243, lsaquo: 8249, rsaquo: 8250, euro: 8364, trade: 8482, larr: 8592, uarr: 8593, rarr: 8594, darr: 8595, harr: 8596, rArr: 8658, hArr: 8660, minus: 8722, infin: 8734, ne: 8800, le: 8804, ge: 8805, asymp: 8776, sum: 8721, radic: 8730, check: 10003, hearts: 9829, spades: 9824, clubs: 9827, diams: 9830, alpha: 945, beta: 946, gamma: 947, delta: 948, pi: 960, sigma: 963, omega: 969, Omega: 937, mu: 956 };
latin1.forEach((name, index) => { named[name] = 160 + index; });
const byCode = new Map(Object.entries(named).map(([name, code]) => [code, name]));

export function htmlEncode(input: string, options: { nonAscii: "keep" | "named" | "numeric"; quotes: boolean }) {
  return Array.from(input, (char) => {
    const code = char.codePointAt(0)!;
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (options.quotes && char === '"') return "&quot;";
    if (options.quotes && char === "'") return "&#39;";
    if (code < 128 || options.nonAscii === "keep") return char;
    if (options.nonAscii === "named" && byCode.has(code)) return "&" + byCode.get(code) + ";";
    return "&#" + code + ";";
  }).join("");
}
export function htmlDecode(input: string) {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    // Named references need their semicolon, except the handful browsers accept without one.
    const code = named[body];
    return code !== undefined && (match.endsWith(";") || ["amp", "lt", "gt", "quot", "nbsp", "copy", "reg"].includes(body)) ? String.fromCodePoint(code) : match;
  });
}

export function rot13(input: string, rot47 = false) {
  if (rot47) return input.replace(/[!-~]/g, (char) => String.fromCharCode(33 + ((char.charCodeAt(0) - 33 + 47) % 94)));
  return input.replace(/[a-z]/gi, (char) => { const base = char <= "Z" ? 65 : 97; return String.fromCharCode(base + ((char.charCodeAt(0) - base + 13) % 26)); });
}

const morseTable: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", _: "..--.-", '"': ".-..-.", $: "...-..-", "@": ".--.-.",
};
const fromMorse = new Map(Object.entries(morseTable).map(([char, code]) => [code, char]));
export const looksLikeMorse = (input: string) => /^[\s./|·•−–—_-]+$/.test(input.trim()) && /[.·•]|-/.test(input);
/** Letters are separated by spaces and words by " / ". Unknown characters are kept in brackets. */
export function toMorse(input: string) {
  return input.trim().toUpperCase().split(/\s+/).map((word) => Array.from(word, (char) => morseTable[char] ?? `[${char}]`).join(" ")).join(" / ");
}
export function fromMorseCode(input: string) {
  return input.trim().replace(/[·•]/g, ".").replace(/[−–—_]/g, "-").split(/\s*[/|]\s*|\s{3,}/).map((word) => word.split(/\s+/).filter(Boolean).map((code) => fromMorse.get(code) ?? "�").join("")).join(" ");
}

export const regexEscape = (input: string) => input.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

/** The inside of a JSON string literal for the text, optionally with the quotes. */
export const jsonEscape = (input: string, quotes: boolean) => { const quoted = JSON.stringify(input); return quotes ? quoted : quoted.slice(1, -1); };
export function jsonUnescape(input: string) {
  const text = input.trim();
  const literal = /^"[\s\S]*"$/.test(text) ? text : '"' + text.replace(/(?<!\\)"/g, '\\"') + '"';
  try { return JSON.parse(literal.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")) as string; }
  catch { throw new TransformError("This text has an invalid escape sequence. JSON allows \\\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX."); }
}
