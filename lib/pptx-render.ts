import type { Element, Fill, Slide } from "pptxtojson";

export type ParsedDeck = { slides: Slide[]; size: { width: number; height: number } };

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const num = (value: number) => Math.round(value * 100) / 100;

const sans = "'Segoe UI', Carlito, Arial, 'Helvetica Neue', 'Noto Sans', sans-serif";
const serif = "Cambria, Caladea, Georgia, 'Times New Roman', 'Noto Serif', serif";
const mono = "Consolas, 'Courier New', 'Liberation Mono', monospace";

/** Adds fallbacks to each font in slide HTML, so a missing font (often Calibri) doesn't drop to the browser's serif default. */
export function withFontFallbacks(html: string) {
  return html.replace(/font-family:\s*([^;"]+)/g, (_, families: string) => {
    const first = families.split(",")[0].trim().replace(/^['"]|['"]$/g, "");
    const fallback = /courier|consol|mono|code/i.test(first) ? mono : /times|georgia|cambria|garamond|book|serif|minion|palatino/i.test(first) && !/sans/i.test(first) ? serif : sans;
    return "font-family: '" + first.replace(/'/g, "") + "', " + fallback;
  });
}

function fillCss(fill: Fill | null | undefined) {
  if (!fill) return "";
  switch (fill.type) {
    case "color": return "background:" + fill.value + ";";
    case "image": return fill.value.base64 ? "background:url('" + fill.value.base64 + "') center/cover no-repeat;" : "";
    case "gradient": {
      const stops = fill.value.colors.map((stop) => stop.color + " " + stop.pos).join(",");
      return fill.value.path === "line" ? "background:linear-gradient(" + ((fill.value.rot + 90) % 360) + "deg," + stops + ");" : "background:radial-gradient(" + stops + ");";
    }
    case "pattern": return "background:" + fill.value.foregroundColor + ";";
  }
}

function svgFill(fill: Fill | null | undefined, id: string): { defs: string; paint: string } {
  if (!fill) return { defs: "", paint: "none" };
  if (fill.type === "color") return { defs: "", paint: fill.value };
  if (fill.type === "pattern") return { defs: "", paint: fill.value.foregroundColor };
  if (fill.type === "image") return fill.value.base64
    ? { defs: '<pattern id="' + id + '" patternUnits="objectBoundingBox" width="1" height="1"><image href="' + fill.value.base64 + '" width="100%" height="100%" preserveAspectRatio="xMidYMid slice"/></pattern>', paint: "url(#" + id + ")" }
    : { defs: "", paint: "none" };
  const stops = fill.value.colors.map((stop) => '<stop offset="' + stop.pos + '" stop-color="' + stop.color + '"/>').join("");
  if (fill.value.path === "line") {
    const angle = (fill.value.rot * Math.PI) / 180;
    const x = Math.cos(angle) / 2, y = Math.sin(angle) / 2;
    return { defs: '<linearGradient id="' + id + '" x1="' + num(0.5 - x) + '" y1="' + num(0.5 - y) + '" x2="' + num(0.5 + x) + '" y2="' + num(0.5 + y) + '">' + stops + "</linearGradient>", paint: "url(#" + id + ")" };
  }
  return { defs: '<radialGradient id="' + id + '">' + stops + "</radialGradient>", paint: "url(#" + id + ")" };
}

const box = (element: { left: number; top: number; width: number; height: number }, extra = "") =>
  "position:absolute;left:" + num(element.left) + "pt;top:" + num(element.top) + "pt;width:" + num(element.width) + "pt;height:" + num(element.height) + "pt;" + extra;
const turn = (element: { rotate?: number; isFlipH?: boolean; isFlipV?: boolean }) => {
  const parts = [element.rotate ? "rotate(" + element.rotate + "deg)" : "", element.isFlipH ? "scaleX(-1)" : "", element.isFlipV ? "scaleY(-1)" : ""].filter(Boolean);
  return parts.length ? "transform:" + parts.join(" ") + ";" : "";
};
const align = (vAlign: string) => "justify-content:" + (vAlign === "mid" ? "center" : vAlign === "down" ? "flex-end" : "flex-start") + ";";

function textBlock(content: string, element: { vAlign: string; textInset?: { l: number; t: number; r: number; b: number }; autoFit?: { type: string; fontScale?: number }; wrap?: boolean }) {
  if (!content.trim()) return "";
  const inset = element.textInset ?? { l: 7.2, t: 3.6, r: 7.2, b: 3.6 };
  const scale = element.autoFit?.type === "text" && element.autoFit.fontScale && element.autoFit.fontScale !== 1 ? "zoom:" + element.autoFit.fontScale + ";" : "";
  return '<div class="text" style="position:absolute;inset:0;display:flex;flex-direction:column;' + align(element.vAlign) + "padding:" + inset.t + "pt " + inset.r + "pt " + inset.b + "pt " + inset.l + "pt;" + (element.wrap === false ? "white-space:nowrap;" : "") + '"><div style="' + scale + '">' + withFontFallbacks(content) + "</div></div>";
}

let counter = 0;
const markerFor = (end: { type: string } | undefined, color: string, id: string) =>
  end && end.type !== "none" ? '<marker id="' + id + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="' + (end.type === "oval" ? "M5 1 A4 4 0 1 1 4.99 1Z" : end.type === "diamond" ? "M5 0 L10 5 L5 10 L0 5Z" : "M0 0 L10 5 L0 10 Z") + '" fill="' + color + '"/></marker>' : "";

function renderChart(element: Extract<Element, { type: "chart" }>) {
  const width = element.width, height = element.height;
  if (element.chartType === "scatterChart" || element.chartType === "bubbleChart" || element.chartType === "comboChart") return '<div style="' + box(element, "display:grid;place-items:center;border:1px dashed #94a3b8;color:#64748b;font:10pt sans-serif;") + '">Chart</div>';
  const series = element.data;
  const colors = element.colors.length ? element.colors : ["#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47"];
  const labels = series[0]?.values.map((value) => value.x) ?? [];
  const pad = { l: 36, r: 10, t: 10, b: 26 }, w = width - pad.l - pad.r, h = height - pad.t - pad.b;
  let body = "";
  if (/pie|doughnut/.test(element.chartType)) {
    const values = series[0]?.values.map((value) => Math.max(0, value.y)) ?? [];
    const total = values.reduce((a, b) => a + b, 0) || 1, r = Math.min(width, height) / 2 - 8, cx = width / 2, cy = height / 2;
    const hole = element.chartType === "doughnutChart" ? r * (Number.parseFloat(element.holeSize ?? "50") / 100) : 0;
    let angle = -Math.PI / 2;
    body = values.map((value, index) => {
      const sweep = (value / total) * Math.PI * 2, end = angle + sweep, large = sweep > Math.PI ? 1 : 0;
      const p = (a: number, radius: number) => num(cx + radius * Math.cos(a)) + " " + num(cy + radius * Math.sin(a));
      const path = sweep >= Math.PI * 2 - 1e-6 ? "M" + p(0, r) + " A" + r + " " + r + " 0 1 1 " + p(Math.PI, r) + " A" + r + " " + r + " 0 1 1 " + p(0, r) + "Z"
        : "M" + p(angle, r) + " A" + r + " " + r + " 0 " + large + " 1 " + p(end, r) + (hole ? " L" + p(end, hole) + " A" + hole + " " + hole + " 0 " + large + " 0 " + p(angle, hole) : " L" + cx + " " + cy) + "Z";
      angle = end;
      return '<path d="' + path + '" fill="' + colors[index % colors.length] + '" stroke="#fff" stroke-width="1"/>';
    }).join("");
  } else {
    const all = series.flatMap((item) => item.values.map((value) => value.y));
    const max = Math.max(0, ...all), min = Math.min(0, ...all), range = max - min || 1;
    const y = (value: number) => num(pad.t + h - ((value - min) / range) * h);
    const axis = '<line x1="' + pad.l + '" y1="' + y(0) + '" x2="' + (pad.l + w) + '" y2="' + y(0) + '" stroke="#94a3b8"/>' +
      [max, min].filter((v, i, a) => a.indexOf(v) === i).map((value) => '<text x="' + (pad.l - 4) + '" y="' + y(value) + '" text-anchor="end" dominant-baseline="middle" font-size="8" fill="#64748b">' + num(value) + "</text>").join("") +
      labels.map((label, index) => '<text x="' + num(pad.l + (w / labels.length) * (index + 0.5)) + '" y="' + (height - 8) + '" text-anchor="middle" font-size="8" fill="#64748b">' + escape(String(label).slice(0, 14)) + "</text>").join("");
    if (/bar/.test(element.chartType) && element.barDir !== "bar") {
      const group = w / Math.max(1, labels.length), bar = (group * 0.7) / Math.max(1, series.length);
      body = axis + series.map((item, s) => item.values.map((value, index) => {
        const top = Math.min(Number(y(value.y)), Number(y(0))), size = Math.abs(Number(y(value.y)) - Number(y(0)));
        return '<rect x="' + num(pad.l + group * index + group * 0.15 + bar * s) + '" y="' + num(top) + '" width="' + num(bar) + '" height="' + num(size) + '" fill="' + colors[s % colors.length] + '"/>';
      }).join("")).join("");
    } else if (/bar/.test(element.chartType)) {
      const group = h / Math.max(1, labels.length), bar = (group * 0.7) / Math.max(1, series.length), x = (value: number) => pad.l + ((value - min) / range) * w;
      body = series.map((item, s) => item.values.map((value, index) => '<rect x="' + num(Math.min(x(value.y), x(0))) + '" y="' + num(pad.t + group * index + group * 0.15 + bar * s) + '" width="' + num(Math.abs(x(value.y) - x(0))) + '" height="' + num(bar) + '" fill="' + colors[s % colors.length] + '"/>').join("")).join("");
    } else {
      body = axis + series.map((item, s) => {
        const points = item.values.map((value, index) => num(pad.l + (w / Math.max(1, labels.length)) * (index + 0.5)) + "," + y(value.y)).join(" ");
        const color = colors[s % colors.length];
        return /area/.test(element.chartType)
          ? '<polygon points="' + num(pad.l + (w / Math.max(1, labels.length)) * 0.5) + "," + y(0) + " " + points + " " + num(pad.l + (w / Math.max(1, labels.length)) * (labels.length - 0.5)) + "," + y(0) + '" fill="' + color + '" fill-opacity="0.6"/>'
          : '<polyline points="' + points + '" fill="none" stroke="' + color + '" stroke-width="2"/>';
      }).join("");
    }
  }
  return '<svg style="' + box(element, "overflow:visible;") + '" viewBox="0 0 ' + num(width) + " " + num(height) + '">' + body + "</svg>";
}

export function renderElement(element: Element): string {
  switch (element.type) {
    case "text":
      return '<div style="' + box(element, turn(element) + fillCss(element.fill) + (element.borderWidth ? "border:" + element.borderWidth + "pt " + element.borderType + " " + element.borderColor + ";" : "")) + '">' + textBlock(element.content, element) + "</div>";
    case "shape": {
      const id = "s" + ++counter;
      const paint = svgFill(element.strokeOnly ? null : element.fill, id + "f");
      const stroke = element.borderWidth ? element.borderColor : "none";
      const markers = markerFor(element.headEnd, element.borderColor, id + "h") + markerFor(element.tailEnd, element.borderColor, id + "t");
      const view = element.pathViewBox ?? { x: 0, y: 0, width: element.width, height: element.height };
      const shape = element.path ? '<svg width="100%" height="100%" viewBox="' + [view.x, view.y, Math.max(view.width, 0.01), Math.max(view.height, 0.01)].map(num).join(" ") + '" preserveAspectRatio="none" style="position:absolute;inset:0;overflow:visible;' + turnSvg(element) + '"><defs>' + paint.defs + markers + '</defs><path d="' + element.path + '" fill="' + paint.paint + '" stroke="' + stroke + '" stroke-width="' + (element.borderWidth || 0) + '" vector-effect="non-scaling-stroke"' +
        (element.borderStrokeDasharray && element.borderStrokeDasharray !== "0" ? ' stroke-dasharray="' + element.borderStrokeDasharray + '"' : "") + (element.headEnd && element.headEnd.type !== "none" ? ' marker-start="url(#' + id + 'h)"' : "") + (element.tailEnd && element.tailEnd.type !== "none" ? ' marker-end="url(#' + id + 't)"' : "") + "/></svg>" : "";
      return '<div style="' + box(element, element.rotate ? "transform:rotate(" + element.rotate + "deg);" : "") + '">' + shape + textBlock(element.content, element) + "</div>";
    }
    case "image": {
      const crop = element.rect ?? {};
      const l = (crop.l ?? 0) / 100, r = (crop.r ?? 0) / 100, t = (crop.t ?? 0) / 100, b = (crop.b ?? 0) / 100;
      const visibleW = Math.max(0.01, 1 - l - r), visibleH = Math.max(0.01, 1 - t - b);
      const radius = element.geom === "ellipse" ? "border-radius:50%;" : element.geom === "roundRect" ? "border-radius:8%;" : "";
      const src = element.base64 || element.blob;
      if (!src) return "";
      return '<div style="' + box(element, "overflow:hidden;" + radius + turn(element) + (element.borderWidth ? "border:" + element.borderWidth + "pt " + element.borderType + " " + element.borderColor + ";" : "")) + '"><img alt="" src="' + src + '" style="position:absolute;left:' + num((-l / visibleW) * 100) + "%;top:" + num((-t / visibleH) * 100) + "%;width:" + num(100 / visibleW) + "%;height:" + num(100 / visibleH) + '%;max-width:none"/></div>';
    }
    case "table": {
      const cols = element.colWidths.map((width) => '<col style="width:' + num(width) + 'pt">').join("");
      const rows = element.data.map((row, index) => '<tr style="height:' + num(element.rowHeights[index] ?? 0) + 'pt">' + row.map((cell) => {
        if (cell.hMerge || cell.vMerge) return "";
        const border = (side: "top" | "bottom" | "left" | "right") => { const value = cell.borders[side] ?? element.borders[side]; return value ? "border-" + side + ":" + value.borderWidth + "pt " + value.borderType + " " + value.borderColor + ";" : ""; };
        return "<td" + (cell.colSpan ? ' colspan="' + cell.colSpan + '"' : "") + (cell.rowSpan ? ' rowspan="' + cell.rowSpan + '"' : "") + ' style="' + border("top") + border("bottom") + border("left") + border("right") +
          (cell.fillColor ? "background:" + cell.fillColor + ";" : "") + (cell.fontColor ? "color:" + cell.fontColor + ";" : "") + (cell.fontBold ? "font-weight:bold;" : "") + "vertical-align:" + (cell.vAlign === "mid" ? "middle" : cell.vAlign === "down" ? "bottom" : "top") + ';padding:3pt 5pt">' + withFontFallbacks(cell.text) + "</td>";
      }).join("") + "</tr>").join("");
      return '<table style="' + box(element, "border-collapse:collapse;table-layout:fixed;") + '"><colgroup>' + cols + "</colgroup>" + rows + "</table>";
    }
    case "chart": return renderChart(element);
    case "math": return element.picBase64 ? '<img alt="' + escape(element.text ?? "Equation") + '" src="' + element.picBase64 + '" style="' + box(element) + '"/>' : "";
    case "diagram": return '<div style="' + box(element) + '">' + element.elements.map(renderElement).join("") + "</div>";
    case "group": return '<div style="' + box(element, turn(element)) + '">' + element.elements.map(renderElement).join("") + "</div>";
    default: return "";
  }
}

function turnSvg(element: { isFlipH?: boolean; isFlipV?: boolean }) {
  const parts = [element.isFlipH ? "scaleX(-1)" : "", element.isFlipV ? "scaleY(-1)" : ""].filter(Boolean);
  return parts.length ? "transform:" + parts.join(" ") + ";" : "";
}

/** A printable HTML document with one slide per page, sized like the presentation. Optional speaker notes go on their own page after each slide. */
export function buildSlidesDocument(deck: ParsedDeck, options: { notes: boolean; title: string }) {
  const { width, height } = deck.size;
  const pages = deck.slides.map((slide, index) => {
    const elements = [...slide.layoutElements, ...slide.elements].map(renderElement).join("");
    const notes = options.notes && slide.note.trim() ? '<section class="notes"><h2>Slide ' + (index + 1) + " notes</h2><p>" + escape(slide.note).replace(/\n/g, "<br>") + "</p></section>" : "";
    return '<section class="slide" aria-label="Slide ' + (index + 1) + '" style="' + (fillCss(slide.fill) || "background:#fff;") + '">' + elements + "</section>" + notes;
  }).join("");
  return "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:\"><title>" + escape(options.title) + "</title><style>" +
    "@page{size:" + num(width) + "pt " + num(height) + "pt;margin:0}" +
    "html{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font-family:" + sans + "}" +
    ".slide,.notes{position:relative;width:" + num(width) + "pt;height:" + num(height) + "pt;overflow:hidden;break-after:page;box-sizing:border-box}" +
    ".notes{padding:36pt;font-size:14pt;background:#fff;color:#111}.notes h2{margin:0 0 12pt;font-size:16pt}" +
    ".text p{margin:0}.text ul,.text ol{margin:0;padding-left:1.4em}" +
    "@media screen{html{background:#e7e5e4}body{padding:16px 0}.slide,.notes{margin:0 auto 16px;box-shadow:0 1px 4px rgb(0 0 0/.2)}}" +
    "</style></head><body>" + pages + "</body></html>";
}
