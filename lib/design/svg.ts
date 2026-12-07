// SVG inspection and optimization. Parsing uses fast-xml-parser so the same code runs in Node tests.

import { XMLParser, XMLValidator } from "fast-xml-parser";
import { parseColor, toHex } from "./color.ts";

type Node = Record<string, unknown> & { ":@"?: Record<string, string> };
export type SvgElement = { tag: string; attrs: Record<string, string>; children: SvgElement[]; text: string };

export class SvgError extends Error {}

function parseSvg(source: string): SvgElement {
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: "", allowBooleanAttributes: true, parseAttributeValue: false, trimValues: false, processEntities: true });
  // The parser is lenient about unclosed tags; browsers are not, so validate first.
  const valid = XMLValidator.validate(source, { allowBooleanAttributes: true });
  if (valid !== true) throw new SvgError(`This isn’t valid SVG markup: ${valid.err.msg} (line ${valid.err.line}).`);
  let nodes: Node[];
  try { nodes = parser.parse(source) as Node[]; } catch (cause) { throw new SvgError("This isn’t valid SVG markup: " + (cause instanceof Error ? cause.message : String(cause))); }
  const convert = (node: Node): SvgElement | null => {
    const tag = Object.keys(node).find((key) => key !== ":@");
    if (!tag || tag.startsWith("?") || tag === "#comment") return null;
    if (tag === "#text") return { tag, attrs: {}, children: [], text: String(node[tag] ?? "") };
    const kids = (node[tag] as Node[] | undefined) ?? [];
    const children = kids.map(convert).filter((c): c is SvgElement => !!c);
    return { tag, attrs: { ...(node[":@"] ?? {}) }, children: children.filter((c) => c.tag !== "#text"), text: children.filter((c) => c.tag === "#text").map((c) => c.text).join("").trim() };
  };
  const root = nodes.map(convert).find((n) => n && n.tag !== "#text" && n.tag !== "!DOCTYPE");
  if (!root || root.tag.replace(/^.*:/, "") !== "svg") throw new SvgError("No <svg> element found. Paste SVG markup that starts with <svg …>.");
  return root;
}

const walk = (el: SvgElement, visit: (el: SvgElement, depth: number) => void, depth = 0) => { visit(el, depth); for (const c of el.children) walk(c, visit, depth + 1); };

const lengthPx = (value: string | undefined) => {
  if (!value) return null;
  const m = /^\s*([\d.]+)\s*(px|pt|pc|mm|cm|in|em|%)?\s*$/.exec(value);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ?? "px";
  return unit === "%" || unit === "em" ? null : n * ({ px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 } as Record<string, number>)[unit];
};

export type SvgReport = {
  width: string | null; height: string | null; viewBox: number[] | null; renderWidth: number; renderHeight: number;
  elements: { tag: string; count: number }[]; total: number; depth: number;
  colors: { hex: string; uses: number }[]; ids: string[]; classes: string[]; fonts: string[];
  pathCommands: number; images: { href: string; embedded: boolean; bytes: number }[];
  warnings: string[]; title: string; description: string; hasStyle: boolean; animated: boolean;
};

const colorAttrs = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"];
const eventAttr = /^on[a-z]+$/i;

export function inspectSvg(source: string): SvgReport {
  const root = parseSvg(source);
  const counts = new Map<string, number>(), colors = new Map<string, number>(), ids: string[] = [], classes = new Set<string>(), fonts = new Set<string>();
  const images: SvgReport["images"] = [], warnings = new Set<string>();
  let total = 0, depth = 0, pathCommands = 0, title = "", description = "", hasStyle = false, animated = false;
  const addColor = (raw: string) => {
    for (const token of raw.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b[a-z]{3,20}\b/gi) ?? []) {
      if (/^(none|currentcolor|inherit|transparent|url|initial|unset)$/i.test(token)) continue;
      const color = parseColor(token);
      if (color) { const hex = toHex(color); colors.set(hex, (colors.get(hex) ?? 0) + 1); }
    }
  };
  walk(root, (el, d) => {
    const tag = el.tag.replace(/^svg:/, "");
    total++; depth = Math.max(depth, d);
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
    if (el.attrs.id) ids.push(el.attrs.id);
    for (const c of (el.attrs.class ?? "").split(/\s+/).filter(Boolean)) classes.add(c);
    for (const name of colorAttrs) if (el.attrs[name]) addColor(el.attrs[name]);
    const style = el.attrs.style ?? "";
    for (const m of style.matchAll(/(fill|stroke|stop-color|flood-color|color)\s*:\s*([^;]+)/gi)) addColor(m[2]);
    const family = el.attrs["font-family"] ?? /font-family\s*:\s*([^;]+)/i.exec(style)?.[1];
    if (family) fonts.add(family.replace(/["']/g, "").trim());
    if (tag === "path" && el.attrs.d) pathCommands += (el.attrs.d.match(/[a-df-z]/gi) ?? []).length;
    if (tag === "title" && !title) title = el.text;
    if (tag === "desc" && !description) description = el.text;
    if (tag === "style") { hasStyle = true; for (const m of el.text.matchAll(/(fill|stroke|stop-color|color)\s*:\s*([^;}]+)/gi)) addColor(m[2]); for (const m of el.text.matchAll(/font-family\s*:\s*([^;}]+)/gi)) fonts.add(m[1].replace(/["']/g, "").trim()); }
    if (/^(animate|animateTransform|animateMotion|set)$/.test(tag) || /@keyframes|animation\s*:/.test(tag === "style" ? el.text : style)) animated = true;
    if (tag === "script") warnings.add("Contains a <script>. Browsers run it when the SVG is opened directly or inlined, so only use SVGs with scripts from people you trust.");
    if (Object.keys(el.attrs).some((a) => eventAttr.test(a))) warnings.add("Has event handler attributes (like onclick or onload), which can run code.");
    if (tag === "foreignObject") warnings.add("Contains a <foreignObject> with HTML inside; some tools and image viewers don’t support it.");
    const href = el.attrs.href ?? el.attrs["xlink:href"];
    if (href && /^\s*javascript:/i.test(href)) warnings.add("Has a javascript: link.");
    if (tag === "image" && href) {
      const embedded = href.startsWith("data:");
      images.push({ href: embedded ? href.slice(0, 40) + "…" : href, embedded, bytes: embedded ? Math.round(href.length * 0.75) : 0 });
      if (!embedded) warnings.add("Links to an external image, which won’t load when the SVG is used as an image or opened offline.");
    }
    if ((tag === "text" || tag === "tspan") && !family && fonts.size === 0) fonts.add("(default font)");
  });
  const viewBox = root.attrs.viewBox?.trim().split(/[\s,]+/).map(Number);
  const validViewBox = viewBox && viewBox.length === 4 && viewBox.every(Number.isFinite) ? viewBox : null;
  if (!validViewBox) warnings.add("No viewBox, so the SVG won’t scale cleanly when resized with CSS.");
  if (!title && !root.attrs["aria-label"]) warnings.add("No <title> or aria-label, so screen readers can’t describe it when inlined.");
  const w = lengthPx(root.attrs.width), h = lengthPx(root.attrs.height);
  const renderWidth = w ?? (validViewBox && h ? h * validViewBox[2] / validViewBox[3] : validViewBox?.[2] ?? 300);
  const renderHeight = h ?? (validViewBox && w ? w * validViewBox[3] / validViewBox[2] : validViewBox?.[3] ?? 150);
  fonts.delete("(default font)");
  return {
    width: root.attrs.width ?? null, height: root.attrs.height ?? null, viewBox: validViewBox, renderWidth, renderHeight,
    elements: [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    total, depth, colors: [...colors].map(([hex, uses]) => ({ hex, uses })).sort((a, b) => b.uses - a.uses), ids, classes: [...classes], fonts: [...fonts],
    pathCommands, images, warnings: [...warnings], title, description, hasStyle, animated,
  };
}

export type OptimizeOptions = { precision: number; multipass: boolean; keepViewBox: boolean; removeDimensions: boolean; keepIds: boolean; keepTitle: boolean; prefixIds: string };
export const defaultOptimize: OptimizeOptions = { precision: 3, multipass: true, keepViewBox: true, removeDimensions: false, keepIds: false, keepTitle: true, prefixIds: "" };

export async function optimizeSvg(source: string, o: OptimizeOptions) {
  parseSvg(source); // clear error for non-SVG input
  const { optimize } = await import("svgo/browser");
  const overrides: Record<string, unknown> = {
    cleanupNumericValues: { floatPrecision: o.precision },
    convertPathData: { floatPrecision: o.precision },
    convertTransform: { floatPrecision: o.precision },
  };
  if (o.keepIds) overrides.cleanupIds = false;
  if (o.keepTitle) overrides.removeDesc = false;
  const plugins: unknown[] = [{ name: "preset-default", params: { overrides } }];
  // SVGO 4 keeps <title> by default (it names the image for screen readers); removing it is opt-in.
  if (!o.keepTitle) plugins.push("removeTitle");
  if (o.removeDimensions) plugins.push("removeDimensions");
  if (o.prefixIds.trim()) plugins.push({ name: "prefixIds", params: { prefix: o.prefixIds.trim(), delim: "-" } });
  // SVGO 4 keeps the viewBox by default; removing it is opt-in.
  if (!o.keepViewBox) plugins.push("removeViewBox");
  plugins.push("removeScripts");
  const result = optimize(source, { multipass: o.multipass, plugins: plugins as never });
  return result.data;
}

/** Makes an SVG safe to show inline: drops scripts, event handlers, and javascript: links. Rendering via <img> is safer still. */
export const byteLength = (text: string) => new TextEncoder().encode(text).length;
export const svgToDataUrl = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
export const svgToBase64 = (svg: string) => {
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return "data:image/svg+xml;base64," + btoa(binary);
};
/** JSX attribute names for the common SVG attributes, for pasting into React. */
export function svgToJsx(svg: string) {
  return svg
    .replace(/<\?xml[^>]*>\s*/g, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s([a-z]+)-([a-z])([a-z-]*)=/g, (_, a: string, b: string, rest: string) => ` ${a}${b.toUpperCase()}${rest.replace(/-([a-z])/g, (__, c: string) => c.toUpperCase())}=`)
    .replace(/\sxlink:href=/g, " href=").replace(/\sxmlns:xlink="[^"]*"/g, "").replace(/\sclass=/g, " className=")
    .replace(/\sstyle="([^"]*)"/g, (_, css: string) => " style={{" + css.split(";").filter((d) => d.includes(":")).map((d) => { const [p, ...v] = d.split(":"); return `${p.trim().replace(/-([a-z])/g, (__, c: string) => c.toUpperCase())}: ${JSON.stringify(v.join(":").trim())}`; }).join(", ") + "}}");
}
