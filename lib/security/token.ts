// Recognizes what a token or secret is: JWTs and JWEs (decoded), well-known API key formats (so leaked
// keys can be spotted and revoked), and generic encodings with an entropy estimate.

import { base64urlDecode, decodeJwt, relative, type DecodedJwt } from "../dev/crypto.ts";

export type KeyKind = { provider: string; kind: string; secret: boolean; revoke?: string };
const keyPatterns: [RegExp, KeyKind][] = [
  [/^gh[pousr]_[A-Za-z0-9]{36,}$/, { provider: "GitHub", kind: "Personal access or app token", secret: true, revoke: "github.com → Settings → Developer settings → Tokens" }],
  [/^github_pat_[A-Za-z0-9_]{60,}$/, { provider: "GitHub", kind: "Fine-grained personal access token", secret: true, revoke: "github.com → Settings → Developer settings → Fine-grained tokens" }],
  [/^glpat-[A-Za-z0-9_-]{20,}$/, { provider: "GitLab", kind: "Personal access token", secret: true }],
  [/^sk_live_[A-Za-z0-9]{20,}$/, { provider: "Stripe", kind: "Live secret key", secret: true, revoke: "Stripe dashboard → Developers → API keys → Roll key" }],
  [/^sk_test_[A-Za-z0-9]{20,}$/, { provider: "Stripe", kind: "Test secret key", secret: true }],
  [/^rk_(live|test)_[A-Za-z0-9]{20,}$/, { provider: "Stripe", kind: "Restricted key", secret: true }],
  [/^pk_(live|test)_[A-Za-z0-9]{20,}$/, { provider: "Stripe", kind: "Publishable key (meant to be public)", secret: false }],
  [/^whsec_[A-Za-z0-9+/=]{20,}$/, { provider: "Stripe", kind: "Webhook signing secret", secret: true }],
  [/^(AKIA|ASIA)[A-Z0-9]{16}$/, { provider: "AWS", kind: "Access key ID (pairs with a secret key)", secret: true, revoke: "AWS IAM → Users → Security credentials → Deactivate" }],
  [/^AIza[0-9A-Za-z_-]{35}$/, { provider: "Google", kind: "API key", secret: true, revoke: "Google Cloud console → APIs & Services → Credentials" }],
  [/^ya29\.[0-9A-Za-z_-]+$/, { provider: "Google", kind: "OAuth access token", secret: true }],
  [/^xox[baprs]-[0-9A-Za-z-]{10,}$/, { provider: "Slack", kind: "Bot or user token", secret: true, revoke: "api.slack.com → Your apps → OAuth & Permissions → Revoke" }],
  [/^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9/]+$/i, { provider: "Slack", kind: "Incoming webhook URL", secret: true }],
  [/^sk-ant-[A-Za-z0-9_-]{20,}$/, { provider: "Anthropic", kind: "API key", secret: true, revoke: "console.anthropic.com → API keys" }],
  [/^sk-(proj-)?[A-Za-z0-9_-]{20,}$/, { provider: "OpenAI", kind: "API key", secret: true, revoke: "platform.openai.com → API keys" }],
  [/^SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/, { provider: "SendGrid", kind: "API key", secret: true }],
  [/^(sq0atp|sq0csp|EAAA)[A-Za-z0-9_-]{20,}$/, { provider: "Square", kind: "Access token", secret: true }],
  [/^shp(at|ca|pa|ss)_[a-fA-F0-9]{32}$/, { provider: "Shopify", kind: "Access token", secret: true }],
  [/^npm_[A-Za-z0-9]{36}$/, { provider: "npm", kind: "Access token", secret: true }],
  [/^dop_v1_[a-f0-9]{64}$/, { provider: "DigitalOcean", kind: "Personal access token", secret: true }],
  [/^[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,38}$/, { provider: "Discord", kind: "Bot token", secret: true }],
  [/^\d{8,10}:[A-Za-z0-9_-]{35}$/, { provider: "Telegram", kind: "Bot token", secret: true }],
  [/^-----BEGIN ((RSA|EC|OPENSSH|DSA|ENCRYPTED) )?PRIVATE KEY-----/, { provider: "", kind: "Private key", secret: true }],
  [/^-----BEGIN (CERTIFICATE|PUBLIC KEY)-----/, { provider: "", kind: "Certificate or public key (not secret)", secret: false }],
  [/^ssh-(rsa|ed25519|dss) [A-Za-z0-9+/=]+/, { provider: "", kind: "SSH public key (not secret)", secret: false }],
  [/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, { provider: "", kind: "UUID (an identifier, usually not a secret)", secret: false }],
];

export type TimeClaim = { claim: string; label: string; date: Date; relative: string; problem?: string };
export type TokenReport =
  | { type: "jwt"; jwt: DecodedJwt; times: TimeClaim[]; warnings: string[]; algorithm: string }
  | { type: "jwe"; header: Record<string, unknown>; warnings: string[] }
  | { type: "key"; key: KeyKind; warnings: string[]; entropyBits: number }
  | { type: "encoded"; encoding: string; bytes: number; entropyBits: number; decodedText: string | null; warnings: string[] }
  | { type: "unknown"; entropyBits: number; warnings: string[] };

const timeLabels: Record<string, string> = { exp: "Expires", nbf: "Not valid before", iat: "Issued", auth_time: "Signed in" };

/** Estimated entropy from the character classes used and the length (an upper bound for random strings). */
function stringEntropy(s: string) {
  const unique = new Set(s).size;
  let pool = 0;
  if (/[a-z]/.test(s)) pool += 26; if (/[A-Z]/.test(s)) pool += 26; if (/\d/.test(s)) pool += 10; if (/[^A-Za-z0-9]/.test(s)) pool += 32;
  if (/^[0-9a-f]+$/i.test(s)) pool = 16;
  return Math.round(Math.min(s.length * Math.log2(Math.max(pool, 2)), s.length * Math.log2(Math.max(unique, 2)) * 1.5));
}

export function inspectToken(input: string, now = Date.now()): TokenReport {
  const token = input.trim().replace(/^(Bearer|Token|Basic)\s+/i, "").replace(/^["']|["']$/g, "");
  const parts = token.split(".");
  if (parts.length === 5 && /^eyJ/.test(parts[0])) {
    try { return { type: "jwe", header: JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0]))), warnings: ["This is an encrypted token (JWE). Only the header can be read without the decryption key."] }; } catch { /* fall through */ }
  }
  if (parts.length === 3 && /^eyJ/.test(parts[0])) {
    const jwt = decodeJwt(token), warnings: string[] = [], times: TimeClaim[] = [];
    const alg = String(jwt.header.alg ?? "none");
    if (alg.toLowerCase() === "none" || !jwt.signature) warnings.push("Unsigned token (alg: none). Anyone could have made it; never accept it.");
    for (const [claim, label] of Object.entries(timeLabels)) {
      const v = jwt.payload[claim];
      if (typeof v !== "number") continue;
      const delta = Math.round((v * 1000 - now) / 1000);
      const t: TimeClaim = { claim, label, date: new Date(v * 1000), relative: relative(delta) };
      if (claim === "exp" && delta < 0) t.problem = "Expired";
      if (claim === "nbf" && delta > 0) t.problem = "Not valid yet";
      if (claim === "iat" && delta > 300) t.problem = "Issued in the future";
      times.push(t);
    }
    if (typeof jwt.payload.exp !== "number") warnings.push("No expiry (exp). If this token leaks, it works until the signing key changes.");
    else if (typeof jwt.payload.iat === "number" && (jwt.payload.exp as number) - (jwt.payload.iat as number) > 86400 * 30) warnings.push("Valid for more than 30 days; short-lived tokens limit the damage if one leaks.");
    const sensitive = Object.keys(jwt.payload).filter((k) => /pass(word)?|secret|ssn|card|cvv|private/i.test(k));
    if (sensitive.length) warnings.push(`The payload has fields that look sensitive (${sensitive.join(", ")}). JWT payloads are only encoded, not encrypted: anyone can read them.`);
    return { type: "jwt", jwt, times, warnings, algorithm: alg };
  }
  for (const [pattern, key] of keyPatterns) if (pattern.test(token)) return { type: "key", key, entropyBits: stringEntropy(token), warnings: key.secret ? ["If this key was shared, posted, or committed anywhere, revoke it and make a new one."] : [] };
  const entropyBits = stringEntropy(token);
  if (/^[0-9a-f]+$/i.test(token) && token.length % 2 === 0 && token.length >= 16) return { type: "encoded", encoding: "Hex", bytes: token.length / 2, entropyBits: token.length * 4, decodedText: printable(hexBytes(token)), warnings: [] };
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(token) && token.length >= 16 && token.length % 4 !== 1) {
    try {
      const bytes = base64urlDecode(token.replace(/=+$/, ""));
      return { type: "encoded", encoding: /[-_]/.test(token) ? "Base64url" : "Base64", bytes: bytes.length, entropyBits: Math.min(entropyBits, bytes.length * 8), decodedText: printable(bytes), warnings: [] };
    } catch { /* not base64 */ }
  }
  return { type: "unknown", entropyBits, warnings: [] };
}
const hexBytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
/** Decoded bytes as text, if they're readable UTF-8 (a Base64 string might just be encoded text). */
function printable(b: Uint8Array) {
  try { const t = new TextDecoder("utf-8", { fatal: true }).decode(b); return /^[\P{Cc}\t\n\r]*$/u.test(t) && t.trim() ? t : null; } catch { return null; }
}
