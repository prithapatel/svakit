/**
 * Splits text into words for identifier-style cases. Handles spaces, punctuation, separators
 * (- _ . /), camelCase humps, acronyms ("parseHTTPResponse" → parse, HTTP, Response), and digits.
 */
export function words(text: string): string[] {
  return text
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const lower = (word: string) => word.toLocaleLowerCase();
const capital = (word: string) => word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase();

/** Applies a converter to each line, so a list of names converts in one go. */
const perLine = (convert: (line: string) => string) => (input: string) => input.split(/\r?\n/).map((line) => line.trim() ? convert(line) : line).join("\n");

export const camelCase = perLine((line) => words(line).map((word, index) => index ? capital(word) : lower(word)).join(""));
export const pascalCase = perLine((line) => words(line).map(capital).join(""));
export const snakeCase = perLine((line) => words(line).map(lower).join("_"));
export const constantCase = perLine((line) => words(line).map((word) => word.toLocaleUpperCase()).join("_"));
export const kebabCase = perLine((line) => words(line).map(lower).join("-"));
export const dotCase = perLine((line) => words(line).map(lower).join("."));
export const pathCase = perLine((line) => words(line).map(lower).join("/"));

const small = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "per", "the", "to", "via", "vs", "with"]);
/**
 * Title Case in the common headline style: small words stay lowercase unless first or last,
 * words already in all caps (acronyms like NASA) are kept, and hyphenated parts are each capitalized.
 */
export const titleCase = perLine((line) => {
  const parts = line.split(/(\s+)/);
  const indexes = parts.map((part, index) => (part.trim() ? index : -1)).filter((index) => index >= 0);
  return parts.map((part, index) => {
    if (!part.trim()) return part;
    // A word after ":" or a dash starts a subtitle, so it is capitalized like a first word.
    const previous = indexes.filter((at) => at < index).pop();
    const first = index === indexes[0] || (previous !== undefined && /[:—–!?.]$/.test(parts[previous]));
    const last = index === indexes[indexes.length - 1];
    return part.split("-").map((piece, at, pieces) => {
      const bare = piece.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (bare.length > 1 && bare === bare.toLocaleUpperCase() && /\p{L}/u.test(bare)) return piece;
      // Inside a hyphenated word ("state-of-the-art"), only the outer pieces count as first or last.
      const edge = (at === 0 && first) || (at === pieces.length - 1 && last);
      if (!edge && small.has(bare.toLocaleLowerCase())) return piece.toLocaleLowerCase();
      return piece.toLocaleLowerCase().replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase());
    }).join("-");
  }).join("");
});

/** Sentence case: lowercase, then capitalize the first letter of each sentence. "I" stays capital. */
export function sentenceCase(input: string) {
  return input.toLocaleLowerCase()
    .replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toLocaleUpperCase())
    .replace(/\bi\b/g, "I");
}

/** URL slugs: accents removed, lowercase, words joined by the separator. */
export function slugify(input: string, separator = "-", maxLength = 0) {
  return input.split(/\r?\n/).map((line) => {
    const slug = line.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ł/g, "l")
      .toLocaleLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, separator).replace(new RegExp(`^\\${separator}+|\\${separator}+$`, "g"), "");
    if (!maxLength || slug.length <= maxLength) return slug;
    // Cut at a word boundary when possible.
    const cut = slug.slice(0, maxLength), at = cut.lastIndexOf(separator);
    return (at > maxLength / 2 ? cut.slice(0, at) : cut).replace(new RegExp(`\\${separator}+$`), "");
  }).join("\n");
}
