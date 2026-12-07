// Business documents (invoices, quotes, receipts, purchase orders, packing slips, expense reports,
// timesheets): one data model, exact totals in minor currency units, and printable HTML.

export type Party = { name: string; address: string; email: string; phone: string; taxId: string };
export type Item = { date: string; sku: string; description: string; category: string; qty: number; unit: string; price: number; tax: number; shipped: number };
export type DocKind = "invoice" | "proforma" | "quote" | "receipt" | "bill" | "credit-note" | "purchase-order" | "packing-slip" | "expense-report" | "timesheet";
export type Template = "classic" | "modern" | "minimal";
export type Doc = {
  kind: DocKind; number: string; date: string; due: string; currency: string;
  from: Party; to: Party; shipTo: Party; items: Item[];
  discountType: "percent" | "amount"; discount: number;
  taxMode: "none" | "total" | "line"; taxRate: number; taxLabel: string; taxInclusive: boolean;
  shipping: number; paid: number; meta: Record<string, string>;
  notes: string; terms: string; payment: string; logo: string; signature: string;
  accent: string; template: Template; rounding: number; paper: "A4" | "Letter";
};

export type MetaField = { id: string; label: string; type: "text" | "date" };
export type Preset = {
  kind: DocKind; title: string; numberLabel: string; prefix: string; fromLabel: string; toLabel: string;
  dateLabel: string; dueLabel: string | null; shipTo: boolean; prices: boolean; meta: MetaField[];
  columns: ("date" | "sku" | "description" | "category" | "qty" | "unit" | "price" | "tax" | "shipped" | "amount" | "hours")[];
  totalLabel: string; balanceLabel: string | null; notesLabel: string; termsLabel: string; signature: boolean;
};

const lineColumns: Preset["columns"] = ["description", "qty", "price", "tax", "amount"];
export const presets: Record<DocKind, Preset> = {
  invoice: { kind: "invoice", title: "Invoice", numberLabel: "Invoice no.", prefix: "INV-", fromLabel: "From", toLabel: "Bill to", dateLabel: "Invoice date", dueLabel: "Due date", shipTo: false, prices: true, meta: [{ id: "po", label: "PO number", type: "text" }], columns: lineColumns, totalLabel: "Total", balanceLabel: "Balance due", notesLabel: "Notes", termsLabel: "Terms", signature: false },
  proforma: { kind: "proforma", title: "Proforma Invoice", numberLabel: "Proforma no.", prefix: "PF-", fromLabel: "Seller", toLabel: "Buyer", dateLabel: "Date", dueLabel: "Valid until", shipTo: true, prices: true, meta: [{ id: "incoterms", label: "Incoterms", type: "text" }, { id: "origin", label: "Country of origin", type: "text" }], columns: lineColumns, totalLabel: "Total", balanceLabel: null, notesLabel: "Notes", termsLabel: "Terms of sale", signature: true },
  quote: { kind: "quote", title: "Quote", numberLabel: "Quote no.", prefix: "Q-", fromLabel: "From", toLabel: "Prepared for", dateLabel: "Date", dueLabel: "Valid until", shipTo: false, prices: true, meta: [{ id: "project", label: "Project", type: "text" }], columns: lineColumns, totalLabel: "Estimated total", balanceLabel: null, notesLabel: "Scope and notes", termsLabel: "Terms", signature: true },
  receipt: { kind: "receipt", title: "Receipt", numberLabel: "Receipt no.", prefix: "R-", fromLabel: "From", toLabel: "Received from", dateLabel: "Payment date", dueLabel: null, shipTo: false, prices: true, meta: [{ id: "method", label: "Payment method", type: "text" }, { id: "reference", label: "Transaction ID", type: "text" }], columns: lineColumns, totalLabel: "Total", balanceLabel: "Balance", notesLabel: "Notes", termsLabel: "Terms", signature: false },
  bill: { kind: "bill", title: "Bill", numberLabel: "Bill no.", prefix: "B-", fromLabel: "From", toLabel: "Customer", dateLabel: "Date", dueLabel: null, shipTo: false, prices: true, meta: [], columns: ["description", "qty", "price", "amount"], totalLabel: "Total", balanceLabel: null, notesLabel: "Notes", termsLabel: "Terms", signature: false },
  "credit-note": { kind: "credit-note", title: "Credit Note", numberLabel: "Credit note no.", prefix: "CN-", fromLabel: "From", toLabel: "Credit to", dateLabel: "Date", dueLabel: null, shipTo: false, prices: true, meta: [{ id: "invoice", label: "Original invoice", type: "text" }, { id: "reason", label: "Reason", type: "text" }], columns: lineColumns, totalLabel: "Total credit", balanceLabel: null, notesLabel: "Notes", termsLabel: "Terms", signature: false },
  "purchase-order": { kind: "purchase-order", title: "Purchase Order", numberLabel: "PO no.", prefix: "PO-", fromLabel: "Buyer", toLabel: "Vendor", dateLabel: "Order date", dueLabel: "Delivery by", shipTo: true, prices: true, meta: [{ id: "shipVia", label: "Ship via", type: "text" }, { id: "terms", label: "Payment terms", type: "text" }], columns: ["sku", "description", "qty", "price", "tax", "amount"], totalLabel: "Total", balanceLabel: null, notesLabel: "Notes", termsLabel: "Terms and conditions", signature: true },
  "packing-slip": { kind: "packing-slip", title: "Packing Slip", numberLabel: "Order no.", prefix: "SO-", fromLabel: "From", toLabel: "Bill to", dateLabel: "Ship date", dueLabel: null, shipTo: true, prices: false, meta: [{ id: "carrier", label: "Carrier", type: "text" }, { id: "tracking", label: "Tracking no.", type: "text" }, { id: "packages", label: "Packages", type: "text" }], columns: ["sku", "description", "qty", "shipped"], totalLabel: "", balanceLabel: null, notesLabel: "Notes", termsLabel: "Returns", signature: false },
  "expense-report": { kind: "expense-report", title: "Expense Report", numberLabel: "Report no.", prefix: "EXP-", fromLabel: "Employee", toLabel: "Submitted to", dateLabel: "Submitted", dueLabel: null, shipTo: false, prices: true, meta: [{ id: "period", label: "Period", type: "text" }, { id: "department", label: "Department", type: "text" }, { id: "purpose", label: "Business purpose", type: "text" }], columns: ["date", "category", "description", "amount"], totalLabel: "Total expenses", balanceLabel: "Reimbursement due", notesLabel: "Notes", termsLabel: "Approval", signature: true },
  timesheet: { kind: "timesheet", title: "Invoice", numberLabel: "Invoice no.", prefix: "INV-", fromLabel: "From", toLabel: "Bill to", dateLabel: "Invoice date", dueLabel: "Due date", shipTo: false, prices: true, meta: [{ id: "period", label: "Period", type: "text" }, { id: "project", label: "Project", type: "text" }], columns: ["date", "description", "hours", "price", "amount"], totalLabel: "Total", balanceLabel: "Balance due", notesLabel: "Notes", termsLabel: "Terms", signature: false },
};

export const emptyParty = (): Party => ({ name: "", address: "", email: "", phone: "", taxId: "" });
export const emptyItem = (): Item => ({ date: "", sku: "", description: "", category: "", qty: 1, unit: "", price: 0, tax: 0, shipped: 1 });

/** Digits after the decimal point for a currency (JPY 0, USD 2, KWD 3). */
const currencyDigits = (currency: string) => { try { return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; } };
/** Rounds half away from zero at the currency's precision, avoiding binary float drift (1.005 → 1.01). */
export function roundMoney(value: number, digits: number) {
  const f = 10 ** digits;
  const scaled = Math.abs(value) * f;
  return Math.sign(value) * Math.round(Number(scaled.toPrecision(12))) / f;
}

/** Hours from "1.5", "1:30", "90m", "1h 30m", or a range like "09:00-11:30" (overnight ranges wrap). */
export function parseHours(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const clock = (s: string) => { const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(s.trim()); if (!m) return null; let h = Number(m[1]) % (m[3] ? 12 : 24); if (m[3] === "pm") h += 12; return h + Number(m[2] ?? 0) / 60; };
  const range = /^(.+?)\s*(?:-|–|to)\s*(.+)$/.exec(t);
  if (range && /:|am|pm/.test(t)) { const a = clock(range[1]), b = clock(range[2]); if (a !== null && b !== null) return ((b - a) % 24 + 24) % 24; }
  let m = /^(\d+):(\d{1,2})$/.exec(t); if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = /^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/.exec(t); if (m && (m[1] || m[2])) return Number(m[1] ?? 0) + Number(m[2] ?? 0) / 60;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
/** Rounds hours up to the billing increment (in minutes; 0 = exact). */
export const roundHours = (hours: number, increment: number) => increment > 0 ? Math.ceil(Math.round(hours * 60 * 1000) / 1000 / increment) * increment / 60 : hours;
export const formatHours = (hours: number) => { const total = Math.round(hours * 60); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };

export type Totals = {
  lines: number[]; subtotal: number; discount: number; taxable: number;
  taxes: { rate: number; amount: number }[]; tax: number; shipping: number; total: number; paid: number; balance: number;
  quantity: number; shipped: number; hours: number;
};

export function computeTotals(doc: Doc): Totals {
  const d = currencyDigits(doc.currency), r = (v: number) => roundMoney(v, d);
  const qty = (item: Item) => doc.kind === "timesheet" ? roundHours(item.qty, doc.rounding) : doc.kind === "expense-report" ? 1 : item.qty;
  const lines = doc.items.map((item) => r(qty(item) * item.price));
  const subtotal = r(lines.reduce((a, b) => a + b, 0));
  const discount = Math.min(subtotal, r(doc.discountType === "percent" ? subtotal * doc.discount / 100 : doc.discount));
  const taxable = r(subtotal - discount);
  const byRate = new Map<number, number>();
  if (doc.taxMode === "total" && doc.taxRate) byRate.set(doc.taxRate, taxable);
  if (doc.taxMode === "line") {
    // The document discount is shared across lines in proportion to their amounts before tax.
    const share = subtotal ? taxable / subtotal : 0;
    doc.items.forEach((item, i) => { if (item.tax) byRate.set(item.tax, (byRate.get(item.tax) ?? 0) + lines[i] * share); });
  }
  const taxes = [...byRate].filter(([rate]) => rate > 0).sort((a, b) => a[0] - b[0]).map(([rate, base]) => ({ rate, amount: r(doc.taxInclusive ? base - base / (1 + rate / 100) : base * rate / 100) }));
  const tax = r(taxes.reduce((a, t) => a + t.amount, 0));
  const shipping = r(doc.shipping || 0);
  const total = r(taxable + (doc.taxInclusive ? 0 : tax) + shipping);
  const paid = r(Math.max(0, doc.paid || 0));
  return {
    lines, subtotal, discount, taxable, taxes, tax, shipping, total, paid, balance: r(total - paid),
    quantity: doc.items.reduce((a, i) => a + (i.qty || 0), 0), shipped: doc.items.reduce((a, i) => a + (i.shipped || 0), 0),
    hours: doc.items.reduce((a, i) => a + roundHours(i.qty || 0, doc.rounding), 0),
  };
}

/** Expense totals per category, largest first. */
export function byCategory(doc: Doc) {
  const sums = new Map<string, number>();
  for (const item of doc.items) sums.set(item.category || "Other", (sums.get(item.category || "Other") ?? 0) + item.price);
  const d = currencyDigits(doc.currency);
  return [...sums].map(([category, amount]) => ({ category, amount: roundMoney(amount, d) })).sort((a, b) => b.amount - a.amount);
}

/** "INV-0041" → "INV-0042", keeping the zero padding; numbers without digits get "-2". */
export function nextNumber(number: string) {
  const m = /^(.*?)(\d+)(\D*)$/.exec(number);
  if (!m) return number ? number + "-2" : "";
  const next = String(Number(m[2]) + 1).padStart(m[2].length, "0");
  return m[1] + next + m[3];
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const multiline = (text: string) => escapeHtml(text.trim()).replace(/\n/g, "<br>");
const safeColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color) ? color : "#1f4ed8";
const safeImage = (url: string) => /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[a-z0-9+/=]+$/i.test(url) ? url : "";

export function formatMoney(value: number, currency: string, locale = "en-US") {
  try { return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value); } catch { return value.toFixed(2) + " " + currency; }
}
function formatDate(iso: string, locale = "en-US") {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

function partyHtml(label: string, p: Party) {
  if (!p.name.trim() && !p.address.trim() && !p.email.trim() && !p.phone.trim() && !p.taxId.trim()) return "";
  const rows = [p.address && multiline(p.address), p.email && escapeHtml(p.email), p.phone && escapeHtml(p.phone), p.taxId && "Tax ID: " + escapeHtml(p.taxId)].filter(Boolean);
  return `<div class="party"><div class="label">${escapeHtml(label)}</div><div class="name">${escapeHtml(p.name)}</div>${rows.map((r) => `<div>${r}</div>`).join("")}</div>`;
}

const columnTitles: Record<Preset["columns"][number], string> = { date: "Date", sku: "SKU", description: "Description", category: "Category", qty: "Qty", unit: "Unit", price: "Unit price", tax: "Tax", shipped: "Shipped", amount: "Amount", hours: "Hours" };

/** A complete, script-free HTML document for the print engine. */
export function renderDocument(doc: Doc, locale = "en-US") {
  const p = presets[doc.kind], t = computeTotals(doc), accent = safeColor(doc.accent), logo = safeImage(doc.logo);
  const m = (v: number) => formatMoney(v, doc.currency, locale);
  const neg = doc.kind === "credit-note" ? "−" : "";
  const columns = p.columns.filter((c) => c !== "tax" || doc.taxMode === "line").map((c) => doc.kind === "purchase-order" && c === "qty" ? c : c);
  const numeric = new Set(["qty", "price", "tax", "shipped", "amount", "hours"]);
  const items = doc.items.filter((i) => i.description.trim() || i.price || i.sku.trim());
  const cell = (item: Item, c: (typeof columns)[number], index: number) => {
    const i = doc.items.indexOf(item);
    switch (c) {
      case "date": return escapeHtml(formatDate(item.date, locale));
      case "sku": return escapeHtml(item.sku);
      case "description": return multiline(item.description);
      case "category": return escapeHtml(item.category);
      case "qty": return escapeHtml(String(item.qty)) + (item.unit ? " " + escapeHtml(item.unit) : "");
      case "unit": return escapeHtml(item.unit);
      case "price": return m(item.price) + (doc.kind === "timesheet" ? "/h" : "");
      case "tax": return item.tax ? item.tax + "%" : "—";
      case "shipped": return escapeHtml(String(item.shipped));
      case "hours": return formatHours(roundHours(item.qty, doc.rounding));
      case "amount": return neg + m(doc.kind === "expense-report" ? item.price : t.lines[i]);
    }
    return String(index);
  };
  const head = columns.map((c) => `<th class="${numeric.has(c) ? "num" : ""}">${doc.kind === "expense-report" && c === "amount" ? "Amount" : doc.kind === "timesheet" && c === "price" ? "Rate" : doc.kind === "packing-slip" && c === "qty" ? "Ordered" : columnTitles[c]}</th>`).join("");
  const rows = items.map((item, index) => `<tr>${columns.map((c) => `<td class="${numeric.has(c) ? "num" : ""}${c === "description" ? " desc" : ""}">${cell(item, c, index)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${columns.length}" class="empty">No items</td></tr>`;
  const taxLabel = escapeHtml(doc.taxLabel || "Tax");
  const totalsRows: string[] = [];
  if (p.prices) {
    totalsRows.push(`<tr><td>Subtotal</td><td>${neg}${m(t.subtotal)}</td></tr>`);
    if (t.discount) totalsRows.push(`<tr><td>Discount${doc.discountType === "percent" ? ` (${doc.discount}%)` : ""}</td><td>−${m(t.discount)}</td></tr>`);
    for (const x of t.taxes) totalsRows.push(`<tr><td>${taxLabel} ${x.rate}%${doc.taxInclusive ? " (included)" : ""}</td><td>${neg}${m(x.amount)}</td></tr>`);
    if (t.shipping) totalsRows.push(`<tr><td>Shipping</td><td>${neg}${m(t.shipping)}</td></tr>`);
    totalsRows.push(`<tr class="grand"><td>${escapeHtml(p.totalLabel)}</td><td>${neg}${m(t.total)}</td></tr>`);
    if (p.balanceLabel && (t.paid || doc.kind === "receipt" || doc.kind === "expense-report")) {
      totalsRows.push(`<tr><td>${doc.kind === "expense-report" ? "Less advances" : "Amount paid"}</td><td>−${m(t.paid)}</td></tr>`);
      totalsRows.push(`<tr class="due"><td>${escapeHtml(p.balanceLabel)}</td><td>${m(t.balance)}</td></tr>`);
    }
  } else totalsRows.push(`<tr class="grand"><td>Items shipped</td><td>${t.shipped} of ${t.quantity}</td></tr>`);
  if (doc.kind === "timesheet") totalsRows.unshift(`<tr><td>Total hours</td><td>${formatHours(t.hours)}</td></tr>`);
  const categories = doc.kind === "expense-report" ? byCategory(doc) : [];
  const meta = [[p.numberLabel, doc.number], [p.dateLabel, formatDate(doc.date, locale)], ...(p.dueLabel ? [[p.dueLabel, formatDate(doc.due, locale)]] : []), ...p.meta.map((f) => [f.label, f.type === "date" ? formatDate(doc.meta[f.id] ?? "", locale) : doc.meta[f.id] ?? ""])].filter(([, v]) => v && v.trim());
  const paidStamp = doc.kind === "receipt" || (p.balanceLabel && t.total > 0 && t.balance <= 0 && doc.kind !== "expense-report") ? `<div class="stamp">Paid</div>` : "";
  const blocks = [[p.notesLabel, doc.notes], ["Payment details", p.prices && doc.kind !== "expense-report" && doc.kind !== "receipt" ? doc.payment : ""], [p.termsLabel, doc.terms]].filter(([, v]) => v.trim());
  const style = `
@page { size: ${doc.paper === "Letter" ? "letter" : "A4"}; margin: 14mm; }
:root { color-scheme: light; --accent: ${accent}; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif; color: #1c1917; background: #fff; overflow-wrap: anywhere; }
.top { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; }
.logo { max-height: 64px; max-width: 220px; object-fit: contain; display: block; margin-bottom: 8px; }
h1 { margin: 0; font-size: 22pt; letter-spacing: -0.02em; line-height: 1.1; color: var(--accent); }
.meta { display: grid; grid-template-columns: auto auto; gap: 2px 14px; font-size: 9.5pt; text-align: right; }
.meta dt { color: #78716c; } .meta dd { margin: 0; font-weight: 600; }
.parties { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 18px; margin: 22px 0 18px; }
.party .label, .block .label { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; font-weight: 700; margin-bottom: 2px; }
.party .name { font-weight: 700; font-size: 11pt; }
table.items { width: 100%; border-collapse: collapse; margin-top: 4px; }
table.items th { text-align: left; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.05em; color: #57534e; padding: 7px 8px; border-bottom: 2px solid var(--accent); }
table.items td { padding: 7px 8px; border-bottom: 1px solid #e7e5e4; vertical-align: top; }
table.items .num { text-align: right; white-space: nowrap; } table.items .desc { width: 46%; }
table.items tr { break-inside: avoid; }
.empty { color: #a8a29e; text-align: center; }
.summary { display: flex; justify-content: space-between; gap: 24px; margin-top: 14px; align-items: flex-start; }
.cats { font-size: 9pt; } .cats td { padding: 2px 12px 2px 0; } .cats td:last-child { text-align: right; }
table.totals { margin-left: auto; border-collapse: collapse; min-width: 240px; break-inside: avoid; }
table.totals td { padding: 4px 8px; } table.totals td:last-child { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
table.totals .grand td { font-weight: 700; font-size: 12pt; border-top: 2px solid #1c1917; padding-top: 8px; }
table.totals .due td { font-weight: 700; color: var(--accent); }
.blocks { display: grid; gap: 14px; margin-top: 26px; } .block div:last-child { white-space: pre-wrap; }
.sign { margin-top: 40px; display: flex; gap: 48px; } .sign div { flex: 1; max-width: 240px; border-top: 1px solid #a8a29e; padding-top: 4px; font-size: 9pt; color: #57534e; }
.sign .who { color: #1c1917; font-weight: 600; }
.stamp { display: inline-block; border: 3px solid #15803d; color: #15803d; font-weight: 800; letter-spacing: 0.15em; text-transform: uppercase; padding: 2px 12px; border-radius: 6px; transform: rotate(-6deg); margin-top: 10px; }
.modern .band { background: var(--accent); color: #fff; padding: 7mm 8mm; border-radius: 3mm; }
.modern .band .logo { background: #fff; padding: 4px; border-radius: 4px; }
.modern h1, .modern .meta dt, .modern .meta dd { color: #fff; } .modern .meta dt { opacity: 0.8; }
.modern table.items th { background: color-mix(in srgb, var(--accent) 10%, white); border-bottom: 0; }
.minimal h1 { color: #1c1917; font-weight: 600; } .minimal table.items th { border-bottom: 1px solid #1c1917; }
@media print { html { zoom: 1 !important; } }
@media screen { html { background: #e7e5e4; } body { width: ${doc.paper === "Letter" ? "215.9mm" : "210mm"}; min-height: ${doc.paper === "Letter" ? "279.4mm" : "297mm"}; margin: 16px auto; padding: 14mm; box-shadow: 0 1px 4px rgb(0 0 0 / 0.2); } }`;
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`;
  const title = escapeHtml(`${p.title} ${doc.number}`.trim());
  const top = `<div class="top"><div>${logo ? `<img class="logo" src="${logo}" alt="">` : ""}<h1>${escapeHtml(p.title)}</h1>${paidStamp}</div><dl class="meta">${meta.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl></div>`;
  const parties = `<div class="parties">${partyHtml(p.fromLabel, doc.from)}${partyHtml(p.toLabel, doc.to)}${p.shipTo ? partyHtml("Ship to", doc.shipTo) : ""}</div>`;
  const categoryTable = categories.length > 1 ? `<table class="cats"><tbody>${categories.map((c) => `<tr><td>${escapeHtml(c.category)}</td><td>${m(c.amount)}</td></tr>`).join("")}</tbody></table>` : "<div></div>";
  const sign = p.signature ? `<div class="sign"><div><span class="who">${escapeHtml(doc.signature || "")}</span><br>Signature</div><div><br>Date</div></div>` : "";
  return `<!doctype html><html><head>${policy}<meta charset="utf-8"><title>${title}</title><style>${style}</style></head><body class="${doc.template}">
${doc.template === "modern" ? `<div class="band">${top}</div>` : top}
${parties}
<table class="items"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
<div class="summary">${categoryTable}<table class="totals"><tbody>${totalsRows.join("")}</tbody></table></div>
${blocks.length ? `<div class="blocks">${blocks.map(([k, v]) => `<div class="block"><div class="label">${escapeHtml(k)}</div><div>${escapeHtml(v.trim())}</div></div>`).join("")}</div>` : ""}
${sign}
</body></html>`;
}

/** Items as CSV, for spreadsheets and accounting imports. */
export function itemsCsv(doc: Doc) {
  const p = presets[doc.kind], t = computeTotals(doc);
  const q = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s; };
  const columns = p.columns.filter((c) => c !== "tax" || doc.taxMode === "line");
  const header = columns.map((c) => columnTitles[c]);
  const rows = doc.items.map((item, i) => columns.map((c) => c === "amount" ? (doc.kind === "expense-report" ? item.price : t.lines[i]) : c === "hours" ? roundHours(item.qty, doc.rounding) : (item as unknown as Record<string, string | number>)[c] ?? ""));
  return [header, ...rows].map((r) => r.map(q).join(",")).join("\r\n");
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);
const item = (description: string, qty: number, price: number, extra: Partial<Item> = {}): Item => ({ ...emptyItem(), description, qty, price, shipped: qty, ...extra });

/** A filled-in example for each document type, dated from `today`. */
export function sampleDoc(kind: DocKind, today: Date, paper: Doc["paper"] = "A4"): Doc {
  const p = presets[kind], date = isoDate(today);
  const services = [item("Website design", 1, 2400), item("Logo and brand assets", 1, 900), item("Hosting (12 months)", 12, 15)];
  const items: Record<DocKind, Item[]> = {
    invoice: services, proforma: services, quote: services, receipt: services, "credit-note": [item("Refund: Hosting (3 months unused)", 3, 15)],
    bill: [item("Espresso", 2, 3.5), item("Croissant", 2, 2.75), item("Orange juice", 1, 4)],
    "purchase-order": [item("27-inch monitor", 4, 289, { sku: "MON-27Q" }), item("USB-C dock", 4, 129, { sku: "DCK-C2" }), item("Ergonomic chair", 2, 340, { sku: "CHR-ERG" })],
    "packing-slip": [item("Ceramic mug, sage", 4, 0, { sku: "MUG-SG", shipped: 4 }), item("Linen tea towel", 6, 0, { sku: "TWL-LN", shipped: 6 }), item("Gift box", 4, 0, { sku: "BOX-GF", shipped: 3 })],
    "expense-report": [item("Flight to client site", 1, 420, { date, category: "Travel" }), item("Hotel, 2 nights", 1, 330, { date, category: "Lodging" }), item("Client dinner", 1, 86.4, { date, category: "Meals" }), item("Taxi from airport", 1, 38.5, { date, category: "Travel" })],
    timesheet: [item("Design consulting", 12.5, 120, { date }), item("Development", 20, 140, { date: isoDate(addDays(today, 1)) })],
  };
  const notes: Record<DocKind, string> = {
    invoice: "Thank you for your business!", proforma: "Prices are valid until the date above. Goods ship after payment.", quote: "Prices are valid until the date above. Work starts after written approval.",
    receipt: "Thank you for your payment.", bill: "Thank you!", "credit-note": "This credit will be applied to your next invoice or refunded on request.",
    "purchase-order": "Please confirm this order and the delivery date.", "packing-slip": "1 gift box is back-ordered and will ship separately.",
    "expense-report": "Receipts attached.", timesheet: "Thank you for your business!",
  };
  const dueDays: Partial<Record<DocKind, number>> = { invoice: 14, proforma: 14, quote: 30, "purchase-order": 14, timesheet: 14 };
  const paid = kind === "receipt";
  const doc: Doc = {
    kind, number: `${p.prefix}${today.getUTCFullYear()}-001`, date, due: p.dueLabel ? isoDate(addDays(today, dueDays[kind] ?? 14)) : "", currency: "USD",
    from: { name: kind === "expense-report" ? "Alex Morgan" : "Your Studio LLC", address: "123 Market Street\nSan Francisco, CA 94103", email: "hello@yourstudio.com", phone: "", taxId: "" },
    to: { name: kind === "purchase-order" ? "Office Supply Co." : kind === "expense-report" ? "Finance team" : "Client Company Inc.", address: kind === "expense-report" ? "" : "500 Oak Avenue\nAustin, TX 78701", email: "", phone: "", taxId: "" },
    shipTo: { ...emptyParty(), name: kind === "packing-slip" ? "Jamie Lee" : "", address: kind === "packing-slip" ? "42 Harbor Road\nPortland, ME 04101" : "" },
    items: items[kind], discountType: "percent", discount: 0,
    taxMode: p.prices && kind !== "expense-report" && kind !== "bill" ? "total" : "none", taxRate: 8.5, taxLabel: "Tax", taxInclusive: false,
    shipping: 0, paid: 0, meta: kind === "receipt" ? { method: "Card" } : kind === "expense-report" ? { period: "", department: "", purpose: "Client workshop" } : {},
    notes: notes[kind], terms: kind === "invoice" || kind === "timesheet" ? "Payment due within 14 days." : kind === "packing-slip" ? "Returns accepted within 30 days in original packaging." : "",
    payment: kind === "invoice" || kind === "timesheet" ? "Bank transfer to Example Bank · IBAN XX00 0000 0000 0000" : "",
    logo: "", signature: "", accent: "#1f4ed8", template: "classic", rounding: 0, paper,
  };
  if (paid) doc.paid = computeTotals(doc).total;
  return doc;
}
