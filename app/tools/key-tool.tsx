"use client";

import { useState } from "react";
import { Download, KeyRound, LoaderCircle, ShieldAlert } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { sshEd25519Private, sshEd25519Public, sshFingerprint, sshRsaPublic, toPem } from "@/lib/dev/crypto";
import { Alert, Field, Panel, PanelHeader, Segmented, button, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";
import { downloadText } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "key-generator" }>["slug"];
type Output = { label: string; file: string; text: string; secret?: boolean };
type Algorithm = "rsa-2048" | "rsa-3072" | "rsa-4096" | "ed25519" | "p256" | "p384" | "p521";

const algorithms: Record<Slug, [Algorithm, string][]> = {
  "rsa-key-generator": [["rsa-2048", "2048-bit"], ["rsa-3072", "3072-bit"], ["rsa-4096", "4096-bit"]],
  "ssh-key-generator": [["ed25519", "Ed25519 (recommended)"], ["rsa-4096", "RSA 4096"]],
  "key-pair-generator": [["p256", "ECDSA P-256"], ["p384", "ECDSA P-384"], ["p521", "ECDSA P-521"], ["ed25519", "Ed25519"], ["rsa-2048", "RSA 2048"]],
};

async function generate(slug: Slug, algorithm: Algorithm, usage: "sign" | "encrypt", comment: string, jwk: boolean): Promise<Output[]> {
  const subtle = crypto.subtle;
  const rsa = algorithm.startsWith("rsa-");
  const params: RsaHashedKeyGenParams | EcKeyGenParams | Algorithm2 = rsa
    ? { name: usage === "encrypt" ? "RSA-OAEP" : "RSASSA-PKCS1-v1_5", modulusLength: Number(algorithm.slice(4)), publicExponent: Uint8Array.of(1, 0, 1), hash: "SHA-256" }
    : algorithm === "ed25519" ? { name: "Ed25519" } : { name: "ECDSA", namedCurve: { p256: "P-256", p384: "P-384", p521: "P-521" }[algorithm as "p256"] };
  const uses: KeyUsage[] = rsa && usage === "encrypt" ? ["encrypt", "decrypt"] : ["sign", "verify"];
  let pair: CryptoKeyPair;
  try { pair = await subtle.generateKey(params as AlgorithmIdentifier, true, uses) as CryptoKeyPair; }
  catch { throw new Error(algorithm === "ed25519" ? "This browser can’t create Ed25519 keys yet. Update it, or choose RSA." : "The key could not be created in this browser."); }
  const pkcs8 = await subtle.exportKey("pkcs8", pair.privateKey), spki = await subtle.exportKey("spki", pair.publicKey);
  const base = algorithm === "ed25519" ? "id_ed25519" : rsa ? "id_rsa" : "key";
  if (slug === "ssh-key-generator") {
    const publicLine = algorithm === "ed25519" ? sshEd25519Public(new Uint8Array(await subtle.exportKey("raw", pair.publicKey)), comment) : sshRsaPublic(await subtle.exportKey("jwk", pair.publicKey), comment);
    const privateText = algorithm === "ed25519" ? sshEd25519Private(new Uint8Array(await subtle.exportKey("raw", pair.publicKey)), new Uint8Array(pkcs8).slice(-32), comment) : toPem(pkcs8, "PRIVATE KEY");
    return [
      { label: "Public key (add to authorized_keys or GitHub)", file: base + ".pub", text: publicLine + "\n" },
      { label: "Private key (keep secret)", file: base, text: privateText, secret: true },
      { label: "Fingerprint", file: base + ".fingerprint.txt", text: await sshFingerprint(publicLine) },
    ];
  }
  const out: Output[] = [
    { label: "Public key (SPKI PEM)", file: base + "-public.pem", text: toPem(spki, "PUBLIC KEY") },
    { label: "Private key (PKCS#8 PEM, keep secret)", file: base + "-private.pem", text: toPem(pkcs8, "PRIVATE KEY"), secret: true },
  ];
  if (jwk) {
    out.push({ label: "Public key (JWK)", file: base + "-public.jwk.json", text: JSON.stringify(await subtle.exportKey("jwk", pair.publicKey), null, 2) });
    out.push({ label: "Private key (JWK, keep secret)", file: base + "-private.jwk.json", text: JSON.stringify(await subtle.exportKey("jwk", pair.privateKey), null, 2), secret: true });
  }
  return out;
}
type Algorithm2 = { name: string };

export function KeyTool({ tool }: { tool: Extract<Tool, { kind: "key-generator" }> }) {
  const slug = tool.slug as Slug;
  const [algorithm, setAlgorithm] = useState<Algorithm>(algorithms[slug][0][0]);
  const [usage, setUsage] = useState<"sign" | "encrypt">("sign");
  const [comment, setComment] = useState("");
  const [jwk, setJwk] = useState(false);
  const [outputs, setOutputs] = useState<Output[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true); setError("");
    try { setOutputs(await generate(slug, algorithm, usage, comment.trim(), jwk)); }
    catch (cause) { setOutputs([]); setError(cause instanceof Error ? cause.message : "The key could not be created."); }
    finally { setBusy(false); }
  };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[21rem_minmax(0,1fr)] lg:items-start">
    <Panel>
      <PanelHeader title="Key" />
      <div className="grid gap-4 p-4">
        <Field label="Type"><select value={algorithm} onChange={(event) => setAlgorithm(event.target.value as Algorithm)}>{algorithms[slug].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
        {slug === "rsa-key-generator" && <Segmented label="Use for" value={usage} options={[["sign", "Signing (RS256)"], ["encrypt", "Encryption (OAEP)"]]} onChange={setUsage} />}
        {slug === "ssh-key-generator" && <Field label="Comment" hint="Usually you@computer. It helps you recognize the key later."><input type="text" value={comment} placeholder="ana@laptop" onChange={(event) => setComment(event.target.value)} /></Field>}
        {slug !== "ssh-key-generator" && <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={jwk} onChange={(event) => setJwk(event.target.checked)} />Also show as JWK (JSON)</label>}
        <button type="button" className={button("primary")} disabled={busy} onClick={() => { void run(); }}>{busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}{busy ? "Generating…" : outputs.length ? "Generate a new key" : "Generate key"}</button>
        {algorithm === "rsa-4096" && <p className={subtle}>4096-bit keys can take a few seconds.</p>}
        {slug === "ssh-key-generator" && algorithm === "ed25519" && <p className={subtle}>The private key is not passphrase-protected. Add one with <code>ssh-keygen -p -f id_ed25519</code> after saving.</p>}
        <p className={subtle + " flex gap-2"}><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />Keys are created by your browser’s Web Crypto and never leave this device.</p>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
    <div className="grid min-w-0 gap-3">
      {!outputs.length && <Panel><p className="p-6 text-center text-sm text-muted">Choose a type and select <strong>Generate key</strong>.</p></Panel>}
      {outputs.map((output) => <Panel key={output.file}>
        <PanelHeader title={output.label}>
          <CopyButton text={output.text} />
          <button type="button" className={button("secondary")} onClick={() => downloadText(output.text, "text/plain", output.file)}><Download aria-hidden="true" />{output.file}</button>
        </PanelHeader>
        <pre {...scrollRegion("Key")} className="max-h-72 overflow-auto p-4 font-mono text-xs leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">{output.text}</pre>
      </Panel>)}
    </div>
  </div>;
}
