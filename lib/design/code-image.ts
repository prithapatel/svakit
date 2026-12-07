// Syntax highlighting for Code to Image: highlight.js produces HTML, which we flatten into lines of
// [text, scope] tokens so the same tokens can be shown as HTML and painted on a canvas.

export type Token = { text: string; scope: string };
export const languages: [string, string][] = [
  ["auto", "Auto-detect"], ["javascript", "JavaScript"], ["typescript", "TypeScript"], ["python", "Python"], ["css", "CSS"], ["xml", "HTML / XML"],
  ["json", "JSON"], ["bash", "Shell"], ["go", "Go"], ["rust", "Rust"], ["java", "Java"], ["csharp", "C#"], ["cpp", "C / C++"], ["sql", "SQL"],
  ["php", "PHP"], ["ruby", "Ruby"], ["yaml", "YAML"], ["kotlin", "Kotlin"], ["swift", "Swift"], ["plaintext", "Plain text"],
];

type Hljs = typeof import("highlight.js/lib/core").default;
let engine: Promise<Hljs> | null = null;
/** Loads highlight.js core with a fixed set of languages (about a tenth of the full bundle). */
function loadHighlighter() {
  engine ??= (async () => {
    const hljs = (await import("highlight.js/lib/core")).default;
    const langs = await Promise.all([
      import("highlight.js/lib/languages/javascript"), import("highlight.js/lib/languages/typescript"), import("highlight.js/lib/languages/python"),
      import("highlight.js/lib/languages/css"), import("highlight.js/lib/languages/xml"), import("highlight.js/lib/languages/json"),
      import("highlight.js/lib/languages/bash"), import("highlight.js/lib/languages/go"), import("highlight.js/lib/languages/rust"),
      import("highlight.js/lib/languages/java"), import("highlight.js/lib/languages/csharp"), import("highlight.js/lib/languages/cpp"),
      import("highlight.js/lib/languages/sql"), import("highlight.js/lib/languages/php"), import("highlight.js/lib/languages/ruby"),
      import("highlight.js/lib/languages/yaml"), import("highlight.js/lib/languages/kotlin"), import("highlight.js/lib/languages/swift"),
    ]);
    const names = ["javascript", "typescript", "python", "css", "xml", "json", "bash", "go", "rust", "java", "csharp", "cpp", "sql", "php", "ruby", "yaml", "kotlin", "swift"];
    names.forEach((name, i) => hljs.registerLanguage(name, langs[i].default));
    return hljs;
  })();
  return engine;
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'", nbsp: " " };
const decode = (text: string) => text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => entities[e.toLowerCase()] ?? (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : m));

/** Turns highlight.js HTML into lines of tokens. Nested spans take the innermost scope. */
export function tokensFromHtml(html: string): Token[][] {
  const lines: Token[][] = [[]];
  const stack: string[] = [];
  for (const part of html.split(/(<span class="[^"]*">|<\/span>)/)) {
    if (!part) continue;
    if (part.startsWith("<span")) { stack.push(/class="([^"]*)"/.exec(part)![1].split(/\s+/).map((c) => c.replace(/^hljs-/, "").replace(/_+$/, "")).join(".")); continue; }
    if (part === "</span>") { stack.pop(); continue; }
    const scope = stack[stack.length - 1] ?? "";
    decode(part).split("\n").forEach((piece, i) => {
      if (i > 0) lines.push([]);
      if (piece) lines[lines.length - 1].push({ text: piece, scope });
    });
  }
  return lines;
}

export async function highlight(code: string, language: string): Promise<{ language: string; lines: Token[][] }> {
  const text = code.replace(/\t/g, "  ").replace(/\r\n?/g, "\n");
  if (language === "plaintext") return { language, lines: text.split("\n").map((line) => line ? [{ text: line, scope: "" }] : []) };
  const hljs = await loadHighlighter();
  const result = language === "auto" ? hljs.highlightAuto(text, languages.map(([id]) => id).filter((id) => id !== "auto" && id !== "plaintext")) : hljs.highlight(text, { language, ignoreIllegals: true });
  return { language: result.language ?? "plaintext", lines: tokensFromHtml(result.value) };
}

export type Theme = { name: string; dark: boolean; background: string; text: string; muted: string; chrome: string; colors: Record<string, string> };
const scopes = (keyword: string, string: string, number: string, comment: string, fn: string, type: string, attr: string, tag: string, variable: string) => ({
  keyword, "selector-tag": keyword, literal: number, number, string, regexp: string, "selector-attr": string, "template-tag": keyword, symbol: number,
  comment, quote: comment, doctag: comment, meta: comment, "title.function": fn, "title.function.invoke": fn, title: fn, section: fn,
  type, "title.class": type, "title.class.inherited": type, built_in: type, "selector-class": type, "selector-id": fn,
  attr, attribute: attr, property: attr, params: variable, variable, "variable.language": keyword, "template-variable": variable,
  tag: tag, name: tag, "selector-pseudo": attr, addition: string, deletion: tag, bullet: number, link: string, subst: variable, operator: keyword,
});
export const themes: Theme[] = [
  { name: "Ink", dark: true, background: "#16181d", text: "#e6e6e6", muted: "#5c6370", chrome: "#22252b", colors: scopes("#c792ea", "#c3e88d", "#f78c6c", "#676e95", "#82aaff", "#ffcb6b", "#89ddff", "#f07178", "#eeffff") },
  { name: "Paper", dark: false, background: "#ffffff", text: "#24292f", muted: "#8c959f", chrome: "#f3f4f6", colors: scopes("#cf222e", "#0a3069", "#0550ae", "#6e7781", "#8250df", "#953800", "#0550ae", "#116329", "#24292f") },
  { name: "Midnight", dark: true, background: "#0b1021", text: "#d6deeb", muted: "#4b5779", chrome: "#141a33", colors: scopes("#ff79c6", "#f1fa8c", "#bd93f9", "#6272a4", "#50fa7b", "#8be9fd", "#ffb86c", "#ff5555", "#f8f8f2") },
  { name: "Solar", dark: false, background: "#fdf6e3", text: "#586e75", muted: "#93a1a1", chrome: "#eee8d5", colors: scopes("#859900", "#2aa198", "#d33682", "#93a1a1", "#268bd2", "#b58900", "#cb4b16", "#dc322f", "#657b83") },
];
export const tokenColor = (theme: Theme, scope: string) => {
  if (!scope) return theme.text;
  // Try the full dotted scope, then shorter prefixes: "title.function.invoke" → "title.function" → "title".
  for (let s = scope; s; s = s.includes(".") ? s.slice(0, s.lastIndexOf(".")) : "") if (theme.colors[s]) return theme.colors[s];
  return theme.text;
};
export const tokenStyle = (scope: string) => /(^|\.)comment|quote/.test(scope) ? "italic" : /(^|\.)(keyword|title\.class|section)/.test(scope) ? "bold" : "normal";

export type Backdrop = { name: string; stops: [string, number][] };
export const backgrounds: Backdrop[] = [
  { name: "Sunset", stops: [["#ff9a8b", 0], ["#ff6a88", 55], ["#ff99ac", 100]] }, { name: "Acid", stops: [["#b8f34a", 0], ["#22d3ee", 100]] },
  { name: "Ocean", stops: [["#2563eb", 0], ["#06b6d4", 100]] }, { name: "Violet", stops: [["#7c3aed", 0], ["#db2777", 100]] },
  { name: "Mono", stops: [["#e5e7eb", 0], ["#9ca3af", 100]] }, { name: "Yellow", stops: [["#ffd84d", 0]] }, { name: "None", stops: [] },
];
/** The CSS for a backdrop; gradients run at 135° like the canvas export. */
export const backdropCss = (b: Backdrop) => !b.stops.length ? "transparent" : b.stops.length === 1 ? b.stops[0][0] : `linear-gradient(135deg, ${b.stops.map(([c, at]) => `${c} ${at}%`).join(", ")})`;
