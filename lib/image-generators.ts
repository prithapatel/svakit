export type Stop = { color: string; at: number }; // at: 0–100
export type Gradient = { type: "linear" | "radial" | "conic"; angle: number; stops: Stop[]; x?: number; y?: number };

const stopList = (stops: Stop[]) => [...stops].sort((a, b) => a.at - b.at).map((stop) => `${stop.color} ${round(stop.at)}%`).join(", ");
const round = (value: number) => Math.round(value * 100) / 100;

export function gradientCss(gradient: Gradient) {
  const x = gradient.x ?? 50, y = gradient.y ?? 50;
  if (gradient.type === "linear") return `linear-gradient(${round(gradient.angle)}deg, ${stopList(gradient.stops)})`;
  if (gradient.type === "radial") return `radial-gradient(circle at ${x}% ${y}%, ${stopList(gradient.stops)})`;
  return `conic-gradient(from ${round(gradient.angle)}deg at ${x}% ${y}%, ${stopList(gradient.stops)})`;
}

/** The start and end of a CSS linear-gradient line for a box, so a canvas gradient matches CSS exactly. */
export function linearLine(angle: number, width: number, height: number) {
  const radians = (angle * Math.PI) / 180, dx = Math.sin(radians), dy = -Math.cos(radians);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  return { x0: width / 2 - dx * half, y0: height / 2 - dy * half, x1: width / 2 + dx * half, y1: height / 2 + dy * half };
}

/** Radius of a CSS "circle farthest-corner" radial gradient. */
export const farthestCorner = (x: number, y: number, width: number, height: number) => Math.hypot(Math.max(x, width - x), Math.max(y, height - y));

// ---------- CSS patterns: each is a list of gradient layers over a background color ----------

export type CssPatternKind = "diagonal" | "horizontal" | "vertical" | "grid" | "dots" | "polka" | "checks" | "zigzag" | "cross";
export type CssLayer = { image: string; size: string; position: string };

export function cssPattern(kind: CssPatternKind, fg: string, size: number, line: number): CssLayer[] {
  const s = Math.max(2, Math.round(size)), l = Math.max(1, Math.round(line)), half = s / 2;
  const box = `${s}px ${s}px`;
  switch (kind) {
    case "diagonal": return [{ image: `repeating-linear-gradient(45deg, ${fg} 0 ${l}px, transparent ${l}px ${s}px)`, size: "auto", position: "0 0" }];
    case "horizontal": return [{ image: `linear-gradient(${fg} ${l}px, transparent ${l}px)`, size: box, position: "0 0" }];
    case "vertical": return [{ image: `linear-gradient(90deg, ${fg} ${l}px, transparent ${l}px)`, size: box, position: "0 0" }];
    case "grid": return [
      { image: `linear-gradient(${fg} ${l}px, transparent ${l}px)`, size: box, position: "0 0" },
      { image: `linear-gradient(90deg, ${fg} ${l}px, transparent ${l}px)`, size: box, position: "0 0" },
    ];
    case "dots": return [{ image: `radial-gradient(circle, ${fg} ${l}px, transparent ${l + 0.5}px)`, size: box, position: "0 0" }];
    case "polka": return [
      { image: `radial-gradient(circle, ${fg} ${l}px, transparent ${l + 0.5}px)`, size: box, position: "0 0" },
      { image: `radial-gradient(circle, ${fg} ${l}px, transparent ${l + 0.5}px)`, size: box, position: `${half}px ${half}px` },
    ];
    case "checks": return [{ image: `conic-gradient(${fg} 25%, transparent 0 50%, ${fg} 0 75%, transparent 0)`, size: box, position: "0 0" }];
    case "zigzag": return [
      { image: `linear-gradient(135deg, ${fg} 25%, transparent 25%)`, size: box, position: `-${half}px 0` },
      { image: `linear-gradient(225deg, ${fg} 25%, transparent 25%)`, size: box, position: `-${half}px 0` },
      { image: `linear-gradient(315deg, ${fg} 25%, transparent 25%)`, size: box, position: "0 0" },
      { image: `linear-gradient(45deg, ${fg} 25%, transparent 25%)`, size: box, position: "0 0" },
    ];
    case "cross": return [
      { image: `linear-gradient(${fg} ${l}px, transparent ${l}px)`, size: box, position: `0 ${half - l / 2}px` },
      { image: `linear-gradient(90deg, ${fg} ${l}px, transparent ${l}px)`, size: box, position: `${half - l / 2}px 0` },
    ];
  }
}

export function layersCss(layers: CssLayer[], background: string) {
  return [
    `background-color: ${background};`,
    `background-image: ${layers.map((layer) => layer.image).join(",\n    ")};`,
    `background-size: ${layers.map((layer) => layer.size).join(", ")};`,
    `background-position: ${layers.map((layer) => layer.position).join(", ")};`,
  ].join("\n");
}

// ---------- SVG patterns ----------

export type SvgPatternKind = "plus" | "triangles" | "hexagons" | "waves" | "diamonds" | "circles" | "crosshatch";

/** One seamless tile of an SVG pattern. */
export function svgTile(kind: SvgPatternKind, fg: string, bg: string, size: number, stroke: number) {
  const s = Math.max(4, Math.round(size)), w = Math.max(0.5, stroke), h = s / 2;
  let width = s, height = s, body = "";
  switch (kind) {
    case "plus": body = `<path d="M${h} ${h - s * 0.2}V${h + s * 0.2}M${h - s * 0.2} ${h}H${h + s * 0.2}" stroke="${fg}" stroke-width="${w}" stroke-linecap="round"/>`; break;
    case "triangles": body = `<path d="M0 ${s}L${h} 0L${s} ${s}Z" fill="${fg}"/>`; break;
    case "hexagons": {
      // A pointy-top hexagon grid tile: width √3·r, height 3·r.
      const r = s / 2; width = round(Math.sqrt(3) * r); height = 3 * r;
      const hex = (cx: number, cy: number) => "M" + [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 3) * k - Math.PI / 2; return `${round(cx + r * Math.cos(a))} ${round(cy + r * Math.sin(a))}`; }).join("L") + "Z";
      body = `<path d="${hex(width / 2, r)} ${hex(0, 2.5 * r)} ${hex(width, 2.5 * r)}" fill="none" stroke="${fg}" stroke-width="${w}"/>`;
      break;
    }
    case "waves": height = h; body = `<path d="M0 ${h / 2}Q${s / 4} 0 ${h} ${h / 2}T${s} ${h / 2}" fill="none" stroke="${fg}" stroke-width="${w}"/>`; break;
    case "diamonds": body = `<path d="M${h} 0L${s} ${h}L${h} ${s}L0 ${h}Z" fill="none" stroke="${fg}" stroke-width="${w}"/>`; break;
    case "circles": body = `<circle cx="${h}" cy="${h}" r="${round(s * 0.35)}" fill="none" stroke="${fg}" stroke-width="${w}"/>`; break;
    case "crosshatch": body = `<path d="M0 0L${s} ${s}M${s} 0L0 ${s}" stroke="${fg}" stroke-width="${w}"/>`; break;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`;
  return { svg, width, height };
}

/** A CSS-ready data URL for an SVG (URL-encoded, which is shorter than Base64 for SVG). */
// Double quotes become single quotes (shorter, and safe inside CSS url("…")), so single quotes already in
// the SVG become the XML entity &apos;. Percent-escaping would not help: the browser decodes it before parsing.
export const svgDataUrl = (svg: string) => "data:image/svg+xml," + encodeURIComponent(svg.replace(/'/g, "&apos;")).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/").replace(/%22/g, "'");

// ---------- Mesh gradients ----------

export type MeshPoint = { x: number; y: number; color: string; size: number }; // x, y, size: 0–100

export function meshCss(points: MeshPoint[], background: string) {
  const layers = points.map((point) => `radial-gradient(at ${round(point.x)}% ${round(point.y)}%, ${point.color} 0px, transparent ${round(point.size)}%)`);
  return `background-color: ${background};\nbackground-image: ${layers.join(",\n    ")};`;
}

/** Seeded pseudo-random numbers, so a design can be reproduced from its seed. */
export function seeded(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export function randomMesh(seed: number, colors: string[], count = colors.length): MeshPoint[] {
  const random = seeded(seed);
  return Array.from({ length: count }, (_, index) => ({ x: Math.round(random() * 100), y: Math.round(random() * 100), color: colors[index % colors.length], size: Math.round(40 + random() * 30) }));
}

// ---------- Noise ----------

/**
 * Noise values 0–1 for a width × height texture. "grain" is independent per pixel; "smooth" is fractal
 * value noise (soft clouds); "turbulence" folds it for marble-like veins. Tiles seamlessly because the
 * lattice wraps around the edges.
 */
export function noiseField(width: number, height: number, options: { type: "grain" | "smooth" | "turbulence"; scale: number; octaves: number; seed: number }) {
  const out = new Float32Array(width * height), random = seeded(options.seed);
  if (options.type === "grain") { for (let i = 0; i < out.length; i++) out[i] = random(); return out; }
  const octaves = Math.max(1, Math.min(8, Math.round(options.octaves)));
  const layers = Array.from({ length: octaves }, (_, octave) => {
    const cellsX = Math.max(1, Math.round((width / Math.max(2, options.scale)) * 2 ** octave)), cellsY = Math.max(1, Math.round((height / Math.max(2, options.scale)) * 2 ** octave));
    return { cellsX, cellsY, lattice: Float32Array.from({ length: cellsX * cellsY }, random), weight: 0.5 ** octave };
  });
  const total = layers.reduce((sum, layer) => sum + layer.weight, 0);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = 0;
    for (const { cellsX, cellsY, lattice, weight } of layers) {
      const fx = (x / width) * cellsX, fy = (y / height) * cellsY, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = smooth(fx - x0), ty = smooth(fy - y0);
      const at = (cx: number, cy: number) => lattice[(cy % cellsY) * cellsX + (cx % cellsX)];
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx, bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      const v = top + (bottom - top) * ty;
      value += (options.type === "turbulence" ? Math.abs(v * 2 - 1) : v) * weight;
    }
    out[y * width + x] = value / total;
  }
  return out;
}

// ---------- Placeholder images ----------

export function placeholderSvg(options: { width: number; height: number; background: string; color: string; text: string; fontSize: number }) {
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const size = round(options.fontSize);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width}" height="${options.height}" viewBox="0 0 ${options.width} ${options.height}">`
    + `<rect width="100%" height="100%" fill="${escape(options.background)}"/>`
    + `<text x="50%" y="50%" fill="${escape(options.color)}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" font-size="${size}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escape(options.text)}</text></svg>`;
}

/** A readable default font size: fits the label in about 70% of the width and 40% of the height. */
export const placeholderFont = (width: number, height: number, text: string) => Math.max(8, Math.min((width * 0.7) / Math.max(1, text.length * 0.6), height * 0.4));
