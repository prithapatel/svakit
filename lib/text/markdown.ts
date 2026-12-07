// Markdown helpers: table of contents, links, HTML in both directions, formatting, plain text.
import { Marked, marked } from "marked";
import type { Token, Tokens } from "marked";
import { escapeHtml } from "../print-document.ts";
import { stripHtml } from "./clean.ts";

/** Plain text of inline tokens (no formatting marks). */
function plainInline(tokens: Token[] | undefined): string {
  return (tokens ?? []).map((token) => {
    if ("tokens" in token && token.tokens?.length) return plainInline(token.tokens);
    if (token.type === "image") return (token as Tokens.Image).text;
    if (token.type === "br") return " ";
    return "text" in token ? String(token.text) : "";
  }).join("");
}
const decodeEntities = (text: string) => text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name]!);

/** GitHub-style heading anchors, with -1, -2… for repeated headings. */
function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}-${count}` : base;
  };
}

export type Heading = { depth: number; text: string; slug: string };
export function headings(markdown: string): Heading[] {
  const slug = slugger();
  const out: Heading[] = [];
  marked.walkTokens(marked.lexer(markdown, { gfm: true }), (token) => {
    if (token.type !== "heading") return;
    const text = decodeEntities(plainInline((token as Tokens.Heading).tokens)).trim();
    out.push({ depth: (token as Tokens.Heading).depth, text, slug: slug(text) });
  });
  return out;
}

export function markdownToc(markdown: string, options: { min: number; max: number; ordered: boolean; links: boolean; skipFirst: boolean; marker: string }) {
  let list = headings(markdown);
  if (options.skipFirst && list[0]?.depth === Math.min(...list.map((h) => h.depth))) list = list.slice(1);
  list = list.filter((heading) => heading.depth >= options.min && heading.depth <= options.max);
  if (!list.length) return "";
  const top = Math.min(...list.map((heading) => heading.depth));
  const counters: number[] = [];
  return list.map((heading) => {
    const level = heading.depth - top;
    counters.length = level + 1;
    counters[level] = (counters[level] ?? 0) + 1;
    const indent = (options.ordered ? "   " : "  ").repeat(level);
    const label = options.links ? `[${heading.text.replace(/([[\]\\])/g, "\\$1")}](#${heading.slug})` : heading.text;
    return indent + (options.ordered ? counters[level] + ". " : options.marker + " ") + label;
  }).join("\n");
}

export type MarkdownLink = { text: string; url: string; title: string; image: boolean };
export function markdownLinks(markdown: string): MarkdownLink[] {
  const out: MarkdownLink[] = [];
  marked.walkTokens(marked.lexer(markdown, { gfm: true }), (token) => {
    if (token.type === "link") { const link = token as Tokens.Link; out.push({ text: decodeEntities(plainInline(link.tokens)).trim() || link.href, url: link.href, title: link.title ?? "", image: false }); }
    else if (token.type === "image") { const image = token as Tokens.Image; out.push({ text: image.text, url: image.href, title: image.title ?? "", image: true }); }
    else if (token.type === "html") {
      // Raw <a href> and <img src> in the Markdown count too.
      for (const match of (token as Tokens.HTML).raw.matchAll(/<(a|img)\b[^>]*?\b(href|src)\s*=\s*(["'])(.*?)\3[^>]*>/gi)) out.push({ text: "", url: match[4], title: "", image: match[1].toLowerCase() === "img" });
    }
  });
  return out;
}

const csvCell = (value: string) => /[",\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
export function formatLinks(links: MarkdownLink[], options: { format: "urls" | "text-url" | "markdown" | "csv"; images: boolean; unique: boolean; externalOnly: boolean }) {
  let list = links.filter((link) => options.images || !link.image);
  if (options.externalOnly) list = list.filter((link) => /^(?:https?:)?\/\//i.test(link.url));
  if (options.unique) { const seen = new Set<string>(); list = list.filter((link) => !seen.has(link.url) && Boolean(seen.add(link.url))); }
  if (options.format === "urls") return list.map((link) => link.url).join("\n");
  if (options.format === "text-url") return list.map((link) => (link.text ? link.text + " — " : "") + link.url).join("\n");
  if (options.format === "markdown") return list.map((link) => `- ${link.image ? "!" : ""}[${link.text || link.url}](${link.url})`).join("\n");
  return ["text,url,title,type", ...list.map((link) => [link.text, link.url, link.title, link.image ? "image" : "link"].map(csvCell).join(","))].join("\n");
}

const documentStyle = `body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:16px/1.6 system-ui,sans-serif;color:#1f2328}
pre,code{font-family:ui-monospace,Consolas,monospace;font-size:.9em}pre{background:#f6f8fa;padding:1rem;overflow:auto;border-radius:6px}
code{background:#f6f8fa;padding:.1em .3em;border-radius:4px}pre code{background:none;padding:0}
table{border-collapse:collapse}th,td{border:1px solid #d0d7de;padding:.4em .8em}blockquote{margin:0;padding-left:1em;border-left:4px solid #d0d7de;color:#59636e}
img{max-width:100%}`;

export function markdownToHtml(markdown: string, options: { gfm: boolean; breaks: boolean; headingIds: boolean; document: boolean; title?: string }) {
  const slug = slugger();
  const instance = new Marked({ gfm: options.gfm, breaks: options.breaks, async: false });
  if (options.headingIds) instance.use({ renderer: { heading({ tokens, depth }) { return `<h${depth} id="${escapeHtml(slug(decodeEntities(plainInline(tokens)).trim()))}">${this.parser.parseInline(tokens)}</h${depth}>\n`; } } });
  const body = instance.parse(markdown) as string;
  if (!options.document) return body;
  const title = options.title ?? headings(markdown)[0]?.text ?? "Document";
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>\n${documentStyle}\n</style>\n</head>\n<body>\n${body}</body>\n</html>\n`;
}

/** Text a reader sees, for comparing Markdown while ignoring formatting changes. */
export function markdownToPlain(markdown: string) {
  return stripHtml(marked.parse(markdown, { async: false, gfm: true }) as string, { lineBreaks: true, links: false });
}

type TurndownOptions = { headingStyle: "atx" | "setext"; bulletListMarker: "-" | "*" | "+"; codeBlockStyle: "fenced" | "indented"; linkStyle: "inlined" | "referenced" };
export async function htmlToMarkdown(html: string, options: TurndownOptions) {
  const [{ default: TurndownService }, { tables, taskListItems }] = await Promise.all([import("turndown"), import("turndown-plugin-gfm")]);
  const service = new TurndownService({ ...options, emDelimiter: "*", hr: "---", fence: "```" });
  service.use([tables, taskListItems]);
  service.remove(["script", "style", "noscript", "template", "head"]);
  service.addRule("strikethrough", { filter: ["del", "s"], replacement: (content) => "~~" + content + "~~" });
  // One space after list markers, which is what most Markdown is written with.
  service.addRule("listItem", {
    filter: "li",
    replacement(content, node, opts) {
      const parent = node.parentNode as HTMLElement | null;
      let prefix = opts.bulletListMarker + " ";
      if (parent?.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") ?? 1);
        prefix = start + Array.prototype.indexOf.call(parent.children, node) + ". ";
      }
      const body = content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n/gm, "\n" + " ".repeat(prefix.length));
      return prefix + body + (node.nextSibling && !/\n$/.test(body) ? "\n" : "");
    },
  });
  return service.turndown(html).replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export async function formatMarkdown(markdown: string, options: { proseWrap: "preserve" | "always" | "never"; printWidth: number }) {
  const [prettier, plugin] = await Promise.all([import("prettier/standalone"), import("prettier/plugins/markdown")]);
  return prettier.format(markdown, { parser: "markdown", plugins: [plugin], proseWrap: options.proseWrap, printWidth: options.printWidth });
}
