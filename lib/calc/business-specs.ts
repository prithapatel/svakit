import { CalcError, money, num, percent } from "./engine.ts";
import type { CalcField, CalcSpec } from "./engine.ts";

const n = (id: string, label: string, value: number | "", extra: Partial<Extract<CalcField, { type: "number" }>> = {}): CalcField => ({ id, label, type: "number", default: value, ...extra });
const cash = (id: string, label: string, value: number | "", extra: Partial<Extract<CalcField, { type: "money" }>> = {}): CalcField => ({ id, label, type: "money", default: value, min: 0, ...extra });
const seg = (id: string, label: string, options: [string, string][], value = options[0][0]): CalcField => ({ id, label, type: "segmented", options, default: value });
const currency = (value = "USD"): CalcField => ({ id: "currency", label: "Currency", type: "currency", default: value });
const pct = (id: string, label: string, value: number | "", extra: Partial<Extract<CalcField, { type: "number" }>> = {}) => n(id, label, value, { unit: "%", step: 0.1, ...extra });
const table = (caption: string, columns: string[], rows: string[][]) => ({ caption, columns, rows });
const positive = (value: number, what: string) => { if (!(value > 0)) throw new CalcError(`${what} must be more than zero.`); return value; };

/** Commission tiers written as "0-10000: 5, 10000-50000: 7.5, 50000+: 10" (rates in %). */
export function parseTiers(text: string) {
  // Commas inside numbers (10,000) aren't separators; a comma followed by a space is.
  const tiers = text.split(/[;\n]+|,\s+/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const m = /^([\d.,]+)\s*(?:[-–]\s*([\d.,]+)|\+)?\s*[:=]\s*([\d.]+)\s*%?$/.exec(part);
    if (!m) throw new CalcError(`Write each tier like “10000-50000: 7.5”. This one isn’t clear: “${part}”.`);
    const from = Number(m[1].replace(/,/g, "")), to = m[2] ? Number(m[2].replace(/,/g, "")) : Infinity;
    if (!(to > from)) throw new CalcError(`In “${part}”, the end must be above the start.`);
    return { from, to, rate: Number(m[3]) };
  }).sort((a, b) => a.from - b.from);
  if (!tiers.length) throw new CalcError("Add at least one tier.");
  return tiers;
}
/** Graduated commission: each tier's rate applies only to the part of the sale inside that tier. */
export function tieredCommission(sales: number, tiers: { from: number; to: number; rate: number }[]) {
  const rows = tiers.map((t) => { const portion = Math.max(0, Math.min(sales, t.to) - t.from); return { ...t, portion, earned: portion * t.rate / 100 }; });
  return { total: rows.reduce((sum, r) => sum + r.earned, 0), rows };
}

export const businessSpecs: Record<string, CalcSpec> = {
  "break-even-calculator": {
    fields: [currency(), cash("fixed", "Fixed costs (per period)", 12000), cash("price", "Price per unit", 50), cash("variable", "Variable cost per unit", 20), cash("target", "Target profit (optional)", "", { optional: true })],
    compute: (v) => {
      const fixed = v.n("fixed"), price = positive(v.n("price"), "The price"), variable = v.n("variable"), cm = price - variable;
      if (cm <= 0) throw new CalcError("Each sale loses money: the price must be higher than the variable cost per unit.");
      const units = fixed / cm, ratio = cm / price, target = v.n("target");
      const rows = [0.5, 0.75, 1, 1.25, 1.5, 2].map((f) => { const q = Math.ceil(units * f); const profit = q * cm - fixed; return [num(q, 0), money(q * price, v.currency, 0), (profit < 0 ? "−" : "") + money(Math.abs(profit), v.currency, 0)]; });
      return {
        results: [
          { label: "Break-even point", value: `${num(Math.ceil(units), 0)} units`, primary: true, hint: `${num(units, 2)} exactly` },
          { label: "Break-even revenue", value: money(fixed / ratio, v.currency) },
          { label: "Contribution margin", value: `${money(cm, v.currency)} per unit` },
          { label: "Contribution margin ratio", value: percent(ratio * 100, 1) },
          ...(Number.isFinite(target) && target > 0 ? [{ label: `Units for ${money(target, v.currency, 0)} profit`, value: num(Math.ceil((fixed + target) / cm), 0) }] : []),
        ],
        table: table("Profit at different sales volumes", ["Units sold", "Revenue", "Profit"], rows),
      };
    },
  },
  "commission-calculator": {
    fields: [currency(), seg("mode", "Commission", [["flat", "Flat rate"], ["tiered", "Tiered"]]), cash("sales", "Sales amount", 85000),
      pct("rate", "Commission rate", 6, { min: 0, max: 100, showIf: (v) => v.s("mode") === "flat" }),
      { id: "tiers", label: "Tiers (amount range: rate %)", type: "text", default: "0-10000: 5, 10000-50000: 7.5, 50000+: 10", rows: 3, hint: "Each rate applies only to the sales inside its range.", showIf: (v) => v.s("mode") === "tiered" },
      cash("base", "Base pay (optional)", "", { optional: true })],
    compute: (v) => {
      const sales = v.n("sales"), base = Number.isFinite(v.n("base")) ? v.n("base") : 0;
      let commission: number, breakdown: string[][] | undefined;
      if (v.s("mode") === "flat") commission = sales * v.n("rate") / 100;
      else {
        const result = tieredCommission(sales, parseTiers(v.s("tiers")));
        commission = result.total;
        breakdown = result.rows.map((r) => [`${money(r.from, v.currency, 0)} – ${Number.isFinite(r.to) ? money(r.to, v.currency, 0) : "and up"}`, percent(r.rate, 2), money(r.portion, v.currency), money(r.earned, v.currency)]);
      }
      return {
        results: [
          { label: "Commission", value: money(commission, v.currency), primary: true },
          ...(base ? [{ label: "Total pay", value: money(base + commission, v.currency) }] : []),
          { label: "Effective rate", value: sales > 0 ? percent(commission / sales * 100, 2) : "—" },
        ],
        table: breakdown && table("By tier", ["Range", "Rate", "Sales in tier", "Earned"], breakdown),
      };
    },
  },
  "conversion-rate": {
    fields: [currency(), n("visitors", "Visitors (or sessions)", 12500, { min: 0, integer: true }), n("conversions", "Conversions", 340, { min: 0, integer: true }), cash("revenue", "Revenue from them (optional)", "", { optional: true }), pct("goal", "Target conversion rate (optional)", "", { min: 0, max: 100, optional: true })],
    compute: (v) => {
      const visitors = positive(v.n("visitors"), "Visitors"), conversions = v.n("conversions"), rate = conversions / visitors * 100, revenue = v.n("revenue"), goal = v.n("goal");
      if (conversions > visitors) throw new CalcError("Conversions can’t be more than visitors.");
      return { results: [
        { label: "Conversion rate", value: percent(rate, 2), primary: true, hint: `1 in ${num(visitors / Math.max(conversions, 1), 1)} visitors` },
        ...(Number.isFinite(revenue) && revenue > 0 ? [{ label: "Revenue per visitor", value: money(revenue / visitors, v.currency) }, { label: "Average order value", value: conversions ? money(revenue / conversions, v.currency) : "—" }] : []),
        ...(Number.isFinite(goal) && goal > 0 ? [{ label: `Conversions at ${percent(goal, 2)}`, value: num(Math.ceil(visitors * goal / 100), 0), hint: `${num(Math.max(0, Math.ceil(visitors * goal / 100) - conversions), 0)} more than now` }] : []),
      ] };
    },
  },
  "cpc-calculator": {
    fields: [currency(), seg("mode", "Find", [["cpc", "Cost per click"], ["clicks", "Clicks for a budget"]]), cash("cost", "Ad spend", 1500), n("clicks", "Clicks", 2400, { min: 0, integer: true, showIf: (v) => v.s("mode") === "cpc" }), cash("cpc", "Cost per click", 0.75, { showIf: (v) => v.s("mode") === "clicks" }), n("impressions", "Impressions (optional)", "", { min: 0, integer: true, optional: true })],
    compute: (v) => {
      const cost = v.n("cost"), impressions = v.n("impressions");
      const clicks = v.s("mode") === "cpc" ? positive(v.n("clicks"), "Clicks") : Math.floor(cost / positive(v.n("cpc"), "The cost per click"));
      const extra = Number.isFinite(impressions) && impressions > 0 ? [{ label: "Click-through rate", value: percent(clicks / impressions * 100, 2) }, { label: "Cost per 1,000 impressions", value: money(cost / impressions * 1000, v.currency) }] : [];
      return { results: v.s("mode") === "cpc"
        ? [{ label: "Cost per click", value: money(cost / clicks, v.currency), primary: true }, ...extra]
        : [{ label: "Clicks", value: num(clicks, 0), primary: true }, ...extra] };
    },
  },
  "cpm-calculator": {
    fields: [currency(), seg("mode", "Find", [["cpm", "CPM"], ["cost", "Cost"], ["impressions", "Impressions"]]), cash("cost", "Campaign cost", 2500, { showIf: (v) => v.s("mode") !== "cost" }), n("impressions", "Impressions", 400000, { min: 0, integer: true, showIf: (v) => v.s("mode") !== "impressions" }), cash("cpm", "CPM (cost per 1,000 impressions)", 6.25, { showIf: (v) => v.s("mode") !== "cpm" })],
    compute: (v) => {
      const mode = v.s("mode");
      if (mode === "cpm") { const imp = positive(v.n("impressions"), "Impressions"); return { results: [{ label: "CPM", value: money(v.n("cost") / imp * 1000, v.currency), primary: true }, { label: "Cost per impression", value: money(v.n("cost") / imp, v.currency, 4) }] }; }
      if (mode === "cost") return { results: [{ label: "Campaign cost", value: money(v.n("impressions") / 1000 * v.n("cpm"), v.currency), primary: true }] };
      return { results: [{ label: "Impressions", value: num(Math.floor(v.n("cost") / positive(v.n("cpm"), "The CPM") * 1000), 0), primary: true }] };
    },
  },
  "ctr-calculator": {
    fields: [n("clicks", "Clicks", 380, { min: 0, integer: true }), n("impressions", "Impressions", 25000, { min: 0, integer: true }), pct("goal", "Target CTR (optional)", "", { min: 0, max: 100, optional: true })],
    compute: (v) => {
      const impressions = positive(v.n("impressions"), "Impressions"), clicks = v.n("clicks"), goal = v.n("goal");
      if (clicks > impressions) throw new CalcError("Clicks can’t be more than impressions.");
      return { results: [
        { label: "Click-through rate", value: percent(clicks / impressions * 100, 2), primary: true, hint: `1 click per ${num(impressions / Math.max(clicks, 1), 1)} impressions` },
        ...(Number.isFinite(goal) && goal > 0 ? [{ label: `Clicks at ${percent(goal, 2)}`, value: num(Math.ceil(impressions * goal / 100), 0) }] : []),
      ], note: "Typical CTRs vary widely: search ads often 3–6%, display ads under 1%, email 2–5%." };
    },
  },
  "markup-calculator": {
    fields: [currency(), seg("mode", "I know", [["markup", "Cost and markup"], ["price", "Cost and price"], ["margin", "Cost and margin"]]), cash("cost", "Cost", 40),
      pct("markup", "Markup", 50, { min: 0, showIf: (v) => v.s("mode") === "markup" }), cash("price", "Selling price", 60, { showIf: (v) => v.s("mode") === "price" }), pct("margin", "Target margin", 33.3, { min: 0, max: 99.9, showIf: (v) => v.s("mode") === "margin" })],
    compute: (v) => {
      const cost = positive(v.n("cost"), "The cost"), mode = v.s("mode");
      if (mode === "margin" && v.n("margin") >= 100) throw new CalcError("A margin must be below 100%.");
      const price = mode === "markup" ? cost * (1 + v.n("markup") / 100) : mode === "price" ? v.n("price") : cost / (1 - v.n("margin") / 100);
      const profit = price - cost;
      return {
        results: [
          mode === "price" ? { label: "Markup", value: percent(profit / cost * 100, 2), primary: true } : { label: "Selling price", value: money(price, v.currency), primary: true },
          ...(mode !== "price" ? [{ label: "Markup", value: percent(profit / cost * 100, 2) }] : []),
          { label: "Gross margin", value: price > 0 ? percent(profit / price * 100, 2) : "—" },
          { label: profit >= 0 ? "Profit per unit" : "Loss per unit", value: money(Math.abs(profit), v.currency) },
        ],
        note: "Markup is profit as a share of cost; margin is profit as a share of the price. A 50% markup is a 33.3% margin.",
        table: table("Markup and margin", ["Markup", "Margin", "Price for this cost"], [10, 20, 25, 33.33, 50, 75, 100, 150, 200].map((m) => [percent(m, 2), percent(m / (100 + m) * 100, 2), money(cost * (1 + m / 100), v.currency)])),
      };
    },
  },
  "profit-margin": {
    fields: [currency(), seg("mode", "Find", [["margin", "Margin"], ["price", "Price for a margin"]]), cash("revenue", "Revenue (selling price)", 120, { showIf: (v) => v.s("mode") === "margin" }), cash("cost", "Cost", 75), pct("target", "Target margin", 40, { min: 0, max: 99.9, showIf: (v) => v.s("mode") === "price" }),
      cash("expenses", "Operating expenses (optional)", "", { optional: true, showIf: (v) => v.s("mode") === "margin" })],
    compute: (v) => {
      const cost = v.n("cost");
      if (v.s("mode") === "price") {
        const target = v.n("target");
        if (target >= 100) throw new CalcError("A margin must be below 100%.");
        const price = cost / (1 - target / 100);
        return { results: [{ label: "Selling price", value: money(price, v.currency), primary: true }, { label: "Profit", value: money(price - cost, v.currency) }, { label: "Markup", value: cost > 0 ? percent((price - cost) / cost * 100, 2) : "—" }] };
      }
      const revenue = positive(v.n("revenue"), "Revenue"), gross = revenue - cost, expenses = v.n("expenses");
      return { results: [
        { label: "Gross margin", value: percent(gross / revenue * 100, 2), primary: true },
        { label: gross >= 0 ? "Gross profit" : "Gross loss", value: money(Math.abs(gross), v.currency) },
        { label: "Markup", value: cost > 0 ? percent(gross / cost * 100, 2) : "—" },
        ...(Number.isFinite(expenses) && expenses > 0 ? [{ label: "Net margin", value: percent((gross - expenses) / revenue * 100, 2) }, { label: "Net profit", value: money(gross - expenses, v.currency) }] : []),
      ] };
    },
  },
  "revenue-calculator": {
    fields: [currency(), cash("price", "Price per unit", 29), n("units", "Units sold", 450, { min: 0 }), seg("per", "Per", [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"]], "month"),
      pct("discounts", "Discounts and refunds (optional)", "", { min: 0, max: 100, optional: true }), pct("growth", "Monthly growth (optional)", "", { min: -100, max: 1000, optional: true })],
    compute: (v) => {
      const factor: Record<string, number> = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 };
      const lost = Number.isFinite(v.n("discounts")) ? v.n("discounts") : 0;
      const gross = v.n("price") * v.n("units"), monthly = gross * factor[v.s("per")] * (1 - lost / 100), g = v.n("growth");
      const growing = Number.isFinite(g) && g !== 0;
      const months = Array.from({ length: 12 }, (_, i) => monthly * (growing ? (1 + g / 100) ** i : 1));
      const year = months.reduce((a, b) => a + b, 0);
      return {
        results: [
          { label: `Revenue per ${v.s("per")}`, value: money(gross * (1 - lost / 100), v.currency), primary: true },
          { label: "Per month", value: money(monthly, v.currency) },
          { label: growing ? "Next 12 months" : "Per year", value: money(year, v.currency) },
          ...(lost ? [{ label: "Lost to discounts and refunds", value: money(gross * lost / 100, v.currency) + ` per ${v.s("per")}` }] : []),
        ],
        table: growing ? table("Monthly revenue", ["Month", "Revenue"], months.map((m, i) => [`Month ${i + 1}`, money(m, v.currency, 0)])) : undefined,
        bars: growing ? months.map((m, i) => ({ label: `M${i + 1}`, value: m, display: money(m, v.currency, 0) })) : undefined,
      };
    },
  },
  "roas-calculator": {
    fields: [currency(), cash("spend", "Ad spend", 2000), cash("revenue", "Revenue from the ads", 7800), pct("margin", "Gross margin on sales (optional)", "", { min: 0, max: 100, optional: true, hint: "Used to tell whether the ads actually make a profit." })],
    compute: (v) => {
      const spend = positive(v.n("spend"), "Ad spend"), revenue = v.n("revenue"), roas = revenue / spend, margin = v.n("margin");
      const known = Number.isFinite(margin) && margin > 0;
      const profit = known ? revenue * margin / 100 - spend : NaN;
      return { results: [
        { label: "ROAS", value: `${num(roas, 2)}×`, primary: true, hint: `${money(roas, v.currency)} back for every ${money(1, v.currency)} spent` },
        { label: "ROAS as a percentage", value: percent(roas * 100, 0) },
        ...(known ? [
          { label: "Break-even ROAS", value: `${num(100 / margin, 2)}×`, hint: "Below this, the ads lose money" },
          { label: profit >= 0 ? "Profit after ad spend" : "Loss after ad spend", value: money(Math.abs(profit), v.currency) },
          { label: "Return on ad spend after costs", value: percent(profit / spend * 100, 1) },
        ] : []),
      ] };
    },
  },
};
