import assert from "node:assert/strict";
import test from "node:test";
import * as t from "../lib/data/table.ts";
import { chartData, niceTicks } from "../lib/data/chart.ts";
import { describe, percentile, percentileRank } from "../lib/calc/stats-specs.ts";
import { calcSpecs } from "../lib/calc/specs.ts";

const csv = `name,city,sales,joined
Ana,Lisbon,"1,200",2024-01-05
Ben,Porto,800,2024-02-11
Chloé, Lisbon ,N/A,2023-12-30
Ana,Lisbon,"1,200",2024-01-05
Diego,,450,2024-03-02`;
const table = () => t.parseTable(csv, { delimiter: "auto", header: true });

test("parsing and writing round-trips, quoting only what needs it", () => {
  const parsed = table();
  assert.deepEqual(parsed.headers, ["name", "city", "sales", "joined"]);
  assert.equal(parsed.rows.length, 5);
  assert.equal(parsed.rows[0][2], "1,200");
  const out = t.writeTable(parsed);
  assert.equal(out.split("\n")[1], 'Ana,Lisbon,"1,200",2024-01-05');
  assert.equal(out.split("\n")[3], 'Chloé," Lisbon ",N/A,2023-12-30', "leading/trailing spaces are quoted so they survive");
  assert.deepEqual(t.parseTable(out, { delimiter: "auto", header: true }).rows, parsed.rows);
  const tsv = t.writeTable(parsed, { ...t.defaultWrite, delimiter: "\t" });
  assert.equal(tsv.split("\n")[1], "Ana\tLisbon\t1,200\t2024-01-05");
  assert.equal(t.writeTable({ headers: ["f"], rows: [["=SUM(A1)"], ["-5"], ["@cmd"]] }, { ...t.defaultWrite, protectFormulas: true }), "f\n'=SUM(A1)\n-5\n'@cmd\n");
  assert.equal(t.writeTable({ headers: ["a"], rows: [["x"]] }, { ...t.defaultWrite, quote: "all", lineEnding: "\r\n", bom: true }), '﻿"a"\r\n"x"\r\n');
});

test("numbers, types, and profiles", () => {
  assert.equal(t.toNumber("$1,234.50"), 1234.5);
  assert.equal(t.toNumber("(42)"), -42);
  assert.equal(t.toNumber("15%"), 15);
  assert.ok(Number.isNaN(t.toNumber("12 apples")));
  assert.equal(t.columnType(["1", "2", ""]), "integer");
  assert.equal(t.columnType(["1.5", "2"]), "number");
  assert.equal(t.columnType(["yes", "no"]), "boolean");
  assert.equal(t.columnType(["2024-01-01", "2024-02-30x"]), "text");
  assert.equal(t.columnType(["2024-01-01", "2024-02-03"]), "date");
  const [, city, sales] = t.profileColumns(table());
  assert.equal(city.missing, 1);
  assert.equal(sales.type, "integer");
  assert.equal(sales.missing, 1, "N/A counts as missing");
  assert.equal(sales.sum, 3650);
  assert.equal(sales.median, 1000);
});

test("cleaning, duplicates, sorting, filtering", () => {
  const { table: cleaned, changes } = t.cleanTable(table(), { trim: true, collapseSpaces: true, emptyRows: true, emptyColumns: true, invisible: true, headers: "title", numbers: true, missingAs: "" });
  assert.deepEqual(cleaned.headers, ["Name", "City", "Sales", "Joined"]);
  assert.equal(cleaned.rows[0][2], "1200");
  assert.equal(cleaned.rows[2][1], "Lisbon");
  assert.equal(cleaned.rows[2][2], "", "N/A becomes empty");
  assert.ok(changes.cells >= 4);
  const dupes = t.findDuplicates(table(), { columns: [], ignoreCase: false, trim: true });
  assert.equal(dupes.duplicateRows, 1);
  assert.equal(dupes.unique.rows.length, 4);
  assert.equal(t.findDuplicates(table(), { columns: [0], ignoreCase: true, trim: true }).groups[0].length, 2);
  const sorted = t.sortTable(table(), [{ column: 2, direction: "desc" }]);
  assert.deepEqual(sorted.rows.map((r) => r[0]), ["Ana", "Ana", "Ben", "Diego", "Chloé"], "numbers sort numerically; missing values last");
  assert.deepEqual(t.sortTable({ headers: ["f"], rows: [["file10"], ["file2"], ["File1"]] }, [{ column: 0, direction: "asc" }]).rows.flat(), ["File1", "file2", "file10"]);
  assert.equal(t.filterTable(table(), [{ column: 2, op: "gt", value: "500" }]).rows.length, 3);
  assert.equal(t.filterTable(table(), [{ column: 1, op: "empty", value: "" }]).rows[0][0], "Diego");
  assert.equal(t.filterTable(table(), [{ column: 0, op: "equals", value: "ben" }, { column: 0, op: "equals", value: "diego" }], "any").rows.length, 2);
  assert.throws(() => t.filterTable(table(), [{ column: 0, op: "regex", value: "(" }]), /valid regular/);
});

test("splitting, merging, and filling", () => {
  const people: t.Table = { headers: ["full", "age"], rows: [["Ana Silva", "31"], ["Ben", "28"], ["Chloé de la Cruz", ""]] };
  const split = t.splitColumn(people, 0, { separator: " ", limit: 2, names: ["first", "last"], keepOriginal: false, trim: true });
  assert.deepEqual(split.table.headers, ["first", "last", "age"]);
  assert.deepEqual(split.table.rows[2], ["Chloé", "de la Cruz", ""]);
  const merged = t.mergeColumns(split.table, [0, 1], { separator: " ", template: "", name: "name", removeOriginal: true, skipEmpty: true });
  assert.deepEqual(merged.headers, ["name", "age"]);
  assert.equal(merged.rows[1][0], "Ben", "an empty part doesn't leave a trailing space");
  assert.equal(t.mergeColumns(split.table, [], { separator: "", template: "{last}, {first}", name: "sort", removeOriginal: false, skipEmpty: true }).rows[0].at(-1), "Silva, Ana");
  assert.deepEqual(t.fillMissing(people, [1], "mean").rows.map((r) => r[1]), ["31", "28", "29.5"]);
  assert.deepEqual(t.fillMissing({ headers: ["v"], rows: [["1"], [""], [""], ["4"]] }, [0], "previous").rows.flat(), ["1", "1", "1", "4"]);
  assert.equal(t.fillMissing(people, [1], "drop-rows").rows.length, 2);
  assert.deepEqual(t.dedupeHeaders(["a", "a", "b", "a"]), ["a", "a_2", "b", "a_3"]);
  assert.equal(t.prettyTable({ headers: ["a", "bb"], rows: [["1|2", "x"]] }, "markdown"), "| a    | bb  |\n| ---- | --- |\n| 1\\|2 | x   |\n");
  // A backslash before | must not swallow the escape and split the cell.
  assert.equal(t.prettyTable({ headers: ["p"], rows: [["a\\|b"]] }, "markdown").split("\n")[2], "| a\\\\\\|b |");
});

test("chart data groups, aggregates, and orders", () => {
  const data = chartData(table(), { x: 1, ys: [2], type: "bar", aggregate: "sum", sort: "desc", limit: 50 });
  assert.deepEqual(data.labels, ["Lisbon", "Porto", "(blank)"]);
  assert.deepEqual(data.series[0].values, [2400, 800, 450]);
  assert.ok(data.aggregated);
  // Lisbon has 3 rows but Chloé's sales are N/A, so the count is 2.
  assert.deepEqual(chartData(table(), { x: 1, ys: [2], type: "bar", aggregate: "count", sort: "none", limit: 50 }).series[0].values, [2, 1, 1], "count skips missing values");
  const dated = chartData(table(), { x: 3, ys: [2], type: "line", aggregate: "sum", sort: "none", limit: 50 });
  assert.equal(dated.labels[0], "2023-12-30", "dates keep time order");
  assert.equal(chartData(table(), { x: 2, ys: [0, 1, 2, 3, 0], type: "scatter", aggregate: "none", sort: "none", limit: 50 }).series.length, 3, "scatter is capped at 3 series");
  assert.deepEqual(niceTicks(0, 2400), [0, 500, 1000, 1500, 2000, 2500]);
  assert.deepEqual(niceTicks(0, 1), [0, 0.2, 0.4, 0.6, 0.8, 1]);
});

test("statistics match spreadsheet functions", () => {
  const values = [12, 15, 15, 18, 21, 24, 30, 31, 35, 42, 47, 95];
  const sorted = [...values].sort((a, b) => a - b);
  // Excel: PERCENTILE.INC(…,0.9) = 46.5, PERCENTILE.EXC(…,0.9) = 80.6, QUARTILE.INC Q1 = 17.25.
  assert.equal(percentile(sorted, 0.9, "inclusive"), 46.5);
  assert.equal(Number(percentile(sorted, 0.9, "exclusive").toFixed(6)), 80.6);
  assert.equal(percentile(sorted, 0.9, "nearest"), 47);
  assert.ok(Number.isNaN(percentile(sorted, 0.99, "exclusive")));
  assert.equal(percentileRank(sorted, 15), (1 + 1) / 12 * 100);
  const s = describe(values);
  assert.equal(s.q1, 17.25);
  // Checked against Python statistics and Excel’s STDEV.S / STDEV.P / SKEW / KURT formulas.
  assert.equal(s.sampleSd.toFixed(4), "22.6975");
  assert.equal(s.popSd.toFixed(4), "21.7312");
  assert.equal(s.skew.toFixed(4), "2.1515");
  assert.equal(s.kurt.toFixed(4), "5.5379");
  assert.deepEqual(s.outliers, [95]);
  for (const slug of ["statistics-calculator", "standard-deviation", "percentile-calculator"]) {
    const spec = calcSpecs[slug];
    const values: Record<string, string> = Object.fromEntries(spec.fields.map((f) => [f.id, String(f.default)]));
    const out = spec.compute({ n: (id) => values[id] === "" ? NaN : Number(values[id]), s: (id) => values[id], b: () => false, currency: "USD", today: new Date() });
    assert.ok(out.results.length && !out.results.some((r) => /NaN|undefined/.test(r.value)), slug);
  }
});
