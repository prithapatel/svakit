"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert } from "lucide-react";
import type { Tool } from "@/lib/tools";
import {
  crackTime, encodeBytes, passphrase, passphraseBits, password, passwordBits, pin, randomKey, strengthLabel, weakPin, wordCount,
  type KeyEncoding, type PassphraseOptions, type PasswordOptions,
} from "@/lib/security/generate";
import { inspectToken, type TokenReport } from "@/lib/security/token";
import { signJwt, verifyJwt } from "@/lib/dev/crypto";
import { Alert, Field, Panel, PanelHeader, RangeField, Segmented, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton, editorClasses } from "./common";

/** The bytes behind a generated key, so it can be shown in every encoding. */
function decodeKey(value: string, encoding: KeyEncoding) {
  if (encoding === "hex" || encoding === "HEX") return Uint8Array.from(value.match(/../g) ?? [], (h) => parseInt(h, 16));
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

type Slug = "password-generator" | "passphrase-generator" | "pin-generator" | "random-hex" | "random-base64";

export function SecurityGenTool({ tool }: { tool: Tool }) {
  const slug = tool.slug as Slug;
  const [pw, setPw] = useState<PasswordOptions>({ length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: false });
  const [pp, setPp] = useState<PassphraseOptions>({ words: 5, separator: "-", capitalize: true, number: true });
  const [pinOpt, setPinOpt] = useState({ length: 6, avoidWeak: true });
  const [key, setKey] = useState({ bytes: slug === "random-hex" ? 16 : 32, encoding: (slug === "random-hex" ? "hex" : "base64") as KeyEncoding });
  const [count, setCount] = useState(5);
  const make = (): { values: string[]; bits: number; error: string } => {
    try {
      if (slug === "password-generator") return { values: Array.from({ length: count }, () => password(pw)), bits: passwordBits(pw), error: "" };
      if (slug === "passphrase-generator") return { values: Array.from({ length: count }, () => passphrase(pp)), bits: passphraseBits(pp), error: "" };
      if (slug === "pin-generator") return { values: Array.from({ length: count }, () => pin(pinOpt.length, pinOpt.avoidWeak)), bits: pinOpt.length * Math.log2(10), error: "" };
      return { values: Array.from({ length: count }, () => randomKey(key.bytes, key.encoding)), bits: key.bytes * 8, error: "" };
    } catch (cause) { return { values: [], bits: 0, error: cause instanceof Error ? cause.message : "Couldn’t generate." }; }
  };
  // Regenerate whenever a setting changes or "New" is pressed.
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState(make);
  const [last, setLast] = useState({ pw, pp, pinOpt, key, count, seed });
  if (last.pw !== pw || last.pp !== pp || last.pinOpt !== pinOpt || last.key !== key || last.count !== count || last.seed !== seed) { setLast({ pw, pp, pinOpt, key, count, seed }); setResult(make()); }
  const [main, ...more] = result.values;
  const online = slug === "pin-generator";
  // Offline: 10 billion guesses a second (a GPU against a fast hash). Online: 10 a second (a rate-limited login).
  const time = crackTime(result.bits, online ? 10 : 1e10);
  const keyBytes = slug === "random-base64" && main ? decodeKey(main, key.encoding) : null;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <div className="grid gap-3 p-4 sm:p-6">
          <output aria-live="polite" className={cx("block rounded-xl bg-surface-2 p-4 font-mono [overflow-wrap:anywhere]", slug === "pin-generator" ? "text-center text-4xl tracking-[0.3em]" : "text-xl sm:text-2xl")}>{main ?? "—"}</output>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={main ?? null} />
            <button type="button" className={button("ghost")} onClick={() => setSeed(seed + 1)}><RefreshCw aria-hidden="true" />New</button>
            <p className="ml-auto text-sm"><strong>{strengthLabel(result.bits)}</strong> · {Math.round(result.bits)} bits · <span className="text-muted">{online ? `${time} to guess at 10 tries a second` : `${time} to crack offline`}</span></p>
          </div>
          {result.error && <Alert>{result.error}</Alert>}
          {online && <p className={subtle}>PINs are short, so they’re only safe where wrong guesses are limited, like a phone or bank card that locks after a few tries.</p>}
        </div>
      </Panel>
      {keyBytes && <Panel>
        <PanelHeader title="The same key, other encodings" />
        <dl className="grid gap-2 p-4 text-sm">{(["hex", "base64", "base64url"] as KeyEncoding[]).map((enc) => { const v = encodeBytes(keyBytes, enc); return <div key={enc} className="grid gap-0.5"><dt className="text-muted">{enc === "hex" ? "Hex" : enc === "base64" ? "Base64" : "Base64url (no padding)"}</dt><dd className="flex items-center gap-2"><code className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{v}</code><CopyButton text={v} label="" ariaLabel={"Copy " + enc} /></dd></div>; })}</dl>
      </Panel>}
      {more.length > 0 && <Panel>
        <PanelHeader title="More"><CopyButton text={result.values.join("\n")} label="Copy all" /></PanelHeader>
        <ul className="divide-y divide-line">{more.map((v, i) => <li key={i} className="flex items-center gap-2 px-4 py-1"><code className="min-w-0 flex-1 font-mono text-sm [overflow-wrap:anywhere]">{v}</code><CopyButton text={v} label="" ariaLabel={`Copy value ${i + 2}`} /></li>)}</ul>
      </Panel>}
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title="Options" />
      <div className="grid gap-3 p-4">
        {slug === "password-generator" && <>
          <RangeField label="Length" value={pw.length} min={6} max={64} unit="" onChange={(length) => setPw({ ...pw, length })} />
          {([["lower", "Lowercase a–z"], ["upper", "Uppercase A–Z"], ["digits", "Digits 0–9"], ["symbols", "Symbols !@#"], ["avoidAmbiguous", "Avoid look-alikes (I l 1 O 0 o)"]] as const).map(([k, label]) => <label key={k} className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={pw[k]} onChange={(event) => setPw({ ...pw, [k]: event.target.checked })} />{label}</label>)}
          <p className={subtle}>Every kind you tick appears at least once. Use a password manager to remember long random passwords.</p>
        </>}
        {slug === "passphrase-generator" && <>
          <RangeField label="Words" value={pp.words} min={3} max={12} unit="" onChange={(words) => setPp({ ...pp, words })} />
          <Field label="Between words"><select value={pp.separator} onChange={(event) => setPp({ ...pp, separator: event.target.value })}><option value="-">Hyphen (-)</option><option value=" ">Space</option><option value=".">Dot (.)</option><option value="_">Underscore (_)</option><option value="">Nothing</option></select></Field>
          <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={pp.capitalize} onChange={(event) => setPp({ ...pp, capitalize: event.target.checked })} />Capitalize words</label>
          <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={pp.number} onChange={(event) => setPp({ ...pp, number: event.target.checked })} />Add a digit</label>
          <p className={subtle}>Words come from the EFF short word list ({wordCount.toLocaleString()} short, distinct words, {Math.log2(wordCount).toFixed(1)} bits each). Five words is a good everyday choice; six or more for a master password.</p>
        </>}
        {slug === "pin-generator" && <>
          <Segmented label="Digits" value={String(pinOpt.length)} options={[["4", "4"], ["6", "6"], ["8", "8"], ["10", "10"]]} onChange={(v) => setPinOpt({ ...pinOpt, length: Number(v) })} />
          <label className="flex min-h-10 items-start gap-2 text-sm font-semibold"><input type="checkbox" className="mt-0.5" checked={pinOpt.avoidWeak} onChange={(event) => setPinOpt({ ...pinOpt, avoidWeak: event.target.checked })} /><span>Avoid easy guesses<span className="block font-normal text-muted">No repeats (1111), runs (1234), pairs (1212), years (1990), or common PINs.</span></span></label>
          {main && weakPin(main) && <p className="text-sm text-amber-700 dark:text-amber-400">This PIN is easy to guess.</p>}
        </>}
        {(slug === "random-hex" || slug === "random-base64") && <>
          <Field label="Size"><select value={key.bytes} onChange={(event) => setKey({ ...key, bytes: Number(event.target.value) })}>{[8, 16, 24, 32, 48, 64].map((b) => <option key={b} value={b}>{b} bytes · {b * 8}-bit</option>)}</select></Field>
          <Segmented label="Encoding" value={key.encoding} options={slug === "random-hex" ? [["hex", "lowercase"], ["HEX", "UPPERCASE"]] : [["base64", "Base64"], ["base64url", "Base64url"], ["hex", "Hex"]]} onChange={(encoding) => setKey({ ...key, encoding })} />
          <p className={subtle}>{slug === "random-base64" ? "For HMAC and JWT secrets, session keys, and API tokens; 32 bytes (256-bit) is the usual choice." : "16 bytes (128-bit) is plenty for IDs and nonces; use 32 for secret keys."}</p>
        </>}
        <RangeField label="How many" value={count} min={1} max={50} unit="" onChange={setCount} />
        <p className={subtle}>Made on this device with the browser’s secure random generator. Nothing is stored or sent.</p>
      </div>
    </Panel>
  </div>;
}

// ---------------- Token inspector ----------------
const sampleSecret = "correct-horse-battery-staple";

export function TokenTool() {
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [verdict, setVerdict] = useState<{ token: string; secret: string; ok: boolean | null; error: string } | null>(null);
  let report: TokenReport | null = null, error = "";
  try { report = token.trim() ? inspectToken(token) : null; } catch (cause) { error = cause instanceof Error ? cause.message : "This token couldn’t be read."; }
  const verify = async () => {
    try { setVerdict({ token, secret, ok: await verifyJwt(token, secret), error: "" }); }
    catch (cause) { setVerdict({ token, secret, ok: null, error: cause instanceof Error ? cause.message : "Couldn’t verify." }); }
  };
  const v = verdict && verdict.token === token && verdict.secret === secret ? verdict : null;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <Panel>
        <PanelHeader as="div" title={<label htmlFor="token-input">Token, key, or secret</label>}>
          <button type="button" className={linkButton} onClick={() => { const now = Math.floor(Date.now() / 1000); void signJwt({ sub: "1234567890", name: "Alex Morgan", role: "admin", iat: now - 3600, exp: now + 3600 * 24 * 90 }, "HS256", sampleSecret).then((t) => { setToken(t); setSecret(""); }); }}>JWT sample</button>
          <button type="button" className={linkButton} onClick={() => setToken("ghp_" + "Ab3x".repeat(9))}>Leaked-key sample</button>
          <button type="button" className={linkButton} disabled={!token} onClick={() => setToken("")}>Clear</button>
        </PanelHeader>
        <textarea id="token-input" value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste a JWT (eyJ…), an API key, or any secret. It never leaves this page." spellCheck={false} className={cx(editorClasses({ height: "h-[clamp(8rem,22svh,14rem)]", font: "font-mono text-xs" }), "[overflow-wrap:anywhere]")} />
      </Panel>
      <p className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm"><span><strong>Decoding isn’t verifying.</strong> Anyone can create a token with any claims; only trust one after its signature checks out with the right key. Nothing you paste here is sent anywhere.</span></p>
      {error && <Alert>{error}</Alert>}
      {report?.type === "jwt" && <Panel>
        <PanelHeader title="Check the signature" />
        <div className="grid gap-3 p-4">
          <Field label={report.algorithm.startsWith("HS") ? "Shared secret" : "Public key (PEM)"} hint={report.jwt.payload.name === "Alex Morgan" ? `The sample was signed with “${sampleSecret}”.` : undefined}><textarea rows={report.algorithm.startsWith("HS") ? 1 : 4} value={secret} onChange={(event) => setSecret(event.target.value)} spellCheck={false} className="w-full font-mono text-xs" /></Field>
          <button type="button" className={button("secondary", "w-fit")} disabled={!secret} onClick={() => { void verify(); }}>Verify {report.algorithm}</button>
          {v && (v.error ? <Alert>{v.error}</Alert> : v.ok ? <Alert tone="success"><span className="inline-flex items-center gap-2"><CheckCircle2 className="size-4 text-success" aria-hidden="true" />The signature is valid for this key.</span></Alert> : <Alert>The signature does <strong>not</strong> match this key. The token was changed or signed with a different key.</Alert>)}
        </div>
      </Panel>}
    </div>
    <div className="grid min-w-0 gap-3">
      {!report && !error && <Panel><p className={subtle + " p-5"}>Paste something to see what it is: a JWT is decoded with its times explained, known API keys (GitHub, Stripe, AWS, Google, Slack, OpenAI, and more) are named with where to revoke them, and anything else is checked for encoding and randomness.</p></Panel>}
      {report && report.warnings.map((w) => <Alert key={w}><span className="inline-flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{w}</span></Alert>)}
      {report?.type === "jwt" && <>
        <Panel><PanelHeader title={`JWT · ${report.algorithm}`} />
          <dl className="grid gap-1 p-4 text-sm">{report.times.length ? report.times.map((t) => <div key={t.claim} className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted">{t.label} <code className="text-xs">{t.claim}</code></dt><dd className={cx(t.problem && "font-semibold text-danger")}>{t.date.toLocaleString()} · {t.relative}{t.problem ? ` · ${t.problem}` : ""}</dd></div>) : <p className="text-muted">No time claims.</p>}</dl>
        </Panel>
        {[["Header", report.jwt.header], ["Payload", report.jwt.payload]].map(([title, data]) => <Panel key={title as string}><PanelHeader title={title as string}><CopyButton text={JSON.stringify(data, null, 2)} /></PanelHeader><pre {...scrollRegion("Decoded token")} className="overflow-auto p-4 font-mono text-xs leading-relaxed">{JSON.stringify(data, null, 2)}</pre></Panel>)}
      </>}
      {report?.type === "jwe" && <Panel><PanelHeader title="Encrypted JWT (JWE)" /><pre {...scrollRegion("Token parts")} className="overflow-auto p-4 font-mono text-xs">{JSON.stringify(report.header, null, 2)}</pre></Panel>}
      {report?.type === "key" && <Panel>
        <PanelHeader title={report.key.provider ? `${report.key.provider} · ${report.key.kind}` : report.key.kind} />
        <div className="grid gap-2 p-4 text-sm">
          <p className={cx("flex items-center gap-2 font-semibold", report.key.secret ? "text-danger" : "text-success")}>{report.key.secret ? <ShieldAlert className="size-4" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}{report.key.secret ? "This is a secret. Treat it like a password." : "This isn’t secret on its own."}</p>
          {report.key.revoke && <p><span className="text-muted">Revoke it at:</span> {report.key.revoke}</p>}
        </div>
      </Panel>}
      {report?.type === "encoded" && <Panel>
        <PanelHeader title={`${report.encoding} · ${report.bytes.toLocaleString()} bytes`} />
        <div className="grid gap-2 p-4 text-sm">
          {report.decodedText ? <><p className="text-muted">It decodes to readable text, so it’s encoded, not encrypted:</p><pre {...scrollRegion("Decoded value")} className="max-h-48 overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{report.decodedText}</pre></>
            : <p>Random-looking binary data: up to <strong>{report.entropyBits} bits</strong> of entropy ({strengthLabel(report.entropyBits).toLowerCase()} as a secret, if it was generated randomly).</p>}
        </div>
      </Panel>}
      {report?.type === "unknown" && <Panel><PanelHeader title="Unrecognized format" /><p className="p-4 text-sm">Not a known token or key format. If it’s a random secret, it carries at most about <strong>{report.entropyBits} bits</strong> ({strengthLabel(report.entropyBits).toLowerCase()}).</p></Panel>}
    </div>
  </div>;
}
