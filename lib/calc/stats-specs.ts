import { CalcError, clean, num, numberList } from "./engine.ts";
import type { CalcSpec } from "./engine.ts";

const sample = "12, 15, 15, 18, 21, 24, 30, 31, 35, 42, 47, 95";
const listField = { id: "list", label: "Numbers", type: "text" as const, default: sample, rows: 4, hint: "Separate with commas, spaces, or new lines. Paste a column from a spreadsheet." };

/** Percentile with the common definitions: inclusive (Excel PERCENTILE.INC, R-7), exclusive (PERCENTILE.EXC, R-6), nearest rank. */
export function percentile(sorted: number[], p: number, method: "inclusive" | "exclusive" | "nearest") {
  const n = sorted.length;
  if (!n) return NaN;
  if (method === "nearest") return sorted[Math.max(0, Math.ceil(p * n) - 1)];
  const h = method === "inclusive" ? (n - 1) * p : (n + 1) * p - 1;
  if (h < 0 || h > n - 1) return NaN;
  const lo = Math.floor(h), hi = Math.ceil(h);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo);
}
/** Share of values below x, counting ties as half (the usual percentile rank). */
export const percentileRank = (sorted: number[], x: number) => (sorted.filter((v) => v < x).length + 0.5 * sorted.filter((v) => v === x).length) / sorted.length * 100;

/** Two-sided 95% t critical values for small samples; 1.96 beyond 30 degrees of freedom. */
const t95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
const tCritical95 = (df: number) => df < 1 ? NaN : df <= 30 ? t95[df - 1] : 1.96;

export function describe(values: number[]) {
  const n = values.length;
  if (!n) throw new CalcError("Enter at least one number.");
  const sorted = [...values].sort((a, b) => a - b), sum = values.reduce((a, b) => a + b, 0), mean = sum / n;
  const ss = values.reduce((a, v) => a + (v - mean) ** 2, 0);
  const popVar = ss / n, sampleVar = n > 1 ? ss / (n - 1) : NaN;
  const popSd = Math.sqrt(popVar), sampleSd = Math.sqrt(sampleVar);
  const m3 = values.reduce((a, v) => a + (v - mean) ** 3, 0) / n, m4 = values.reduce((a, v) => a + (v - mean) ** 4, 0) / n;
  // Adjusted Fisher–Pearson skewness and excess kurtosis, as spreadsheets report them.
  const skew = n > 2 && popSd > 0 ? Math.sqrt(n * (n - 1)) / (n - 2) * (m3 / popSd ** 3) : NaN;
  const kurt = n > 3 && popVar > 0 ? ((n + 1) * (m4 / popVar ** 2) - 3 * (n - 1)) * (n - 1) / ((n - 2) * (n - 3)) : NaN;
  const counts = new Map<number, number>(); for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const top = Math.max(...counts.values());
  const q1 = percentile(sorted, 0.25, "inclusive"), q3 = percentile(sorted, 0.75, "inclusive"), iqr = q3 - q1;
  const se = sampleSd / Math.sqrt(n), margin = tCritical95(n - 1) * se;
  return { n, sorted, sum, mean, median: percentile(sorted, 0.5, "inclusive"), mode: top > 1 ? [...counts].filter(([, c]) => c === top).map(([v]) => v) : [], min: sorted[0], max: sorted[n - 1],
    q1, q3, iqr, popVar, sampleVar, popSd, sampleSd, skew, kurt, se, ci: [mean - margin, mean + margin] as const,
    outliers: sorted.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr) };
}
const f = (v: number, d = 6) => Number.isFinite(v) ? num(clean(v), d) : "—";

export const statsSpecs: Record<string, CalcSpec> = {
  "statistics-calculator": {
    fields: [listField],
    compute: (v) => {
      const s = describe(numberList(v.s("list")));
      return {
        results: [
          { label: "Mean", value: f(s.mean), primary: true, hint: `${s.n} values · sum ${f(s.sum)}` },
          { label: "Median", value: f(s.median) }, { label: "Mode", value: s.mode.length ? s.mode.map((x) => f(x)).join(", ") : "None (no repeats)" },
          { label: "Range", value: `${f(s.min)} to ${f(s.max)} (${f(s.max - s.min)})` },
          { label: "Quartiles (Q1, Q3)", value: `${f(s.q1)}, ${f(s.q3)}`, hint: `Interquartile range ${f(s.iqr)}` },
          { label: "Standard deviation", value: `${f(s.sampleSd)} sample · ${f(s.popSd)} population` },
          { label: "Variance", value: `${f(s.sampleVar)} sample · ${f(s.popVar)} population` },
          { label: "Standard error of the mean", value: f(s.se) },
          { label: "95% confidence interval for the mean", value: Number.isFinite(s.ci[0]) ? `${f(s.ci[0], 4)} to ${f(s.ci[1], 4)}` : "Needs 2+ values" },
          { label: "Skewness", value: f(s.skew, 4), hint: Number.isFinite(s.skew) ? (Math.abs(s.skew) < 0.5 ? "Roughly symmetric" : s.skew > 0 ? "Long tail to the right" : "Long tail to the left") : "Needs 3+ values" },
          { label: "Excess kurtosis", value: f(s.kurt, 4), hint: Number.isFinite(s.kurt) ? (s.kurt > 1 ? "Heavier tails than normal" : s.kurt < -1 ? "Lighter tails than normal" : "Close to normal") : "Needs 4+ values" },
          { label: "Outliers (1.5 × IQR rule)", value: s.outliers.length ? s.outliers.map((x) => f(x)).join(", ") : "None" },
        ],
        table: { caption: "Sorted values", columns: ["#", "Value"], rows: s.sorted.slice(0, 1000).map((x, i) => [String(i + 1), f(x)]) },
        note: "Sample statistics treat your numbers as a sample of a bigger group; population statistics treat them as the whole group.",
      };
    },
  },
  "standard-deviation": {
    fields: [listField, { id: "kind", label: "Your numbers are", type: "segmented", options: [["sample", "A sample (n − 1)"], ["population", "The whole population (n)"]], default: "sample" }],
    compute: (v) => {
      const s = describe(numberList(v.s("list"))), sample = v.s("kind") === "sample";
      if (sample && s.n < 2) throw new CalcError("A sample standard deviation needs at least two numbers.");
      const sd = sample ? s.sampleSd : s.popSd, variance = sample ? s.sampleVar : s.popVar;
      const values = numberList(v.s("list"));
      return {
        results: [
          { label: sample ? "Sample standard deviation (s)" : "Population standard deviation (σ)", value: f(sd), primary: true },
          { label: "Variance", value: f(variance) }, { label: "Mean", value: f(s.mean) }, { label: "Count", value: String(s.n) },
          { label: "Sum of squared differences", value: f(s.popVar * s.n) },
          { label: "Coefficient of variation", value: s.mean ? f(sd / Math.abs(s.mean) * 100, 2) + "%" : "—" },
          { label: "Standard error of the mean", value: f(s.se) },
          { label: "Within 1 standard deviation", value: `${f(s.mean - sd, 4)} to ${f(s.mean + sd, 4)} (${values.filter((x) => Math.abs(x - s.mean) <= sd).length} of ${s.n} values)` },
        ],
        table: { caption: "Step by step", columns: ["Value (x)", "x − mean", "(x − mean)²"], rows: values.slice(0, 500).map((x) => [f(x), f(x - s.mean, 4), f((x - s.mean) ** 2, 4)]) },
        note: `${sample ? "s" : "σ"} = √(Σ(x − mean)² ÷ ${sample ? "(n − 1)" : "n"}) = √(${f(s.popVar * s.n, 4)} ÷ ${sample ? s.n - 1 : s.n}) = ${f(sd, 6)}`,
      };
    },
  },
  "percentile-calculator": {
    fields: [listField, { id: "p", label: "Percentile", type: "number", default: 90, min: 0, max: 100, step: 1, unit: "th" },
      { id: "method", label: "Method", type: "select", options: [["inclusive", "Inclusive (Excel PERCENTILE.INC, most tools)"], ["exclusive", "Exclusive (Excel PERCENTILE.EXC)"], ["nearest", "Nearest rank"]], default: "inclusive" },
      { id: "x", label: "Percentile rank of a value (optional)", type: "number", default: "", optional: true }],
    compute: (v) => {
      const values = numberList(v.s("list")).sort((a, b) => a - b);
      if (!values.length) throw new CalcError("Enter at least one number.");
      const method = v.s("method") as "inclusive", p = v.n("p") / 100, result = percentile(values, p, method), x = v.n("x");
      if (Number.isNaN(result)) throw new CalcError(`With ${values.length} values, the exclusive method only covers the ${f(100 / (values.length + 1), 1)}th to ${f(100 * values.length / (values.length + 1), 1)}th percentiles.`);
      const marks = [10, 25, 50, 75, 90, 95, 99];
      return {
        results: [
          { label: `${f(v.n("p"), 2)}th percentile`, value: f(result), primary: true, hint: `${f(p * 100, 2)}% of values are at or below this` },
          ...(Number.isFinite(x) ? [{ label: `Percentile rank of ${f(x)}`, value: f(percentileRank(values, x), 2) + "%", hint: "Share of values below it (ties count half)" }] : []),
          { label: "Median (50th)", value: f(percentile(values, 0.5, method)) }, { label: "Count", value: String(values.length) },
        ],
        table: { caption: "Common percentiles", columns: ["Percentile", "Value"], rows: marks.map((m) => { const r = percentile(values, m / 100, method); return [`${m}th`, Number.isNaN(r) ? "Out of range" : f(r)]; }) },
        note: "Different tools define percentiles slightly differently. Inclusive matches Excel’s PERCENTILE and PERCENTILE.INC, NumPy’s default, and R’s type 7.",
      };
    },
  },
};
