"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, ChartLine, ChartScatter, Download, Rows3, Table2 } from "lucide-react";
import { chartData, compactNumber, niceTicks, seriesLimit } from "@/lib/data/chart";
import type { Aggregate, ChartType } from "@/lib/data/chart";
import * as T from "@/lib/data/table";
import type { Table } from "@/lib/data/table";
import { Alert, Field, Panel, PanelHeader, Segmented, button, cx, scrollRegion, subtle } from "../ui";
import { downloadBlob, downloadText } from "./workspace-panels";

const color = (i: number) => `var(--viz-${i + 1})`;

/** Bar with a 4px rounded data end and a square baseline end. */
function barPath(x: number, y: number, w: number, h: number, horizontal: boolean, negative: boolean) {
  const r = Math.min(4, w / 2, Math.abs(h));
  if (horizontal) {
    // Grows right from the baseline at x (or left if negative): round the far end.
    const x0 = negative ? x - h : x, x1 = negative ? x : x + h;
    return negative ? `M${x1} ${y}H${x0 + r}a${r} ${r} 0 0 0 -${r} ${r}V${y + w - r}a${r} ${r} 0 0 0 ${r} ${r}H${x1}Z`
      : `M${x0} ${y}H${x1 - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + w - r}a${r} ${r} 0 0 1 -${r} ${r}H${x0}Z`;
  }
  const top = negative ? y : y - h, bottom = negative ? y + h : y;
  return negative ? `M${x} ${top}H${x + w}V${bottom - r}a${r} ${r} 0 0 1 -${r} ${r}H${x + r}a${r} ${r} 0 0 1 -${r} -${r}Z`
    : `M${x} ${bottom}V${top + r}a${r} ${r} 0 0 1 ${r} -${r}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${bottom}Z`;
}

/** Copies computed colors into the SVG so the exported file looks the same outside this page. */
function standaloneSvg(svg: SVGSVGElement) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const source = svg.querySelectorAll("*"), target = clone.querySelectorAll("*");
  source.forEach((el, i) => {
    const style = getComputedStyle(el), t = target[i] as SVGElement;
    for (const prop of ["fill", "stroke", "color", "font-family", "font-size", "font-weight"]) { const v = style.getPropertyValue(prop); if (v && v !== "none" || prop === "fill" || prop === "stroke") t.style.setProperty(prop, v); }
    t.removeAttribute("class");
  });
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const bg = getComputedStyle(svg.closest(".chart-surface")!).backgroundColor;
  clone.insertAdjacentHTML("afterbegin", `<rect width="100%" height="100%" fill="${bg}"/>`);
  return new XMLSerializer().serializeToString(clone);
}

export function ChartView({ table, name }: { table: Table; name: string }) {
  const types = useMemo(() => table.headers.map((_, i) => T.columnType(table.rows.map((r) => r[i] ?? ""))), [table]);
  const numericCols = table.headers.map((_, i) => i).filter((i) => T.numeric(types[i]));
  // IDs, codes, and years are numbers but not values to add up: don't pick them by default.
  const idLike = (i: number) => /(^|[_\s-])(id|code|zip|year|no|number)$|^id/i.test(table.headers[i].trim()) || (types[i] === "integer" && new Set(table.rows.map((r) => r[i])).size === table.rows.length && table.rows.length > 5);
  const valueCols = numericCols.filter((i) => !idLike(i));
  const firstText = Math.max(0, types.findIndex((t) => t === "text" || t === "date"));
  const [type, setType] = useState<ChartType>("bar");
  const [x, setX] = useState(types.some((t) => t === "date") ? types.indexOf("date") : firstText);
  const [ys, setYs] = useState<number[]>((valueCols.length ? valueCols : numericCols).filter((c) => c !== x).slice(0, 1));
  const [aggregate, setAggregate] = useState<Aggregate>("sum");
  const [sort, setSort] = useState<"none" | "asc" | "desc">("none");
  const [showTable, setShowTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // The chart is laid out at its real width so text stays at 11px on phones instead of shrinking.
  const surface = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, [showTable]);
  const limit = seriesLimit[type];
  const data = useMemo(() => chartData(table, { x, ys, type, aggregate: type === "scatter" ? "none" : aggregate, sort: type === "line" ? "none" : sort, limit: 60 }), [table, x, ys, type, aggregate, sort]);

  const values = data.series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  const ticks = niceTicks(type === "scatter" || type === "line" ? Math.min(...values) : min, type === "scatter" || type === "line" ? Math.max(...values) : max);
  const lo = ticks[0], hi = ticks.at(-1)!;
  const horizontal = type === "hbar";
  const longest = Math.min(14, Math.max(3, ...data.labels.map((l) => l.length)));
  const M = { top: 16, right: 16, bottom: horizontal ? 32 : data.labels.length > 8 || width < 480 ? 64 : 40, left: horizontal ? Math.min(width * 0.35, 12 + longest * 6.2) : 52 };
  const W = width;
  // Horizontal bars get a row per category; other charts keep a comfortable aspect ratio.
  const H = horizontal ? M.top + M.bottom + Math.max(3, data.labels.length) * 34 : Math.round(Math.min(400, Math.max(260, width * 0.5)));
  const plotW = W - M.left - M.right, plotH = H - M.top - M.bottom;
  const scaleV = (v: number) => horizontal ? M.left + (v - lo) / (hi - lo) * plotW : M.top + plotH - (v - lo) / (hi - lo) * plotH;
  const n = data.labels.length;
  const band = (horizontal ? plotH : plotW) / Math.max(1, n);
  const xNums = data.xNumbers ?? [];
  const xTicks = type === "scatter" && xNums.length ? niceTicks(Math.min(...xNums), Math.max(...xNums)) : [];
  const scaleX = (v: number) => M.left + (v - xTicks[0]) / (xTicks.at(-1)! - xTicks[0]) * plotW;
  const pos = (i: number) => (horizontal ? M.top : M.left) + band * i + band / 2;
  const labelEvery = horizontal ? 1 : Math.ceil(n / Math.max(3, Math.floor(plotW / 56)));
  const yName = data.series.map((s) => s.name).join(", ");
  const title = data.series.length ? `${data.series.length === 1 ? data.series[0].name : yName}${type === "scatter" ? " vs " : " by "}${table.headers[x]}` : "";
  const fmtV = (v: number | null) => v === null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: 2 });

  const pick = (col: number) => setYs((current) => current.includes(col) ? current.filter((c) => c !== col) : current.length >= limit ? [...current.slice(1), col] : [...current, col]);
  const exportSvg = () => svgRef.current && downloadText(standaloneSvg(svgRef.current), "image/svg+xml", `${name}-chart.svg`);
  const exportPng = async () => {
    if (!svgRef.current) return;
    const image = new Image(); image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(standaloneSvg(svgRef.current)); await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = W * 2; canvas.height = H * 2;
    canvas.getContext("2d")!.drawImage(image, 0, 0, W * 2, H * 2);
    canvas.toBlob((blob) => blob && downloadBlob(blob, `${name}-chart.png`), "image/png");
  };

  const tooltip = hover !== null && data.series.length ? <div role="status" className="pointer-events-none absolute top-2 right-2 z-10 max-w-64 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
    <p className="font-semibold [overflow-wrap:anywhere]">{type === "scatter" ? `${table.headers[x]}: ${fmtV(xNums[hover])}` : data.labels[hover]}</p>
    {data.series.map((s, i) => <p key={s.name} className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ background: color(i) }} /><span className="text-muted">{s.name}</span><strong className="ml-auto tabular-nums">{fmtV(s.values[hover])}</strong></p>)}
  </div> : null;

  // "viz" carries the series colors for the controls, legend, and chart alike.
  return <div className="viz grid grid-cols-[minmax(0,1fr)] gap-3">
    <Panel><div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
      <Segmented label="Chart" value={type} options={[["bar", <><BarChart3 key="i" aria-hidden="true" className="max-sm:hidden" />Columns</>], ["hbar", <><Rows3 key="i" aria-hidden="true" className="max-sm:hidden" />Bars</>], ["line", <><ChartLine key="i" aria-hidden="true" className="max-sm:hidden" />Line</>], ["scatter", <><ChartScatter key="i" aria-hidden="true" className="max-sm:hidden" />Scatter</>]]} onChange={(v) => { setType(v); setYs((c) => c.slice(0, seriesLimit[v])); }} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        <Field label={type === "scatter" ? "X axis (numbers)" : horizontal ? "Categories (rows)" : "X axis (categories or dates)"}><select value={x} onChange={(event) => setX(Number(event.target.value))}>{table.headers.map((h, i) => <option key={i} value={i} disabled={type === "scatter" && !T.numeric(types[i])}>{h}</option>)}</select></Field>
        {type !== "scatter" && <Field label="Combine rows with the same label" hint={data.aggregated ? "Some labels repeat, so their values are combined." : undefined}><select value={aggregate} onChange={(event) => setAggregate(event.target.value as Aggregate)}><option value="sum">Sum</option><option value="mean">Average</option><option value="count">Count</option><option value="min">Minimum</option><option value="max">Maximum</option></select></Field>}
        {type !== "scatter" && type !== "line" && <Field label="Order"><select value={sort} onChange={(event) => setSort(event.target.value as "none")}><option value="none">As in the data</option><option value="desc">Largest first</option><option value="asc">Smallest first</option></select></Field>}
      </div>
      <fieldset className="grid gap-1.5"><legend className="text-sm font-semibold">Values to plot (up to {limit})</legend>
        {numericCols.length ? <div className="flex flex-wrap gap-1.5">{numericCols.filter((c) => c !== x || type === "scatter").map((c) => { const at = ys.indexOf(c); return <button key={c} type="button" aria-pressed={at >= 0} onClick={() => pick(c)}
          className={cx("inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm", at >= 0 ? "border-line-strong bg-surface-2 font-semibold" : "border-line hover:bg-surface-2")}>{at >= 0 && <span className="size-2.5 rounded-full" style={{ background: color(at) }} />}{table.headers[c]}</button>; })}</div>
          : <p className={subtle}>No number columns found. Charts need at least one column of numbers.</p>}
      </fieldset>
    </div></Panel>
    <Panel>
      <PanelHeader title={title || "Chart"}>
        <button type="button" className={button("ghost")} aria-pressed={showTable} onClick={() => setShowTable(!showTable)}><Table2 aria-hidden="true" />{showTable ? "Show chart" : "Show table"}</button>
        <button type="button" className={button("secondary")} disabled={!data.series.length || showTable} onClick={exportSvg}><Download aria-hidden="true" />SVG</button>
        <button type="button" className={button("primary")} disabled={!data.series.length || showTable} onClick={() => { void exportPng(); }}><Download aria-hidden="true" />PNG</button>
      </PanelHeader>
      {!data.series.length ? <p className={subtle + " p-6 text-center"}>Pick at least one column of numbers to plot.</p>
        : showTable ? <div {...scrollRegion("Chart data table")} className="relative max-h-[60svh] overflow-auto"><table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface"><tr><th className="px-3 py-2 text-left">{table.headers[x]}</th>{data.series.map((s) => <th key={s.name} className="px-3 py-2 text-right">{s.name}</th>)}</tr></thead>
          <tbody>{data.labels.map((label, i) => <tr key={i} className="border-t border-line"><td className="px-3 py-1.5">{type === "scatter" ? fmtV(xNums[i]) : label}</td>{data.series.map((s) => <td key={s.name} className="px-3 py-1.5 text-right tabular-nums">{fmtV(s.values[i])}</td>)}</tr>)}</tbody>
        </table></div>
        : <div ref={surface} className="chart-surface relative bg-surface p-3">
          {data.series.length > 1 && <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1 px-2 text-sm" aria-label="Legend">{data.series.map((s, i) => <li key={s.name} className="inline-flex items-center gap-1.5"><span className={cx("inline-block", type === "line" ? "h-0.5 w-4" : "size-2.5 rounded-sm")} style={{ background: color(i) }} />{s.name}</li>)}</ul>}
          {tooltip}
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full font-sans text-[11px]" role="img" aria-label={`${title}. ${data.labels.length} points. Use “Show table” to read every value.`} onMouseLeave={() => setHover(null)}>
            {/* Grid and value axis: solid hairlines, recessive. */}
            {ticks.map((t) => { const p = scaleV(t); return <g key={t}>
              {horizontal ? <line x1={p} x2={p} y1={M.top} y2={M.top + plotH} className="stroke-line" /> : <line x1={M.left} x2={M.left + plotW} y1={p} y2={p} className="stroke-line" />}
              <text x={horizontal ? p : M.left - 8} y={horizontal ? M.top + plotH + 16 : p + 4} textAnchor={horizontal ? "middle" : "end"} className="fill-muted tabular-nums">{compactNumber(t)}</text>
            </g>; })}
            {type === "scatter" ? xTicks.map((t) => <g key={"x" + t}><line x1={scaleX(t)} x2={scaleX(t)} y1={M.top} y2={M.top + plotH} className="stroke-line" /><text x={scaleX(t)} y={M.top + plotH + 16} textAnchor="middle" className="fill-muted tabular-nums">{compactNumber(t)}</text></g>)
              : data.labels.map((label, i) => i % labelEvery === 0 && <text key={i} x={horizontal ? M.left - 8 : pos(i)} y={horizontal ? pos(i) + 4 : M.top + plotH + 16} textAnchor={horizontal ? "end" : n > 8 || width < 480 ? "end" : "middle"} transform={!horizontal && (n > 8 || width < 480) ? `rotate(-35 ${pos(i)} ${M.top + plotH + 16})` : undefined} className="fill-muted">{label.length > 14 ? label.slice(0, 13) + "…" : label}</text>)}
            {/* Baseline at zero */}
            {(type === "bar" || type === "hbar") && (horizontal ? <line x1={scaleV(0)} x2={scaleV(0)} y1={M.top} y2={M.top + plotH} className="stroke-muted" /> : <line x1={M.left} x2={M.left + plotW} y1={scaleV(0)} y2={scaleV(0)} className="stroke-muted" />)}

            {(type === "bar" || type === "hbar") && data.labels.map((_, i) => {
              const k = data.series.length, gap = 2, thick = Math.min(24, (band * 0.7 - gap * (k - 1)) / k), start = pos(i) - (thick * k + gap * (k - 1)) / 2;
              return <g key={i}>{data.series.map((s, j) => { const v = s.values[i]; if (v === null) return null; const zero = scaleV(0), len = Math.abs(scaleV(v) - zero);
                return <path key={j} d={barPath(horizontal ? zero : start + j * (thick + gap), horizontal ? start + j * (thick + gap) : zero, thick, len, horizontal, v < 0)} fill={color(j)} opacity={hover === null || hover === i ? 1 : 0.45} />; })}</g>;
            })}
            {type === "line" && data.series.map((s, j) => <g key={j}>
              <path d={s.values.map((v, i) => v === null ? "" : `${i === 0 || s.values[i - 1] === null ? "M" : "L"}${pos(i)} ${scaleV(v)}`).join("")} fill="none" stroke={color(j)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {s.values.map((v, i) => v !== null && (n <= 40 || hover === i) && <circle key={i} cx={pos(i)} cy={scaleV(v)} r={4} fill={color(j)} className="stroke-surface" strokeWidth={2} />)}
            </g>)}
            {type === "line" && hover !== null && <line x1={pos(hover)} x2={pos(hover)} y1={M.top} y2={M.top + plotH} className="stroke-muted" strokeWidth={1} />}
            {type === "scatter" && xTicks.length > 1 && data.series.map((s, j) => <g key={j}>{s.values.map((v, i) => v !== null && <circle key={i} cx={scaleX(xNums[i])} cy={scaleV(v)} r={4} fill={color(j)} className="stroke-surface" strokeWidth={2} opacity={hover === null || hover === i ? 0.9 : 0.35} />)}</g>)}

            {/* Hit areas larger than the marks: a full band per category, a 12px circle per scatter point. Focusable for keyboard users. */}
            {type !== "scatter" ? data.labels.map((label, i) => <rect key={i} x={horizontal ? M.left : M.left + band * i} y={horizontal ? M.top + band * i : M.top} width={horizontal ? plotW : band} height={horizontal ? band : plotH} fill="transparent" tabIndex={0} role="img" aria-label={`${label}: ${data.series.map((s) => `${s.name} ${fmtV(s.values[i])}`).join(", ")}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} className="outline-none focus-visible:stroke-focus focus-visible:stroke-2" />)
              : xNums.map((xv, i) => data.series.map((s, j) => s.values[i] !== null && xTicks.length > 1 && <circle key={`${i}-${j}`} cx={scaleX(xv)} cy={scaleV(s.values[i]!)} r={12} fill="transparent" onMouseEnter={() => setHover(i)} />))}
          </svg>
          {data.dropped > 0 && <p className={subtle + " px-2"}>{type === "scatter" ? `${data.dropped} rows without a number on the X axis are left out.` : `Showing the first 60 of ${n + data.dropped} labels. Filter or sort the data first to chart others.`}</p>}
        </div>}
    </Panel>
    {type === "scatter" && !T.numeric(types[x]) && <Alert>Scatter charts need numbers on the X axis. Pick a number column.</Alert>}
  </div>;
}
