// Chart data from a table: group by an X column, aggregate Y columns, nice axis ticks.
import { columnType, isMissing, numeric, toNumber } from "./table.ts";
import type { Table } from "./table.ts";

export type ChartType = "bar" | "hbar" | "line" | "scatter";
export type Aggregate = "sum" | "mean" | "count" | "min" | "max" | "none";
/** Palette validated against this site's light and dark surfaces: 4 series adjacent (bars, lines), 3 all-pairs (scatter). */
export const seriesLimit: Record<ChartType, number> = { bar: 4, hbar: 4, line: 4, scatter: 3 };

export type Series = { name: string; values: (number | null)[] };
export type ChartData = { labels: string[]; xNumbers: number[] | null; series: Series[]; aggregated: boolean; dropped: number };

export function chartData(table: Table, options: { x: number; ys: number[]; type: ChartType; aggregate: Aggregate; sort: "none" | "asc" | "desc"; limit: number }): ChartData {
  const ys = options.ys.slice(0, seriesLimit[options.type]);
  const xType = columnType(table.rows.map((r) => r[options.x] ?? ""));
  let dropped = 0;
  if (options.type === "scatter") {
    // Scatter: every row is a point; X must be numeric.
    const rows = table.rows.filter((r) => { const ok = Number.isFinite(toNumber(r[options.x] ?? "")); if (!ok) dropped++; return ok; });
    return { labels: rows.map((r) => r[options.x]), xNumbers: rows.map((r) => toNumber(r[options.x])), series: ys.map((y) => ({ name: table.headers[y], values: rows.map((r) => { const v = toNumber(r[y] ?? ""); return Number.isFinite(v) ? v : null; }) })), aggregated: false, dropped };
  }
  const groups = new Map<string, string[][]>();
  for (const row of table.rows) {
    const key = isMissing(row[options.x] ?? "") ? "(blank)" : row[options.x].trim();
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const aggregated = [...groups.values()].some((g) => g.length > 1);
  const agg = options.aggregate === "none" ? "sum" : options.aggregate;
  let labels = [...groups.keys()];
  const reduce = (rows: string[][], y: number) => {
    if (agg === "count") return rows.filter((r) => !isMissing(r[y] ?? "")).length;
    const nums = rows.map((r) => toNumber(r[y] ?? "")).filter(Number.isFinite);
    if (!nums.length) return null;
    if (agg === "mean") return nums.reduce((a, b) => a + b, 0) / nums.length;
    if (agg === "min") return Math.min(...nums);
    if (agg === "max") return Math.max(...nums);
    return nums.reduce((a, b) => a + b, 0);
  };
  // Dates and numbers on X keep their natural order; categories can be ranked by the first series.
  if (xType === "date") labels.sort((a, b) => Date.parse(a) - Date.parse(b));
  else if (numeric(xType)) labels.sort((a, b) => toNumber(a) - toNumber(b));
  let series = ys.map((y) => ({ name: table.headers[y], values: labels.map((l) => reduce(groups.get(l)!, y)) }));
  if (options.sort !== "none" && series[0]) {
    const order = labels.map((_, i) => i).sort((a, b) => ((series[0].values[b] ?? -Infinity) - (series[0].values[a] ?? -Infinity)) * (options.sort === "desc" ? 1 : -1));
    labels = order.map((i) => labels[i]); series = series.map((s) => ({ ...s, values: order.map((i) => s.values[i]) }));
  }
  if (labels.length > options.limit) {
    dropped = labels.length - options.limit;
    labels = labels.slice(0, options.limit); series = series.map((s) => ({ ...s, values: s.values.slice(0, options.limit) }));
  }
  return { labels, xNumbers: null, series, aggregated, dropped };
}

/** 4–6 round tick values covering [min, max] (always including 0 for bars). */
export function niceTicks(min: number, max: number, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) { const pad = Math.abs(min) || 1; min -= pad; max += pad; }
  const raw = (max - min) / count, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => raw <= s)!;
  const start = Math.floor(min / step) * step, ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
  if (ticks.at(-1)! < max) ticks.push(Number((ticks.at(-1)! + step).toPrecision(12)));
  return ticks;
}

export function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: Math.abs(value) >= 10000 ? "compact" : "standard", maximumFractionDigits: Math.abs(value) < 10 ? 2 : 1 }).format(value);
}
