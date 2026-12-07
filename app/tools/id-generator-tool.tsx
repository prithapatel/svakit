"use client";

import { useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { alphabetFor, collisionSafeLength, encodeBytes, entropyBits, nanoAlphabet, nanoid, randomBytes, randomFrom, strengthLabel, uuidV4, uuidV7 } from "@/lib/dev/crypto";
import { Alert, button, cx, Field, Panel, PanelHeader, RangeField, Segmented, subtle } from "../ui";
import { CopyButton } from "./common";
import { downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "id-generator" }>["slug"];
type Settings = {
  count: number; version: "4" | "7" | "nil"; uuidFormat: "standard" | "upper" | "compact" | "braces";
  size: number; alphabet: string; length: number; upper: boolean; lower: boolean; digits: boolean; symbols: boolean; noAmbiguous: boolean; custom: string;
  bytes: number; encoding: "hex" | "base64" | "base64url" | "base32"; prefix: string;
};
const base: Settings = { count: 5, version: "4", uuidFormat: "standard", size: 21, alphabet: nanoAlphabet, length: 20, upper: true, lower: true, digits: true, symbols: false, noAmbiguous: false, custom: "", bytes: 32, encoding: "hex", prefix: "" };
const alphabets: [string, string][] = [[nanoAlphabet, "URL-safe (A–Z a–z 0–9 _ -)"], ["0123456789abcdefghijklmnopqrstuvwxyz", "Lowercase and digits"], ["0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Uppercase and digits"], ["0123456789", "Digits only"], ["0123456789abcdef", "Hex"], ["123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", "No look-alikes (Base58)"]];

function generate(slug: Slug, s: Settings): string[] {
  return Array.from({ length: s.count }, () => {
    switch (slug) {
      case "uuid-generator": {
        const id = s.version === "nil" ? "00000000-0000-0000-0000-000000000000" : s.version === "7" ? uuidV7() : uuidV4();
        return s.uuidFormat === "upper" ? id.toUpperCase() : s.uuidFormat === "compact" ? id.replace(/-/g, "") : s.uuidFormat === "braces" ? `{${id}}` : id;
      }
      case "nanoid-generator": return nanoid(s.size, s.alphabet);
      case "random-string": return randomFrom(alphabetFor(s), s.length);
      default: return s.prefix + encodeBytes(randomBytes(s.bytes), s.encoding);
    }
  });
}

export function IdGeneratorTool({ tool }: { tool: Extract<Tool, { kind: "id-generator" }> }) {
  const slug = tool.slug as Slug;
  const [s, setS] = useState<Settings>({ ...base, count: slug === "secret-generator" ? 1 : 5 });
  const [error, setError] = useState("");
  const [values, setValues] = useState<string[]>(() => { try { return generate(slug, { ...base, count: slug === "secret-generator" ? 1 : 5 }); } catch { return []; } });
  const update = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    setS(next);
    try { setValues(generate(slug, next)); setError(""); } catch (cause) { setValues([]); setError(cause instanceof Error ? cause.message : "Could not generate."); }
  };
  const output = values.join("\n");
  const alphabet = slug === "random-string" ? alphabetFor(s) : slug === "nanoid-generator" ? s.alphabet : "";
  const bits = slug === "secret-generator" ? s.bytes * 8 : slug === "uuid-generator" ? (s.version === "4" ? 122 : s.version === "7" ? 74 : 0) : entropyBits(new Set(alphabet).size, slug === "random-string" ? s.length : s.size);

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Options" />
      <div className="grid gap-4 p-4">
        {slug === "uuid-generator" && <>
          <Segmented label="Version" value={s.version} options={[["4", "v4 random"], ["7", "v7 sorted"], ["nil", "Nil"]]} onChange={(version) => update({ version })} />
          <p className={subtle + " -mt-2"}>{s.version === "7" ? "v7 starts with a timestamp, so IDs sort by creation time. Good for database keys." : s.version === "4" ? "v4 is fully random. The most widely supported choice." : "All zeros, used as an empty placeholder."}</p>
          <Field label="Format"><select value={s.uuidFormat} onChange={(event) => update({ uuidFormat: event.target.value as Settings["uuidFormat"] })}><option value="standard">Standard (lowercase)</option><option value="upper">UPPERCASE</option><option value="compact">No hyphens</option><option value="braces">{"{With braces}"}</option></select></Field>
        </>}
        {slug === "nanoid-generator" && <>
          <RangeField label="Length" value={s.size} min={4} max={64} unit="" onChange={(size) => update({ size })} />
          <Field label="Alphabet"><select value={alphabets.some(([value]) => value === s.alphabet) ? s.alphabet : ""} onChange={(event) => update({ alphabet: event.target.value })}>{alphabets.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></Field>
          <p className={subtle}>About {collisionSafeLength(new Set(s.alphabet).size, 1_000_000)} characters keep a 1% collision risk across a million IDs; at {s.size} you can make about {Math.floor(Math.sqrt(2 * 0.01 * new Set(s.alphabet).size ** s.size)).toLocaleString("en", { notation: "compact" })} IDs at that risk.</p>
        </>}
        {slug === "random-string" && <>
          <RangeField label="Length" value={s.length} min={4} max={128} unit="" onChange={(length) => update({ length })} />
          <div className="grid grid-cols-2 gap-x-4">{(["upper", "lower", "digits", "symbols"] as const).map((key) => <label key={key} className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s[key]} disabled={Boolean(s.custom)} onChange={(event) => update({ [key]: event.target.checked })} />{{ upper: "A–Z", lower: "a–z", digits: "0–9", symbols: "Symbols !@#" }[key]}</label>)}</div>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={s.noAmbiguous} onChange={(event) => update({ noAmbiguous: event.target.checked })} />Avoid look-alikes (O 0 I l 1 |)</label>
          <Field label="Or use only these characters"><input type="text" value={s.custom} placeholder="e.g. ABCDEF123456" onChange={(event) => update({ custom: event.target.value })} className="font-mono" /></Field>
        </>}
        {slug === "secret-generator" && <>
          <Segmented label="Strength" value={String(s.bytes)} options={[["16", "128-bit"], ["32", "256-bit"], ["64", "512-bit"]]} onChange={(value) => update({ bytes: Number(value) })} />
          <Field label="Encoding"><select value={s.encoding} onChange={(event) => update({ encoding: event.target.value as Settings["encoding"] })}><option value="hex">Hex</option><option value="base64">Base64</option><option value="base64url">Base64url (URL-safe)</option><option value="base32">Base32</option></select></Field>
          <Field label="Prefix (optional)" hint="Prefixes like sk_live_ make leaked keys easy to spot."><input type="text" value={s.prefix} placeholder="sk_live_" onChange={(event) => update({ prefix: event.target.value })} className="font-mono" /></Field>
          <p className={subtle}>256-bit is right for JWT HS256 secrets, session keys, and API tokens.</p>
        </>}
        <RangeField label="How many" value={s.count} min={1} max={slug === "secret-generator" ? 20 : 500} unit="" onChange={(count) => update({ count })} />
        {bits > 0 && <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm"><strong>{Math.round(bits)} bits</strong> of randomness each · <span className={cx(bits < 64 && "text-danger")}>{strengthLabel(bits)}</span></p>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={values.length + (values.length === 1 ? " value" : " values")}>
        <button type="button" className={button("secondary")} onClick={() => update({})}><RefreshCw aria-hidden="true" />Generate</button>
        <CopyButton text={output || null} label="Copy all" />
        <button type="button" className={button("primary")} disabled={!output} onClick={() => downloadText(output + "\n", "text/plain", slug.replace("-generator", "") + "s.txt")}><Download aria-hidden="true" />Download</button>
      </PanelHeader>
      <ol className="max-h-[70svh] divide-y divide-line overflow-y-auto">
        {values.map((value, index) => <li key={index} className="flex items-center gap-2 px-4 py-1.5">
          <code className="min-w-0 flex-1 font-mono text-[0.9rem] [overflow-wrap:anywhere] select-all">{value}</code>
          <CopyButton text={value} label="" ariaLabel={"Copy value " + (index + 1)} />
        </li>)}
      </ol>
      <p className={subtle + " border-t border-line px-4 py-2"}>Made with your browser’s secure random generator (crypto.getRandomValues). Nothing is sent anywhere.</p>
    </Panel>
  </div>;
}
