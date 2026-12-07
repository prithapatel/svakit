"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, FilePlus2, FileUp, ImagePlus, Plus, Printer, Save, Sheet, Trash2, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import {
  computeTotals, emptyItem, formatHours, formatMoney, itemsCsv, nextNumber, parseHours, presets, renderDocument, roundHours, sampleDoc,
  type Doc, type DocKind, type Item, type Party,
} from "@/lib/business/documents";
import { currencies } from "@/lib/calc/engine";
import { Alert, button, ColorField, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { PrintFrame, type PrintFrameHandle } from "./print-frame";
import { downloadText } from "./workspace-panels";

const kindFor: Record<string, DocKind> = {
  "invoice-generator": "invoice", "proforma-invoice": "proforma", "quote-generator": "quote", "receipt-generator": "receipt", "bill-generator": "bill",
  "credit-note": "credit-note", "purchase-order": "purchase-order", "packing-slip": "packing-slip", "expense-report": "expense-report", "invoice-hours": "timesheet",
};
const profileKey = "svakit-business-from";
const draftKey = (kind: DocKind) => `svakit-doc-${kind}`;
const expenseCategories = ["Travel", "Lodging", "Meals", "Transport", "Supplies", "Software", "Phone and internet", "Training", "Other"];
const numberInput = "text-right tabular-nums";

function readJson<T>(key: string): T | null { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : null; } catch { return null; } }
function writeJson(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
const today = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };
const defaultPaper = (): Doc["paper"] => /^en-(US|CA)$|^es-(MX|US)$/.test(navigator.language) ? "Letter" : "A4";

/** Shrinks a logo to at most 600 px so drafts stay small in local storage. */
async function loadLogo(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

/** Validates a document read from a file, filling anything missing from a fresh sample. */
function restore(value: unknown, kind: DocKind): Doc | null {
  if (!value || typeof value !== "object") return null;
  const base = sampleDoc(kind, today());
  const v = value as Partial<Doc>;
  const party = (p: unknown): Party => ({ ...base.from, name: "", address: "", email: "", phone: "", taxId: "", ...(p && typeof p === "object" ? p as Party : {}) });
  const items = Array.isArray(v.items) ? v.items.map((i) => ({ ...emptyItem(), ...(i as Item) })) : base.items;
  return { ...base, ...v, kind, from: party(v.from), to: party(v.to), shipTo: party(v.shipTo), items, meta: { ...(v.meta ?? {}) } };
}

function NumberField({ label, value, onChange, step = "any", suffix, className }: { label: string; value: number; onChange: (value: number) => void; step?: string; suffix?: string; className?: string }) {
  return <Field label={label} className={className}>
    <span className="relative flex"><input type="number" inputMode="decimal" step={step} value={Number.isFinite(value) ? value : ""} className={cx(numberInput, suffix && "pr-8")} onChange={(event) => onChange(event.target.valueAsNumber || 0)} />
      {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm font-normal text-muted">{suffix}</span>}</span>
  </Field>;
}

/** Hours typed as 1.5, 1:30, 90m, or 09:00-10:30. */
function HoursInput({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); if (parseHours(text) !== value) setText(String(value)); }
  const parsed = parseHours(text);
  return <input type="text" inputMode="decimal" aria-label={label} value={text} aria-invalid={parsed === null} title="1.5, 1:30, 90m, or 09:00-10:30" className={numberInput}
    onChange={(event) => { setText(event.target.value); const h = parseHours(event.target.value); if (h !== null) onChange(Math.round(h * 10000) / 10000); }} />;
}

function PartyFields({ title, party, onChange, compact }: { title: string; party: Party; onChange: (party: Party) => void; compact?: boolean }) {
  const set = (change: Partial<Party>) => onChange({ ...party, ...change });
  return <fieldset className="grid min-w-0 content-start gap-2">
    <legend className="mb-1 text-sm font-bold">{title}</legend>
    <Field label="Name"><input type="text" value={party.name} onChange={(event) => set({ name: event.target.value })} autoComplete="organization" /></Field>
    <Field label="Address"><textarea rows={2} value={party.address} onChange={(event) => set({ address: event.target.value })} className="w-full" /></Field>
    {!compact && <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
      <Field label="Email"><input type="email" value={party.email} onChange={(event) => set({ email: event.target.value })} /></Field>
      <Field label="Phone"><input type="tel" value={party.phone} onChange={(event) => set({ phone: event.target.value })} /></Field>
      <Field label="Tax or VAT ID" className="sm:col-span-2"><input type="text" value={party.taxId} onChange={(event) => set({ taxId: event.target.value })} /></Field>
    </div>}
  </fieldset>;
}

export function DocumentTool({ tool }: { tool: Tool }) {
  const kind = kindFor[tool.slug];
  const preset = presets[kind];
  // Drafts and the sender's details are kept in this browser; nothing leaves the device.
  const [doc, setDoc] = useState<Doc>(() => {
    const saved = restore(readJson(draftKey(kind)), kind);
    if (saved) return saved;
    const fresh = sampleDoc(kind, today(), defaultPaper());
    const profile = readJson<{ from: Party; logo: string; accent: string; currency: string }>(profileKey);
    return profile ? { ...fresh, from: kind === "expense-report" ? fresh.from : profile.from, logo: profile.logo ?? "", accent: profile.accent ?? fresh.accent, currency: profile.currency ?? fresh.currency } : fresh;
  });
  const [error, setError] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const frame = useRef<PrintFrameHandle>(null);
  const opener = useRef<HTMLInputElement>(null);
  const logoPicker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const ok = writeJson(draftKey(kind), doc);
      if (kind !== "expense-report") writeJson(profileKey, { from: doc.from, logo: doc.logo, accent: doc.accent, currency: doc.currency });
      setSavedNote(ok ? "Saved in this browser" : "Couldn’t save the draft (storage is full or blocked)");
    }, 400);
    return () => clearTimeout(timer);
  }, [doc, kind]);
  const html = useMemo(() => renderDocument(doc), [doc]);
  const totals = computeTotals(doc);
  // Functional updates, so quick successive edits (or a logo that finishes loading later) never undo each other.
  const set = (change: Partial<Doc>) => setDoc((current) => ({ ...current, ...change }));
  const setItem = (index: number, change: Partial<Item>) => setDoc((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, ...change } : item) }));
  const move = (index: number, by: number) => setDoc((current) => { const items = [...current.items]; const [it] = items.splice(index, 1); items.splice(index + by, 0, it); return { ...current, items }; });
  const money = (v: number) => formatMoney(v, doc.currency);
  const fileBase = `${preset.title} ${doc.number}`.trim().replace(/[\\/:*?"<>|]+/g, "-");
  const startNext = () => {
    const fresh = sampleDoc(kind, today(), doc.paper);
    setDoc({ ...fresh, number: nextNumber(doc.number), from: doc.from, logo: doc.logo, accent: doc.accent, template: doc.template, currency: doc.currency, taxMode: doc.taxMode, taxRate: doc.taxRate, taxLabel: doc.taxLabel, taxInclusive: doc.taxInclusive, terms: doc.terms, payment: doc.payment, items: [{ ...emptyItem(), date: fresh.date }], to: { name: "", address: "", email: "", phone: "", taxId: "" }, notes: fresh.notes, paid: 0 });
  };
  const openFile = async (file: File) => {
    setError("");
    try {
      const value = restore(JSON.parse(await file.text()), kind);
      if (!value) throw new Error();
      setDoc(value);
    } catch { setError("This file isn’t a saved document from this tool."); }
  };
  const cols = preset.columns;
  const showTax = doc.taxMode === "line" && cols.includes("tax");
  const isTime = kind === "timesheet", isExpense = kind === "expense-report", isSlip = kind === "packing-slip";

  return <div className="grid gap-3">
    <Panel>
      <div className="flex flex-wrap items-center gap-2 p-2 sm:p-3">
        <button type="button" className={button("primary")} onClick={() => frame.current?.print(fileBase)}><Printer aria-hidden="true" />Save as PDF</button>
        <button type="button" className={button("ghost")} onClick={startNext}><FilePlus2 aria-hidden="true" />New {preset.title.toLowerCase()}</button>
        <button type="button" className={button("ghost")} onClick={() => downloadText(JSON.stringify(doc, null, 2), "application/json", `${fileBase}.json`)}><Save aria-hidden="true" />Save file</button>
        <button type="button" className={button("ghost")} onClick={() => opener.current?.click()}><FileUp aria-hidden="true" />Open file</button>
        <button type="button" className={button("ghost")} onClick={() => downloadText(itemsCsv(doc), "text/csv", `${fileBase}.csv`)}><Sheet aria-hidden="true" />Items as CSV</button>
        <input ref={opener} type="file" accept=".json,application/json" hidden onChange={(event) => { const f = event.target.files?.[0]; if (f) void openFile(f); event.target.value = ""; }} />
        <span role="status" className="ml-auto text-sm text-muted">{savedNote}</span>
      </div>
      <p className={subtle + " border-t border-line px-4 py-2"}>In the print window, choose <strong>Save as PDF</strong>. New starts the next document with number {nextNumber(doc.number) || "…"}, keeping your details.</p>
    </Panel>
    {error && <Alert>{error}</Alert>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
      <div className="grid min-w-0 gap-3">
        <Panel>
          <PanelHeader title="Details" />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4 sm:grid-cols-2">
            <Field label={preset.numberLabel}><input type="text" value={doc.number} onChange={(event) => set({ number: event.target.value })} /></Field>
            <Field label={preset.dateLabel}><input type="date" value={doc.date} onChange={(event) => set({ date: event.target.value })} /></Field>
            {preset.dueLabel && <Field label={preset.dueLabel}><input type="date" value={doc.due} onChange={(event) => set({ due: event.target.value })} /></Field>}
            {preset.meta.map((f) => <Field key={f.id} label={f.label}><input type={f.type} value={doc.meta[f.id] ?? ""} onChange={(event) => set({ meta: { ...doc.meta, [f.id]: event.target.value } })} /></Field>)}
            {preset.prices && <Field label="Currency"><select value={doc.currency} onChange={(event) => set({ currency: event.target.value })}>{[...currencies, ["NZD", "New Zealand dollar ($)"], ["HKD", "Hong Kong dollar ($)"], ["NOK", "Norwegian krone (kr)"], ["DKK", "Danish krone (kr)"], ["TRY", "Turkish lira (₺)"]].map(([c, name]) => <option key={c} value={c}>{c} · {name}</option>)}</select></Field>}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="People" />
          <div className={cx("grid grid-cols-[minmax(0,1fr)] gap-4 p-4", preset.shipTo ? "md:grid-cols-3" : "sm:grid-cols-2")}>
            <PartyFields title={preset.fromLabel} party={doc.from} onChange={(from) => set({ from })} compact={preset.shipTo} />
            <PartyFields title={preset.toLabel} party={doc.to} onChange={(to) => set({ to })} compact={preset.shipTo || isExpense} />
            {preset.shipTo && <PartyFields title="Ship to" party={doc.shipTo} onChange={(shipTo) => set({ shipTo })} compact />}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title={isTime ? "Time entries" : isExpense ? "Expenses" : "Items"}>
            {isTime && <label className="flex items-center gap-2 text-sm font-semibold">Round up to<select value={doc.rounding} onChange={(event) => set({ rounding: Number(event.target.value) })} className="min-h-10 py-1"><option value={0}>Exact time</option><option value={6}>6 min</option><option value={15}>15 min</option><option value={30}>30 min</option><option value={60}>1 hour</option></select></label>}
          </PanelHeader>
          <ol className="grid divide-y divide-line">
            {doc.items.map((item, index) => {
              const n = index + 1, amount = isExpense ? item.price : totals.lines[index];
              return <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 p-3 sm:px-4">
                <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[repeat(12,minmax(0,1fr))]">
                  {cols.includes("date") && <Field label="Date" className="col-span-2 sm:col-span-4"><input type="date" className="min-w-0" value={item.date} onChange={(event) => setItem(index, { date: event.target.value })} /></Field>}
                  {cols.includes("sku") && <Field label="SKU" className="sm:col-span-2"><input type="text" value={item.sku} onChange={(event) => setItem(index, { sku: event.target.value })} /></Field>}
                  {cols.includes("category") && <Field label="Category" className="sm:col-span-3"><input type="text" list="expense-categories" value={item.category} onChange={(event) => setItem(index, { category: event.target.value })} /></Field>}
                  <Field label={isTime ? "Task" : "Description"} className={cx("col-span-2", isExpense ? "sm:col-span-5" : isTime ? "sm:col-span-8" : cols.includes("sku") ? "sm:col-span-10" : "sm:col-span-12")}>
                    <textarea rows={1} value={item.description} onChange={(event) => setItem(index, { description: event.target.value })} className="field-sizing-content min-h-11 w-full resize-y" aria-label={`Item ${n} description`} />
                  </Field>
                  {!isExpense && (isTime
                    ? <Field label="Hours" className="sm:col-span-3"><HoursInput label={`Item ${n} hours`} value={item.qty} onChange={(qty) => setItem(index, { qty })} /></Field>
                    : <NumberField label={isSlip ? "Ordered" : "Qty"} value={item.qty} onChange={(qty) => setItem(index, isSlip && item.shipped === item.qty ? { qty, shipped: qty } : { qty })} className="sm:col-span-3" />)}
                  {isSlip && <NumberField label="Shipped" value={item.shipped} onChange={(shipped) => setItem(index, { shipped })} className="sm:col-span-3" />}
                  {preset.prices && <NumberField label={isExpense ? "Amount" : isTime ? "Rate per hour" : "Unit price"} value={item.price} onChange={(price) => setItem(index, { price })} className={isExpense ? "sm:col-span-3" : "sm:col-span-3"} />}
                  {showTax && <NumberField label="Tax" suffix="%" value={item.tax} onChange={(tax) => setItem(index, { tax })} className="sm:col-span-2" />}
                  {preset.prices && !isExpense && <div className="grid content-end text-right text-sm sm:col-span-3"><span className="text-xs text-muted">Amount{isTime && doc.rounding ? ` (${formatHours(roundHours(item.qty, doc.rounding))})` : ""}</span><span className="min-h-11 content-center font-semibold tabular-nums">{money(amount)}</span></div>}
                </div>
                <div className="flex flex-col items-center gap-0.5 pt-6">
                  <button type="button" aria-label={`Move item ${n} up`} disabled={index === 0} onClick={() => move(index, -1)} className="grid size-9 place-items-center rounded-lg text-muted hover:enabled:bg-surface-2 disabled:opacity-30"><ArrowUp className="size-4" /></button>
                  <button type="button" aria-label={`Move item ${n} down`} disabled={index === doc.items.length - 1} onClick={() => move(index, 1)} className="grid size-9 place-items-center rounded-lg text-muted hover:enabled:bg-surface-2 disabled:opacity-30"><ArrowDown className="size-4" /></button>
                  <button type="button" aria-label={`Remove item ${n}`} onClick={() => setDoc((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))} className="grid size-9 place-items-center rounded-lg text-muted hover:text-danger"><Trash2 className="size-4" /></button>
                </div>
              </li>;
            })}
          </ol>
          {isExpense && <datalist id="expense-categories">{expenseCategories.map((c) => <option key={c} value={c} />)}</datalist>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2">
            <button type="button" className={linkButton} onClick={() => setDoc((current) => ({ ...current, items: [...current.items, { ...emptyItem(), date: current.items.at(-1)?.date ?? current.date, price: isTime ? current.items.at(-1)?.price ?? 0 : 0 }] }))}><Plus aria-hidden="true" />Add {isTime ? "time entry" : isExpense ? "expense" : "item"}</button>
            <span className="text-sm text-muted tabular-nums">{isSlip ? `${totals.shipped} of ${totals.quantity} shipped` : isTime ? `${formatHours(totals.hours)} hours · ${money(totals.total)}` : `${doc.items.length} ${doc.items.length === 1 ? "line" : "lines"} · subtotal ${money(totals.subtotal)}`}</span>
          </div>
        </Panel>
        {preset.prices && <Panel>
          <PanelHeader title={isExpense ? "Totals" : "Tax, discount, and totals"} />
          <div className="grid gap-3 p-4">
            {!isExpense && <>
              <Segmented label="Tax" value={doc.taxMode} options={[["none", "None"], ["total", "One rate"], ["line", "Per item"]]} onChange={(taxMode) => set({ taxMode })} />
              {doc.taxMode !== "none" && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Field label="Tax name"><input type="text" value={doc.taxLabel} placeholder="VAT, GST, Sales tax" onChange={(event) => set({ taxLabel: event.target.value })} /></Field>
                {doc.taxMode === "total" && <NumberField label="Rate" suffix="%" value={doc.taxRate} onChange={(taxRate) => set({ taxRate })} />}
                <label className="col-span-2 flex min-h-11 items-center gap-2 self-end text-sm font-semibold sm:col-span-1"><input type="checkbox" checked={doc.taxInclusive} onChange={(event) => set({ taxInclusive: event.target.checked })} />Prices include tax</label>
              </div>}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <NumberField label="Discount" value={doc.discount} onChange={(discount) => set({ discount })} />
                <Field label="Discount as"><select value={doc.discountType} onChange={(event) => set({ discountType: event.target.value as Doc["discountType"] })}><option value="percent">% of subtotal</option><option value="amount">Amount</option></select></Field>
                <NumberField label="Shipping" value={doc.shipping} onChange={(shipping) => set({ shipping })} />
              </div>
            </>}
            {preset.balanceLabel && <NumberField label={isExpense ? "Advances received" : "Amount paid"} value={doc.paid} onChange={(paid) => set({ paid })} className="max-w-60" />}
            <dl className="grid gap-1 rounded-xl bg-surface-2 p-3 text-sm tabular-nums">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(totals.subtotal)}</dd></div>
              {totals.discount > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>−{money(totals.discount)}</dd></div>}
              {totals.taxes.map((t) => <div key={t.rate} className="flex justify-between"><dt>{doc.taxLabel || "Tax"} {t.rate}%{doc.taxInclusive ? " (included)" : ""}</dt><dd>{money(t.amount)}</dd></div>)}
              {totals.shipping > 0 && <div className="flex justify-between"><dt>Shipping</dt><dd>{money(totals.shipping)}</dd></div>}
              <div className="flex justify-between border-t border-line pt-1 text-base font-bold"><dt>{preset.totalLabel}</dt><dd>{money(totals.total)}</dd></div>
              {preset.balanceLabel && totals.paid > 0 && <div className="flex justify-between font-semibold"><dt>{preset.balanceLabel}</dt><dd>{money(totals.balance)}</dd></div>}
            </dl>
            {kind === "receipt" && totals.paid !== totals.total && <button type="button" className={cx(linkButton, "w-fit")} onClick={() => set({ paid: totals.total })}>Mark as paid in full</button>}
          </div>
        </Panel>}
        <Panel>
          <PanelHeader title="Notes and terms" />
          <div className="grid gap-3 p-4">
            <Field label={preset.notesLabel}><textarea rows={2} value={doc.notes} onChange={(event) => set({ notes: event.target.value })} className="w-full" /></Field>
            {preset.prices && !isExpense && kind !== "receipt" && <Field label="Payment details" hint="Bank account, payment link, or accepted methods."><textarea rows={2} value={doc.payment} onChange={(event) => set({ payment: event.target.value })} className="w-full" /></Field>}
            <Field label={preset.termsLabel}><textarea rows={2} value={doc.terms} onChange={(event) => set({ terms: event.target.value })} className="w-full" /></Field>
            {preset.signature && <Field label="Signed by" hint="Printed under the signature line."><input type="text" value={doc.signature} onChange={(event) => set({ signature: event.target.value })} /></Field>}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Look" />
          <div className="grid gap-3 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1.5 text-sm font-semibold"><span>Logo</span>
                <div className="flex items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
                  {doc.logo && <img src={doc.logo} alt="Your logo" className="h-11 max-w-32 rounded border border-line bg-white object-contain p-1" />}
                  <button type="button" className={button("secondary")} onClick={() => logoPicker.current?.click()}><ImagePlus aria-hidden="true" />{doc.logo ? "Change" : "Add logo"}</button>
                  {doc.logo && <button type="button" aria-label="Remove logo" className={button("ghost")} onClick={() => set({ logo: "" })}><X aria-hidden="true" /></button>}
                </div>
              </div>
              <ColorField label="Accent color" value={doc.accent} onChange={(accent) => set({ accent })} />
              <input ref={logoPicker} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(event) => { const f = event.target.files?.[0]; event.target.value = ""; if (f) void loadLogo(f).then((logo) => set({ logo }), () => setError("That image couldn’t be read.")); }} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
              <Segmented label="Template" value={doc.template} options={[["classic", "Classic"], ["modern", "Modern"], ["minimal", "Minimal"]]} onChange={(template) => set({ template })} />
              <Segmented label="Paper" value={doc.paper} options={[["A4", "A4"], ["Letter", "Letter"]]} onChange={(paper) => set({ paper })} />
            </div>
          </div>
        </Panel>
      </div>
      <Panel className="xl:sticky xl:top-4">
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} onClick={() => frame.current?.print(fileBase)}><Printer aria-hidden="true" />Save as PDF</button>
        </PanelHeader>
        <PrintFrame ref={frame} html={html} title={`${preset.title} preview`} className="block h-[clamp(28rem,80svh,62rem)] w-full bg-stage" />
      </Panel>
    </div>
  </div>;
}
