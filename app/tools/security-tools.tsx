"use client";

import { useEffect, useMemo, useState } from "react";
import { describeJsonIssue } from "@/lib/json-issue";
import { qrMatrix, qrSvg } from "@/lib/utilities/codes";
import { CheckCircle2, FileUp, LoaderCircle, RefreshCw, XCircle } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { base32ToBytes, digest, encodeBytes, hashNames, otpauthUri, parseOtpauth, randomBytes, signJwt, totp, verifyJwt } from "@/lib/dev/crypto";
import type { HashName, JwtAlg } from "@/lib/dev/crypto";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { CopyButton } from "./common";
import { FileDrop, useFileIntake } from "./file-intake";

// ---------- JWT generator / signer ----------

const now = () => Math.floor(Date.now() / 1000);
export function JwtSignTool() {
  const [alg, setAlg] = useState<JwtAlg>("HS256");
  const [secret, setSecret] = useState(() => encodeBytes(randomBytes(32), "base64url"));
  const [payload, setPayload] = useState(() => JSON.stringify({ sub: "user_123", name: "Ana Dev", role: "admin", iat: now(), exp: now() + 3600 }, null, 2));
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [check, setCheck] = useState({ token: "", key: "", result: null as boolean | null, error: "" });
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      let claims: Record<string, unknown>;
      try { claims = JSON.parse(payload); }
      catch {
        // Point at the problem like the JSON formatter does (line, column, and a hint).
        const issue = describeJsonIssue(payload);
        setToken(""); setError("Payload: " + (issue ? (issue.line ? `line ${issue.line}, column ${issue.column}. ` : "") + issue.message : "this isn’t valid JSON."));
        return;
      }
      if (!claims || typeof claims !== "object" || Array.isArray(claims)) { setToken(""); setError("The payload must be a JSON object, like {\"sub\": \"123\"}."); return; }
      if (!secret.trim()) { setToken(""); setError(alg.startsWith("HS") ? "Enter a secret." : "Paste a private key."); return; }
      void signJwt(claims, alg, secret).then((value) => { if (current) { setToken(value); setError(""); } }).catch((cause: unknown) => { if (current) { setToken(""); setError(cause instanceof Error ? cause.message : "Could not sign."); } });
    }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [alg, secret, payload]);
  const verify = async () => {
    try { setCheck({ ...check, result: await verifyJwt(check.token, check.key), error: "" }); }
    catch (cause) { setCheck({ ...check, result: null, error: cause instanceof Error ? cause.message : "Could not verify." }); }
  };
  const addClaim = (key: string, value: number) => { try { setPayload(JSON.stringify({ ...JSON.parse(payload), [key]: value }, null, 2)); } catch { /* invalid JSON is shown already */ } };
  const [header, body, signature] = token.split(".");

  return <div className="grid gap-3">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
      <Panel>
        <PanelHeader title="Sign" />
        <div className="grid gap-4 p-4">
          <Segmented label="Algorithm" value={alg} options={[["HS256", "HS256"], ["HS384", "HS384"], ["HS512", "HS512"], ["RS256", "RS256"], ["ES256", "ES256"]]} onChange={(value) => { setAlg(value); if (value.startsWith("HS") !== alg.startsWith("HS")) setSecret(value.startsWith("HS") ? encodeBytes(randomBytes(32), "base64url") : ""); }} />
          {alg.startsWith("HS") ? <Field label="Secret" hint="Use at least 32 random characters. Generate one with the Secret Key Generator.">
            <div className="flex gap-2"><input type="text" value={secret} onChange={(event) => setSecret(event.target.value)} className="font-mono" /><button type="button" className={button("secondary", "shrink-0")} aria-label="New random secret" onClick={() => setSecret(encodeBytes(randomBytes(32), "base64url"))}><RefreshCw aria-hidden="true" /></button></div>
          </Field> : <Field label="Private key (PKCS#8 PEM)" hint={`Create one with the Key Pair Generator (${alg === "RS256" ? "RSA" : "ECDSA P-256"}).`}><textarea rows={5} value={secret} onChange={(event) => setSecret(event.target.value)} placeholder="-----BEGIN PRIVATE KEY-----" className="font-mono text-xs" /></Field>}
          <Field label="Payload (JSON)"><textarea rows={9} value={payload} onChange={(event) => setPayload(event.target.value)} className="font-mono text-sm" spellCheck={false} /></Field>
          <div className="flex flex-wrap gap-1.5 text-sm">Set:
            <button type="button" className={linkButton} onClick={() => addClaim("iat", now())}>iat = now</button>
            <button type="button" className={linkButton} onClick={() => addClaim("exp", now() + 3600)}>exp = 1 hour</button>
            <button type="button" className={linkButton} onClick={() => addClaim("exp", now() + 86400)}>exp = 1 day</button>
            <button type="button" className={linkButton} onClick={() => addClaim("nbf", now())}>nbf = now</button>
          </div>
          {error && <Alert>{error}</Alert>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Token"><CopyButton text={token || null} /></PanelHeader>
        <p className="min-h-32 p-4 font-mono text-sm [overflow-wrap:anywhere]" aria-live="polite">{token ? <><span className="text-rose-700 dark:text-rose-300">{header}</span>.<span className="text-violet-700 dark:text-violet-300">{body}</span>.<span className="text-sky-700 dark:text-sky-300">{signature}</span></> : <span className="text-muted">The signed token appears here.</span>}</p>
        <p className={subtle + " border-t border-line px-4 py-2"}>Colors: header, payload, signature. Signed in your browser; the secret never leaves this page.</p>
      </Panel>
    </div>
    <Panel>
      <PanelHeader title="Verify a token" />
      <div className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
        <Field label="Token"><textarea rows={3} value={check.token} onChange={(event) => setCheck({ ...check, token: event.target.value, result: null })} className="font-mono text-xs" /></Field>
        <Field label="Secret or public key (PEM)"><textarea rows={3} value={check.key} onChange={(event) => setCheck({ ...check, key: event.target.value, result: null })} className="font-mono text-xs" /></Field>
        <button type="button" className={button("secondary")} disabled={!check.token || !check.key} onClick={() => { void verify(); }}>Verify</button>
        {check.result !== null && <p role="status" className={cx("flex items-center gap-2 text-sm font-semibold md:col-span-3", check.result ? "text-success" : "text-danger")}>{check.result ? <><CheckCircle2 className="size-5" aria-hidden="true" />Signature is valid.</> : <><XCircle className="size-5" aria-hidden="true" />Signature does not match this key.</>}</p>}
        {check.error && <Alert className="md:col-span-3">{check.error}</Alert>}
      </div>
    </Panel>
  </div>;
}

// ---------- TOTP ----------

export function TotpTool() {
  const [secret, setSecret] = useState("JBSWY3DPEHPK3PXP");
  const [digits, setDigits] = useState(6);
  const [period, setPeriod] = useState(30);
  const [issuer, setIssuer] = useState("My App");
  const [account, setAccount] = useState("ana@example.com");
  const [clock, setClock] = useState(() => Date.now());
  const [result, setResult] = useState<{ previous: string; current: string; next: string; key: string } | null>(null);
  const [linkError, setLinkError] = useState("");
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 250); return () => clearInterval(timer); }, []);
  const step = Math.floor(clock / 1000 / period);
  // The secret is checked while rendering; only the (async) codes live in state.
  const parsed = useMemo(() => {
    try { const key = base32ToBytes(secret); return key.length ? { key, error: "" } : { key: null, error: "Enter a secret." }; }
    catch (cause) { return { key: null, error: cause instanceof Error ? cause.message : "Invalid secret." }; }
  }, [secret]);
  const resultKey = `${secret}|${digits}|${period}|${step}`;
  useEffect(() => {
    const key = parsed.key;
    if (!key) return;
    let current = true;
    const at = (offset: number) => totp(key, (step + offset) * period * 1000, period, digits);
    void Promise.all([at(-1), at(0), at(1)]).then(([previous, now, next]) => { if (current) setResult({ previous, current: now, next, key: resultKey }); });
    return () => { current = false; };
  }, [parsed, digits, period, step, resultKey]);
  const codes = parsed.key && result ? result : null;
  const error = parsed.error || linkError;
  const left = period - Math.floor((clock / 1000) % period);
  const uri = otpauthUri({ secret: secret.replace(/\s/g, "").toUpperCase(), issuer, account, digits, period });
  const group = (code: string) => code.length === 6 ? code.slice(0, 3) + " " + code.slice(3) : code.length === 8 ? code.slice(0, 4) + " " + code.slice(4) : code;
  const paste = (value: string) => {
    if (value.trim().startsWith("otpauth://")) {
      try { const link = parseOtpauth(value); setSecret(link.secret); setDigits(link.digits); setPeriod(link.period); setIssuer(link.issuer); setAccount(link.account); setLinkError(""); return; } catch (cause) { setLinkError(cause instanceof Error ? cause.message : "Invalid link."); return; }
    }
    setLinkError("");
    setSecret(value);
  };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Secret" />
      <div className="grid gap-4 p-4">
        <Field label="Base32 secret or otpauth:// link" hint="The setup key shown next to a 2FA QR code.">
          <div className="flex gap-2"><input type="text" value={secret} onChange={(event) => paste(event.target.value)} className="font-mono uppercase" spellCheck={false} /><button type="button" className={button("secondary", "shrink-0")} onClick={() => setSecret(encodeBytes(randomBytes(20), "base32"))}><RefreshCw aria-hidden="true" />New</button></div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Digits"><select value={digits} onChange={(event) => setDigits(Number(event.target.value))}><option value={6}>6</option><option value={8}>8</option></select></Field>
          <Field label="Period"><select value={period} onChange={(event) => setPeriod(Number(event.target.value))}><option value={30}>30 seconds</option><option value={60}>60 seconds</option></select></Field>
          <Field label="Issuer"><input type="text" value={issuer} onChange={(event) => setIssuer(event.target.value)} /></Field>
          <Field label="Account"><input type="text" value={account} onChange={(event) => setAccount(event.target.value)} /></Field>
        </div>
        <Field label="Setup link"><div className="flex items-center gap-1"><input type="text" readOnly value={uri} className="font-mono text-xs" /><CopyButton text={uri} label="" ariaLabel="Copy setup link" /></div></Field>
        {uri && !error && <figure className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG data URL, nothing to optimize */}
          <img alt="QR code for the setup link" width={136} height={136} className="rounded-lg bg-white p-1.5 ring-1 ring-line"
            src={"data:image/svg+xml;utf8," + encodeURIComponent(qrSvg(qrMatrix(uri, "M"), { fg: "#000000", bg: "#ffffff", margin: 1, rounded: false }))} />
          <figcaption className={subtle}>Scan with an authenticator app (Google Authenticator, Authy, 1Password…) to add this account.</figcaption>
        </figure>}
        <p className={subtle}>Use this to test 2FA during development, or to recover codes from a saved secret. Treat secrets like passwords.</p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Current code" />
      <div className="grid justify-items-center gap-4 p-6">
        <p className="font-mono text-5xl font-bold tracking-wider tabular-nums" aria-live="polite">{codes ? group(codes.current) : "––– –––"}</p>
        <div className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Time left" aria-valuemin={0} aria-valuemax={period} aria-valuenow={left}>
          <div className={cx("h-full rounded-full transition-[width] duration-200", left <= 5 ? "bg-danger" : "bg-brand")} style={{ width: (left / period) * 100 + "%" }} />
        </div>
        <p className="text-sm text-muted tabular-nums">Changes in {left} s</p>
        {codes && <CopyButton text={codes.current} />}
        {codes && <dl className="grid w-full max-w-xs grid-cols-2 gap-2 text-center text-sm">
          <div className="rounded-xl bg-surface-2 p-2"><dt className="text-xs text-muted">Previous</dt><dd className="font-mono tabular-nums">{group(codes.previous)}</dd></div>
          <div className="rounded-xl bg-surface-2 p-2"><dt className="text-xs text-muted">Next</dt><dd className="font-mono tabular-nums">{group(codes.next)}</dd></div>
        </dl>}
      </div>
    </Panel>
  </div>;
}

// ---------- File hash ----------

type FileResult = { file: File; hashes: Partial<Record<HashName, string>> };
export function FileHashTool({ tool }: { tool: Tool }) {
  const [results, setResults] = useState<FileResult[]>([]);
  const [compare, setCompare] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intake = useFileIntake({ slug: tool.slug, accept: "*/*", allows: () => true, multiple: true, onFiles: (files) => {
    setBusy(true); setError("");
    void (async () => {
      const added: FileResult[] = [];
      for (const file of files) {
        if (file.size > 1_500_000_000) { setError(`${file.name} is larger than 1.5 GB, which is too big to hash in a browser tab.`); continue; }
        const data = new Uint8Array(await file.arrayBuffer());
        const hashes: FileResult["hashes"] = {};
        for (const name of hashNames) hashes[name] = await digest(name, data);
        added.push({ file, hashes });
      }
      setResults((current) => [...added, ...current]);
      setBusy(false);
    })().catch(() => { setBusy(false); setError("A file could not be read."); });
  } });
  const target = compare.trim().toLowerCase().replace(/^sha\d*[:-]?\s*/i, "");
  const matchFound = useMemo(() => target && results.some((result) => Object.values(result.hashes).includes(target)), [results, target]);
  const formatBytes = (bytes: number) => bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(1) + " MB";

  if (!results.length) return <>
    <FileDrop tool={tool} intake={intake} action="Choose files" title="Drop files to get their checksums" formats="MD5, SHA-1, SHA-256, SHA-384, SHA-512, and CRC32. Compare with a published checksum to confirm a download is intact." />
    {busy && <p role="status" className={subtle + " mt-3 inline-flex items-center gap-2"}><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Hashing…</p>}
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;
  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <Panel>
      <div className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Field label="Compare with a checksum (optional)" hint="Paste the hash published by the download site."><input type="text" value={compare} onChange={(event) => setCompare(event.target.value)} className="font-mono" spellCheck={false} placeholder="e.g. 9f86d081884c7d65…" /></Field>
        <button type="button" className={button("secondary")} onClick={intake.pick} disabled={busy}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <FileUp aria-hidden="true" />}Add files</button>
        {target && <p role="status" className={cx("flex items-center gap-2 text-sm font-semibold sm:col-span-2", matchFound ? "text-success" : "text-danger")}>{matchFound ? <><CheckCircle2 className="size-5" aria-hidden="true" />Match found: the file is identical.</> : <><XCircle className="size-5" aria-hidden="true" />No file has this checksum.</>}</p>}
      </div>
    </Panel>
    {error && <Alert>{error}</Alert>}
    {results.map((result, index) => <Panel key={index}>
      <PanelHeader title={<span className="[overflow-wrap:anywhere]">{result.file.name} <span className="font-normal text-muted">· {formatBytes(result.file.size)}</span></span>} />
      <dl className="divide-y divide-line">
        {hashNames.map((name) => <div key={name} className={cx("grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-2 px-4 py-1.5", target && result.hashes[name] === target && "bg-success-soft")}>
          <dt className="text-sm font-semibold">{name}</dt><dd className="flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{result.hashes[name]}</span><CopyButton text={result.hashes[name] ?? null} label="" ariaLabel={"Copy " + name} /></dd>
        </div>)}
      </dl>
    </Panel>)}
  </div>;
}

