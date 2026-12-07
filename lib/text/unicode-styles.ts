// Unicode "fancy text": letters from the Mathematical Alphanumeric block and friends.
// Each style maps A–Z, a–z, and sometimes 0–9; anything else passes through unchanged.

type Ranges = { upper?: number; lower?: number; digit?: number; exceptions?: Record<string, number> };

const math = (upper: number, lower: number, digit?: number, exceptions?: Record<string, number>): Ranges => ({ upper, lower, digit, exceptions });

function fromRanges(ranges: Ranges) {
  return (char: string) => {
    const code = char.charCodeAt(0);
    if (char.length !== 1) return char;
    if (ranges.exceptions?.[char] !== undefined) return String.fromCodePoint(ranges.exceptions[char]);
    if (code >= 65 && code <= 90 && ranges.upper !== undefined) return String.fromCodePoint(ranges.upper + code - 65);
    if (code >= 97 && code <= 122 && ranges.lower !== undefined) return String.fromCodePoint(ranges.lower + code - 97);
    if (code >= 48 && code <= 57 && ranges.digit !== undefined) return String.fromCodePoint(ranges.digit + code - 48);
    return char;
  };
}
const fromTable = (table: Record<string, string>) => (char: string) => table[char] ?? char;
const zip = (keys: string, values: string) => { const out: Record<string, string> = {}; const v = Array.from(values); Array.from(keys).forEach((key, index) => { out[key] = v[index]; }); return out; };
const lowerLetters = "abcdefghijklmnopqrstuvwxyz";
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + lowerLetters;

const circledDigits: Record<string, number> = { "0": 0x24ea, ...Object.fromEntries(Array.from("123456789", (d, i) => [d, 0x2460 + i])) };
const negativeDigits: Record<string, number> = { "0": 0x24ff, ...Object.fromEntries(Array.from("123456789", (d, i) => [d, 0x2776 + i])) };
const upperOnly = (base: number, digits?: Record<string, number>) => (char: string) => {
  if (digits?.[char] !== undefined) return String.fromCodePoint(digits[char]);
  const upper = char.toUpperCase();
  return upper.length === 1 && upper >= "A" && upper <= "Z" ? String.fromCodePoint(base + upper.charCodeAt(0) - 65) : char;
};

const smallCaps = zip(lowerLetters, "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ");
const superscript = { ...zip(lowerLetters, "ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖᑫʳˢᵗᵘᵛʷˣʸᶻ"), ...zip("ABDEGHIJKLMNOPRTUVW", "ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ"), ...zip("0123456789+-=()", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾") };
const flipTable: Record<string, string> = {
  ...zip(lowerLetters, "ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz"),
  ...zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "∀ᗺƆᗡƎℲ⅁HIſʞ˥WNOԀΌᴚS⊥∩ΛMX⅄Z"),
  ...zip("1234567890", "ƖᄅƐㄣϛ9ㄥ860"),
  ...zip(".,'\"?!()[]{}<>_&;", "˙'‚„¿¡)(][}{><‾⅋؛"),
};
const fullwidth = (char: string) => {
  const code = char.charCodeAt(0);
  if (char === " ") return "\u3000";
  return char.length === 1 && code >= 0x21 && code <= 0x7e ? String.fromCharCode(code + 0xfee0) : char;
};
const combining = (mark: string) => (char: string) => /[\s]/.test(char) ? char : char + mark;

export type FancyStyle = { id: string; name: string; map: (char: string) => string; reverse?: boolean };

export const fancyStyles: FancyStyle[] = [
  { id: "bold", name: "Bold", map: fromRanges(math(0x1d400, 0x1d41a, 0x1d7ce)) },
  { id: "italic", name: "Italic", map: fromRanges(math(0x1d434, 0x1d44e, undefined, { h: 0x210e })) },
  { id: "bold-italic", name: "Bold italic", map: fromRanges(math(0x1d468, 0x1d482)) },
  { id: "sans-bold", name: "Bold sans", map: fromRanges(math(0x1d5d4, 0x1d5ee, 0x1d7ec)) },
  { id: "sans-italic", name: "Italic sans", map: fromRanges(math(0x1d608, 0x1d622)) },
  { id: "sans-bold-italic", name: "Bold italic sans", map: fromRanges(math(0x1d63c, 0x1d656)) },
  { id: "sans", name: "Sans-serif", map: fromRanges(math(0x1d5a0, 0x1d5ba, 0x1d7e2)) },
  { id: "script", name: "Cursive script", map: fromRanges(math(0x1d49c, 0x1d4b6, undefined, { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 })) },
  { id: "bold-script", name: "Bold cursive", map: fromRanges(math(0x1d4d0, 0x1d4ea)) },
  { id: "fraktur", name: "Gothic (Fraktur)", map: fromRanges(math(0x1d504, 0x1d51e, undefined, { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 })) },
  { id: "bold-fraktur", name: "Bold gothic", map: fromRanges(math(0x1d56c, 0x1d586)) },
  { id: "double-struck", name: "Double-struck", map: fromRanges(math(0x1d538, 0x1d552, 0x1d7d8, { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 })) },
  { id: "monospace", name: "Monospace", map: fromRanges(math(0x1d670, 0x1d68a, 0x1d7f6)) },
  { id: "circled", name: "Bubbles", map: fromRanges({ upper: 0x24b6, lower: 0x24d0, exceptions: circledDigits }) },
  { id: "negative-circled", name: "Dark bubbles", map: upperOnly(0x1f150, negativeDigits) },
  { id: "squared", name: "Squares", map: upperOnly(0x1f130) },
  { id: "negative-squared", name: "Dark squares", map: upperOnly(0x1f170) },
  { id: "fullwidth", name: "Wide (full-width)", map: fullwidth },
  { id: "small-caps", name: "Small caps", map: (char) => smallCaps[char.toLowerCase()] ?? char },
  { id: "superscript", name: "Tiny (superscript)", map: (char) => superscript[char] ?? superscript[char.toLowerCase()] ?? char },
  { id: "strikethrough", name: "Strikethrough", map: combining("\u0336") },
  { id: "slash", name: "Slashed", map: combining("\u0338") },
  { id: "underline", name: "Underline", map: combining("\u0332") },
  { id: "double-underline", name: "Double underline", map: combining("\u0333") },
  { id: "upside-down", name: "Upside down", map: fromTable(flipTable), reverse: true },
  { id: "mirrored", name: "Backwards", map: (char) => char, reverse: true },
];

const graphemes = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment);

export function applyStyle(text: string, id: string) {
  const style = fancyStyles.find((candidate) => candidate.id === id);
  if (!style) return text;
  if (!style.reverse) return Array.from(text, style.map).join("");
  // Reverse line by line so multi-line text stays in its order.
  return text.split("\n").map((line) => graphemes(line).reverse().map((part) => part.length === 1 ? style.map(part) : part).join("")).join("\n");
}

/** Which styles each focused generator shows. */
export const stylePresets: Record<string, string[]> = {
  "bold-text-generator": ["bold", "sans-bold", "bold-italic", "sans-bold-italic", "bold-script", "bold-fraktur"],
  "italic-text-generator": ["italic", "sans-italic", "bold-italic", "sans-bold-italic"],
  "cursive-text-generator": ["script", "bold-script", "fraktur", "bold-fraktur"],
  "bubble-text": ["circled", "negative-circled", "squared", "negative-squared"],
  "small-caps-text": ["small-caps", "superscript"],
  "strikethrough-text": ["strikethrough", "slash", "underline", "double-underline"],
  "upside-down-text": ["upside-down", "mirrored"],
};

// Reverse lookup: every styled character back to the plain one.
let plainTable: Map<string, string> | null = null;
function plainMap() {
  if (plainTable) return plainTable;
  plainTable = new Map();
  for (const style of fancyStyles) {
    if (style.reverse) continue;
    for (const char of letters + "0123456789") {
      const styled = style.map(char);
      if (styled !== char && Array.from(styled).length === 1 && !plainTable.has(styled)) plainTable.set(styled, char);
    }
  }
  // Small caps are drawn from lowercase letters.
  for (const [plain, small] of Object.entries(smallCaps)) plainTable.set(small, plain);
  return plainTable;
}
const flipBack = Object.fromEntries(Object.entries(flipTable).filter(([plain, flipped]) => plain !== flipped).map(([plain, flipped]) => [flipped, plain]));

/** Turns styled Unicode letters back into ordinary text. */
export function toPlainText(text: string, options: { upsideDown: boolean }) {
  let out = text.replace(/[\u0332\u0333\u0336\u0338]/g, "");
  if (options.upsideDown) out = out.split("\n").map((line) => graphemes(line).reverse().map((part) => flipBack[part] ?? part).join("")).join("\n");
  const table = plainMap();
  out = Array.from(out, (char) => table.get(char) ?? char).join("");
  // NFKC folds the remaining compatibility forms (full-width, ℝ, ﬁ ligatures, superscripts).
  return out.normalize("NFKC");
}
