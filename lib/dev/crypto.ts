// IDs, random secrets, hashes, JWTs, TOTP, and key encoding. Everything uses the Web Crypto API,
// which browsers and Node share, so the same code is tested in Node.

const subtle = () => globalThis.crypto.subtle;
const utf8 = new TextEncoder();

/** Uniform random integers below `max`, without the bias of `random % max` (rejection sampling). */
export function randomBelow(max: number, count: number): number[] {
  const out: number[] = [];
  const limit = Math.floor(256 / max) * max;
  while (out.length < count) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(Math.max(16, (count - out.length) * 2)));
    for (const byte of bytes) if (byte < limit && out.length < count) out.push(byte % max);
  }
  return out;
}
const randomBelowLarge = (max: number, count: number) => {
  // For alphabets over 256 symbols (not used by the UI, but kept correct).
  if (max <= 256) return randomBelow(max, count);
  const out: number[] = [], limit = Math.floor(4294967296 / max) * max;
  while (out.length < count) for (const value of globalThis.crypto.getRandomValues(new Uint32Array(count))) if (value < limit && out.length < count) out.push(value % max);
  return out;
};

export function randomFrom(alphabet: string, length: number) {
  const chars = [...alphabet];
  if (!chars.length) throw new Error("Choose at least one kind of character.");
  return randomBelowLarge(chars.length, length).map((index) => chars[index]).join("");
}

export const entropyBits = (alphabetSize: number, length: number) => alphabetSize > 1 ? length * Math.log2(alphabetSize) : 0;
export const strengthLabel = (bits: number) => bits < 40 ? "Weak" : bits < 64 ? "Fair" : bits < 100 ? "Strong" : "Very strong";

// ---------- UUIDs ----------

const hexOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const uuidFormat = (hex: string) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
export const uuidV4 = () => globalThis.crypto.randomUUID();
/** UUID v7 (RFC 9562): a 48-bit millisecond timestamp, then random bits. Sorts by creation time. */
export function uuidV7(now = Date.now()) {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  let time = now;
  for (let index = 5; index >= 0; index--) { bytes[index] = time % 256; time = Math.floor(time / 256); }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return uuidFormat(hexOf(bytes));
}
export const uuidV7Time = (uuid: string) => parseInt(uuid.replace(/-/g, "").slice(0, 12), 16);
export const uuidVersion = (uuid: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(uuid)?.[1] ?? null;

export const nanoAlphabet = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";
export const nanoid = (size = 21, alphabet = nanoAlphabet) => randomFrom(alphabet, size);
/** Characters needed for a ~1% chance of any collision after `count` IDs (birthday bound). */
export function collisionSafeLength(alphabetSize: number, count: number) {
  const bits = Math.log2(count * count / (2 * 0.01));
  return Math.ceil(bits / Math.log2(alphabetSize));
}

const charsets = { upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", lower: "abcdefghijklmnopqrstuvwxyz", digits: "0123456789", symbols: "!@#$%^&*()-_=+[]{};:,.<>/?~" };
const ambiguous = /[O0Il1|]/g;
export function alphabetFor(options: { upper: boolean; lower: boolean; digits: boolean; symbols: boolean; noAmbiguous: boolean; custom: string }) {
  let alphabet = options.custom || (options.upper ? charsets.upper : "") + (options.lower ? charsets.lower : "") + (options.digits ? charsets.digits : "") + (options.symbols ? charsets.symbols : "");
  if (options.noAmbiguous) alphabet = alphabet.replace(ambiguous, "");
  return [...new Set(alphabet)].join("");
}

export function encodeBytes(bytes: Uint8Array, encoding: "hex" | "base64" | "base64url" | "base32") {
  if (encoding === "hex") return hexOf(bytes);
  if (encoding === "base32") {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, value = 0, out = "";
    for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; } }
    return bits ? out + alphabet[(value << (5 - bits)) & 31] : out;
  }
  const base64 = btoa(String.fromCharCode(...bytes));
  return encoding === "base64" ? base64 : base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const randomBytes = (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length));

// ---------- Hashes ----------

/** MD5 (RFC 1321). Not secure, but still used for checksums, so it's implemented here; Web Crypto lacks it. */
export function md5(bytes: Uint8Array) {
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const k = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
  const length = bytes.length, padded = new Uint8Array(((length + 8) >> 6) * 64 + 64);
  padded.set(bytes); padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(length / 536870912), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let offset = 0; offset < padded.length; offset += 64) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const temp = d; d = c; c = b;
      const sum = (a + f + k[i] + view.getUint32(offset + g * 4, true)) >>> 0;
      const s = shifts[(i >> 4) * 4 + (i % 4)];
      b = (b + ((sum << s) | (sum >>> (32 - s)))) >>> 0;
      a = temp;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((word, index) => out.setUint32(index * 4, word, true));
  return hexOf(new Uint8Array(out.buffer));
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

export type HashName = "MD5" | "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512" | "CRC32";
export const hashNames: HashName[] = ["MD5", "SHA-1", "SHA-256", "SHA-384", "SHA-512", "CRC32"];
export async function digest(name: HashName, data: Uint8Array) {
  if (name === "MD5") return md5(data);
  if (name === "CRC32") return crc32(data);
  return hexOf(new Uint8Array(await subtle().digest(name, data as BufferSource)));
}
export async function hmac(name: "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512", key: Uint8Array, data: Uint8Array) {
  const imported = await subtle().importKey("raw", key as BufferSource, { name: "HMAC", hash: name }, false, ["sign"]);
  return new Uint8Array(await subtle().sign("HMAC", imported, data as BufferSource));
}

/** Text report of every hash of a text, or one HMAC when a key is given. */
export async function hashReport(input: string, options: { algorithm: string; key: string; upper: boolean }) {
  const data = utf8.encode(input);
  const shape = (hex: string) => options.upper ? hex.toUpperCase() : hex;
  if (options.key) {
    const name = (options.algorithm === "all" || options.algorithm === "MD5" || options.algorithm === "CRC32" ? "SHA-256" : options.algorithm) as "SHA-256";
    return `HMAC-${name}\n${shape(hexOf(await hmac(name, utf8.encode(options.key), data)))}`;
  }
  const names = options.algorithm === "all" ? hashNames : [options.algorithm as HashName];
  const lines = await Promise.all(names.map(async (name) => `${name.padEnd(8)} ${shape(await digest(name, data))}`));
  return lines.join("\n");
}

// ---------- Base64url and JWT ----------

const base64urlEncode = (bytes: Uint8Array) => encodeBytes(bytes, "base64url");
export function base64urlDecode(text: string) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0));
}
const decodeText = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export type DecodedJwt = { header: Record<string, unknown>; payload: Record<string, unknown>; signature: string; signingInput: string };
export function decodeJwt(token: string): DecodedJwt {
  const parts = token.trim().replace(/^Bearer\s+/i, "").split(".");
  if (parts.length !== 3) throw new Error("A JWT has three parts separated by dots: header.payload.signature.");
  const part = (index: number, name: string) => {
    try { return JSON.parse(decodeText(base64urlDecode(parts[index]))) as Record<string, unknown>; }
    catch { throw new Error(`The ${name} isn’t valid Base64url-encoded JSON.`); }
  };
  return { header: part(0, "header"), payload: part(1, "payload"), signature: parts[2], signingInput: parts[0] + "." + parts[1] };
}

const claimNames: Record<string, string> = { iss: "Issuer", sub: "Subject", aud: "Audience", exp: "Expires", nbf: "Not before", iat: "Issued at", jti: "Token ID" };
/** A readable JWT report: header, payload, and the time claims explained against `now`. */
export function jwtReport(token: string, now = Date.now()) {
  if (!token.trim()) return "";
  const { header, payload } = decodeJwt(token);
  const lines = ["HEADER", JSON.stringify(header, null, 2), "", "PAYLOAD", JSON.stringify(payload, null, 2), "", "CLAIMS"];
  for (const [key, label] of Object.entries(claimNames)) {
    const value = payload[key];
    if (value === undefined) continue;
    if (typeof value === "number" && ["exp", "nbf", "iat"].includes(key)) {
      const date = new Date(value * 1000), delta = Math.round((value * 1000 - now) / 1000);
      lines.push(`${label}: ${date.toISOString()} (${relative(delta)})${key === "exp" && delta < 0 ? "  ⚠ expired" : ""}${key === "nbf" && delta > 0 ? "  ⚠ not valid yet" : ""}`);
    } else lines.push(`${label}: ${Array.isArray(value) ? value.join(", ") : String(value)}`);
  }
  if (header.alg === "none") lines.push("", "⚠ alg is \"none\": this token is unsigned and must not be trusted.");
  lines.push("", "The signature is not verified here. Use the JWT Generator / Signer with the key to check it.");
  return lines.join("\n");
}
export function relative(seconds: number) {
  const abs = Math.abs(seconds), units: [number, string][] = [[31536000, "year"], [2592000, "month"], [86400, "day"], [3600, "hour"], [60, "minute"], [1, "second"]];
  const [size, unit] = units.find(([unitSize]) => abs >= unitSize) ?? [1, "second"];
  const count = Math.round(abs / size);
  const text = `${count} ${unit}${count === 1 ? "" : "s"}`;
  return seconds === 0 ? "now" : seconds > 0 ? "in " + text : text + " ago";
}

export type JwtAlg = "HS256" | "HS384" | "HS512" | "RS256" | "ES256";
const hashFor = { HS256: "SHA-256", HS384: "SHA-384", HS512: "SHA-512", RS256: "SHA-256", ES256: "SHA-256" } as const;

function pemToDer(pem: string) {
  const body = pem.replace(/-----(BEGIN|END)[^-]+-----/g, "").replace(/\s+/g, "");
  try { return Uint8Array.from(atob(body), (char) => char.charCodeAt(0)); }
  catch { throw new Error("This key isn’t valid PEM. Paste the whole key, including the BEGIN and END lines."); }
}
async function signingKey(alg: JwtAlg, secret: string, usage: "sign" | "verify") {
  if (alg.startsWith("HS")) return subtle().importKey("raw", utf8.encode(secret) as BufferSource, { name: "HMAC", hash: hashFor[alg] }, false, [usage]);
  const der = pemToDer(secret);
  const algorithm = alg === "RS256" ? { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } : { name: "ECDSA", namedCurve: "P-256" };
  try { return await subtle().importKey(usage === "sign" ? "pkcs8" : "spki", der as BufferSource, algorithm, false, [usage]); }
  catch { throw new Error(usage === "sign" ? `Use an unencrypted PKCS#8 private key (BEGIN PRIVATE KEY) for ${alg}.` : `Use the public key (BEGIN PUBLIC KEY) for ${alg}.`); }
}
const params = (alg: JwtAlg) => alg.startsWith("HS") ? "HMAC" : alg === "RS256" ? "RSASSA-PKCS1-v1_5" : { name: "ECDSA", hash: "SHA-256" };

export async function signJwt(payload: Record<string, unknown>, alg: JwtAlg, secret: string, extraHeader: Record<string, unknown> = {}) {
  const header = { alg, typ: "JWT", ...extraHeader };
  const input = base64urlEncode(utf8.encode(JSON.stringify(header))) + "." + base64urlEncode(utf8.encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await subtle().sign(params(alg), await signingKey(alg, secret, "sign"), utf8.encode(input) as BufferSource));
  return input + "." + base64urlEncode(signature);
}
export async function verifyJwt(token: string, secret: string) {
  const decoded = decodeJwt(token);
  const alg = decoded.header.alg as JwtAlg;
  if (!(alg in hashFor)) throw new Error(`Verifying ${String(decoded.header.alg)} isn’t supported here.`);
  return subtle().verify(params(alg), await signingKey(alg, secret, "verify"), base64urlDecode(decoded.signature) as BufferSource, utf8.encode(decoded.signingInput) as BufferSource);
}

// ---------- TOTP (RFC 6238) ----------

export function base32ToBytes(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", clean = secret.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0, value = 0; const out: number[] = [];
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("The secret must be Base32 (letters A–Z and digits 2–7).");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function hotp(key: Uint8Array, counter: number, digits = 6, algorithm: "SHA-1" | "SHA-256" | "SHA-512" = "SHA-1") {
  const message = new Uint8Array(8);
  let value = counter;
  for (let index = 7; index >= 0; index--) { message[index] = value % 256; value = Math.floor(value / 256); }
  const mac = await hmac(algorithm, key, message);
  const offset = mac[mac.length - 1] & 0x0f;
  const binary = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, "0");
}
export const totp = (key: Uint8Array, time = Date.now(), period = 30, digits = 6, algorithm: "SHA-1" | "SHA-256" | "SHA-512" = "SHA-1") => hotp(key, Math.floor(time / 1000 / period), digits, algorithm);

/** Reads an otpauth://totp/… link from an authenticator QR code. */
export function parseOtpauth(uri: string) {
  const url = new URL(uri.trim());
  if (url.protocol !== "otpauth:" || url.hostname !== "totp") throw new Error("Use an otpauth://totp/ link.");
  const label = decodeURIComponent(url.pathname.slice(1));
  return {
    secret: url.searchParams.get("secret") ?? "", issuer: url.searchParams.get("issuer") ?? label.split(":")[0] ?? "", account: label.includes(":") ? label.split(":").slice(1).join(":") : label,
    digits: Number(url.searchParams.get("digits") ?? 6), period: Number(url.searchParams.get("period") ?? 30), algorithm: ("SHA-" + (url.searchParams.get("algorithm") ?? "SHA1").replace(/^SHA-?/i, "")) as "SHA-1",
  };
}
export const otpauthUri = (options: { secret: string; issuer: string; account: string; digits: number; period: number }) =>
  `otpauth://totp/${encodeURIComponent(options.issuer ? options.issuer + ":" + options.account : options.account)}?secret=${options.secret}${options.issuer ? "&issuer=" + encodeURIComponent(options.issuer) : ""}&algorithm=SHA1&digits=${options.digits}&period=${options.period}`;

// ---------- Key encoding ----------

export const toPem = (der: ArrayBuffer, label: string) => `-----BEGIN ${label}-----\n${btoa(String.fromCharCode(...new Uint8Array(der))).match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----\n`;

/** SSH wire format: length-prefixed strings and multi-precision integers. */
const sshString = (bytes: Uint8Array) => { const out = new Uint8Array(4 + bytes.length); new DataView(out.buffer).setUint32(0, bytes.length); out.set(bytes, 4); return out; };
const sshMpint = (bytes: Uint8Array) => { let start = 0; while (start < bytes.length - 1 && bytes[start] === 0) start++; const trimmed = bytes.slice(start); return sshString(trimmed[0] & 0x80 ? Uint8Array.of(0, ...trimmed) : trimmed); };
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0; for (const part of parts) { out.set(part, at); at += part.length; } return out; };
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export function sshEd25519Public(raw: Uint8Array, comment = "") {
  return `ssh-ed25519 ${b64(join(sshString(utf8.encode("ssh-ed25519")), sshString(raw)))}${comment ? " " + comment : ""}`;
}
export function sshRsaPublic(jwk: JsonWebKey, comment = "") {
  return `ssh-rsa ${b64(join(sshString(utf8.encode("ssh-rsa")), sshMpint(base64urlDecode(jwk.e!)), sshMpint(base64urlDecode(jwk.n!))))}${comment ? " " + comment : ""}`;
}
/** An unencrypted OpenSSH private key (openssh-key-v1) for Ed25519, as written by ssh-keygen. */
export function sshEd25519Private(publicRaw: Uint8Array, seed: Uint8Array, comment = "") {
  const keyType = sshString(utf8.encode("ssh-ed25519"));
  const publicBlob = join(keyType, sshString(publicRaw));
  const check = randomBytes(4);
  let privateBlock = join(check, check, keyType, sshString(publicRaw), sshString(join(seed, publicRaw)), sshString(utf8.encode(comment)));
  const pad = (8 - (privateBlock.length % 8)) % 8;
  privateBlock = join(privateBlock, Uint8Array.from({ length: pad }, (_, index) => index + 1));
  const body = join(utf8.encode("openssh-key-v1\0"), sshString(utf8.encode("none")), sshString(utf8.encode("none")), sshString(new Uint8Array(0)), Uint8Array.of(0, 0, 0, 1), sshString(publicBlob), sshString(privateBlock));
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64(body).match(/.{1,70}/g)!.join("\n")}\n-----END OPENSSH PRIVATE KEY-----\n`;
}
/** SHA-256 fingerprint in the format ssh-keygen -l shows. */
export async function sshFingerprint(publicLine: string) {
  const blob = Uint8Array.from(atob(publicLine.split(" ")[1]), (char) => char.charCodeAt(0));
  return "SHA256:" + b64(new Uint8Array(await subtle().digest("SHA-256", blob as BufferSource))).replace(/=+$/, "");
}
