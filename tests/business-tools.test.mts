import assert from "node:assert/strict";
import test from "node:test";
import * as D from "../lib/business/documents.ts";
import { businessSpecs, parseTiers, tieredCommission } from "../lib/calc/business-specs.ts";
import type { Inputs } from "../lib/calc/engine.ts";

const today = new Date(Date.UTC(2026, 11, 5));
const doc = (kind: D.DocKind, change: Partial<D.Doc> = {}): D.Doc => ({ ...D.sampleDoc(kind, today), ...change });
const it = (qty: number, price: number, tax = 0): D.Item => ({ ...D.emptyItem(), description: "x", qty, price, tax });

test("sample documents add up to hand-checked totals", () => {
  const t = D.computeTotals(doc("invoice"));
  assert.deepEqual([t.subtotal, t.tax, t.total], [3480, 295.8, 3775.8]);
  assert.equal(D.computeTotals(doc("timesheet")).total, 4665.5);
  const receipt = doc("receipt");
  assert.equal(receipt.paid, D.computeTotals(receipt).total, "receipts start paid in full");
  assert.equal(D.computeTotals(receipt).balance, 0);
  for (const kind of Object.keys(D.presets) as D.DocKind[]) assert.ok(D.renderDocument(doc(kind)).includes(`<h1>${D.presets[kind].title}</h1>`), kind);
});

test("discounts, taxes, shipping, and payments", () => {
  const base = doc("invoice", { items: [it(2, 50), it(1, 100)], taxMode: "total", taxRate: 10 });
  assert.equal(D.computeTotals({ ...base, discountType: "percent", discount: 10 }).total, 198); // 200 − 20 = 180, +18 tax
  assert.equal(D.computeTotals({ ...base, discountType: "amount", discount: 500 }).discount, 200, "a discount can't exceed the subtotal");
  assert.equal(D.computeTotals({ ...base, shipping: 12.5, paid: 50 }).balance, 182.5);
  // Tax-inclusive prices: the tax is the part of the price that was tax.
  const inclusive = D.computeTotals({ ...base, taxInclusive: true, taxRate: 20, items: [it(1, 120)] });
  assert.deepEqual([inclusive.tax, inclusive.total], [20, 120]);
  // Per-item rates share the document discount in proportion, and are summarized by rate.
  const lines = D.computeTotals({ ...base, taxMode: "line", items: [it(1, 100, 20), it(1, 100, 5), it(1, 100, 0)], discountType: "percent", discount: 10 });
  assert.deepEqual(lines.taxes, [{ rate: 5, amount: 4.5 }, { rate: 20, amount: 18 }]);
  assert.equal(lines.total, 292.5);
  // Rounding is per line at the currency's precision; yen has none.
  assert.equal(D.computeTotals({ ...base, taxMode: "none", items: [it(3, 0.335)] }).total, 1.01);
  assert.equal(D.computeTotals({ ...base, currency: "JPY", taxMode: "total", taxRate: 10, items: [it(1, 1234)] }).tax, 123);
  assert.equal(D.roundMoney(1.005, 2), 1.01); assert.equal(D.roundMoney(-2.675, 2), -2.68);
});

test("timesheets: flexible hour entry and billing increments", () => {
  assert.equal(D.parseHours("1.5"), 1.5); assert.equal(D.parseHours("1:30"), 1.5); assert.equal(D.parseHours("90m"), 1.5);
  assert.equal(D.parseHours("1h 15m"), 1.25); assert.equal(D.parseHours("2,5"), 2.5);
  assert.equal(D.parseHours("09:00-11:45"), 2.75); assert.equal(D.parseHours("10pm-2am"), 4); assert.equal(D.parseHours("9am to 5:30pm"), 8.5);
  assert.equal(D.parseHours("soon"), null);
  assert.equal(D.roundHours(1.01, 15), 1.25); assert.equal(D.roundHours(1.25, 15), 1.25); assert.equal(D.roundHours(0.1, 6), 0.1); assert.equal(D.roundHours(1.01, 0), 1.01);
  const t = D.computeTotals(doc("timesheet", { rounding: 15, items: [{ ...it(1.01, 100), date: "2026-12-01" }] }));
  assert.deepEqual([t.hours, t.total], [1.25, 135.63]); // 125 + 8.5% tax
  assert.equal(D.formatHours(12.5), "12:30");
});

test("packing slips, expense reports, and numbering", () => {
  const slip = D.computeTotals(doc("packing-slip"));
  assert.deepEqual([slip.quantity, slip.shipped], [14, 13]);
  const html = D.renderDocument(doc("packing-slip"));
  assert.ok(!html.includes("$"), "packing slips show no prices");
  assert.ok(html.includes("13 of 14"));
  const exp = doc("expense-report", { paid: 200 });
  const t = D.computeTotals(exp);
  assert.deepEqual([t.total, t.balance], [874.9, 674.9]);
  assert.deepEqual(D.byCategory(exp).map((c) => c.category), ["Travel", "Lodging", "Meals"]);
  assert.ok(D.renderDocument(exp).includes("Reimbursement due"));
  assert.ok(D.renderDocument(doc("credit-note")).includes("−$45.00"), "credit notes show amounts as credits");
  assert.equal(D.nextNumber("INV-2026-009"), "INV-2026-010"); assert.equal(D.nextNumber("PO-99"), "PO-100"); assert.equal(D.nextNumber("7A"), "8A"); assert.equal(D.nextNumber("draft"), "draft-2");
});

test("rendered documents escape user text and accept only safe images and colors", () => {
  const evil = doc("invoice", {
    from: { ...D.emptyParty(), name: `<script>alert(1)</script>`, address: `"><img src=x onerror=alert(1)>` },
    items: [{ ...it(1, 10), description: "<b>bold</b>\nsecond line" }],
    logo: "javascript:alert(1)", accent: "red;}</style><script>x</script>", notes: "</div><iframe>",
  });
  const html = D.renderDocument(evil);
  assert.ok(!/<script|<img src=x|<iframe|javascript:/i.test(html));
  assert.ok(html.includes("&lt;b&gt;bold&lt;/b&gt;<br>second line"));
  assert.ok(html.includes("--accent: #1f4ed8"));
  assert.ok(html.includes("default-src 'none'"), "a CSP blocks anything active");
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.ok(D.renderDocument({ ...evil, logo: png }).includes(`src="${png}"`));
  assert.ok(D.renderDocument(doc("invoice", { paper: "Letter" })).includes("size: letter"));
});

test("item CSV quotes fields and defuses spreadsheet formulas", () => {
  const csv = D.itemsCsv(doc("invoice", { items: [{ ...it(2, 5), description: "=HYPERLINK(\"x\")" }, { ...it(1, 3), description: "a, b" }] }));
  assert.equal(csv, `Description,Qty,Unit price,Amount\r\n"'=HYPERLINK(""x"")",2,5,10\r\n"a, b",1,3,3`);
});

const inputs = (values: Record<string, number | string>): Inputs => ({ n: (id) => values[id] === undefined || values[id] === "" ? NaN : Number(values[id]), s: (id) => String(values[id] ?? ""), b: () => false, currency: "USD", today });
const results = (slug: string, values: Record<string, number | string>) => Object.fromEntries(businessSpecs[slug].compute(inputs(values)).results.map((r) => [r.label, r.value]));

test("business calculators", () => {
  assert.equal(results("break-even-calculator", { fixed: 12000, price: 50, variable: 20 })["Break-even point"], "400 units");
  assert.equal(results("break-even-calculator", { fixed: 12000, price: 50, variable: 20, target: 3000 })["Units for $3,000 profit"], "500");
  assert.throws(() => results("break-even-calculator", { fixed: 100, price: 10, variable: 12 }), /loses money/);
  assert.deepEqual(parseTiers("0-10,000: 5, 10000-50000: 7.5, 50000+: 10").map((t) => t.rate), [5, 7.5, 10]);
  assert.equal(tieredCommission(85000, parseTiers("0-10000: 5, 10000-50000: 7.5, 50000+: 10")).total, 500 + 3000 + 3500);
  assert.equal(results("commission-calculator", { mode: "flat", sales: 18000, rate: 5 }).Commission, "$900.00");
  assert.equal(results("commission-calculator", { mode: "tiered", sales: 85000, tiers: "0-10000: 5, 10000-50000: 7.5, 50000+: 10", base: 2000 })["Total pay"], "$9,000.00");
  assert.equal(results("conversion-rate", { visitors: 12500, conversions: 310 })["Conversion rate"], "2.48%");
  assert.equal(results("cpc-calculator", { mode: "cpc", cost: 750, clicks: 1200 })["Cost per click"], "$0.63");
  assert.equal(results("cpm-calculator", { mode: "cpm", cost: 750, impressions: 150000 }).CPM, "$5.00");
  assert.equal(results("cpm-calculator", { mode: "impressions", cost: 750, cpm: 5 }).Impressions, "150,000");
  assert.equal(results("ctr-calculator", { clicks: 960, impressions: 48000 })["Click-through rate"], "2%");
  const markup = results("markup-calculator", { mode: "markup", cost: 40, markup: 50 });
  assert.deepEqual([markup["Selling price"], markup["Gross margin"]], ["$60.00", "33.33%"]);
  assert.equal(results("markup-calculator", { mode: "margin", cost: 40, margin: 50 })["Selling price"], "$80.00");
  const margin = results("profit-margin", { mode: "margin", revenue: 65, cost: 40 });
  assert.deepEqual([margin["Gross margin"], margin.Markup], ["38.46%", "62.5%"]);
  assert.equal(results("revenue-calculator", { price: 29, units: 1200, per: "month", growth: 5 })["Next 12 months"], "$553,916.00");
  const roas = results("roas-calculator", { spend: 2000, revenue: 7400, margin: 40 });
  assert.deepEqual([roas.ROAS, roas["Break-even ROAS"], roas["Profit after ad spend"]], ["3.7×", "2.5×", "$960.00"]);
});
