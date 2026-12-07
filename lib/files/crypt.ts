// Password-protected files: PBKDF2-SHA-256 → AES-256-GCM, in 1 MiB chunks so large files never
// need to fit in memory twice. Format (".svakit"):
//   "SVKF" | version (1) | iterations (u32 BE) | chunk size (u32 BE) | salt (16) | base IV (12)
//   then records: length (u32 BE) | ciphertext + 16-byte tag
// Record 0 holds JSON metadata (original name, type, size). Each record's IV is the base IV with the
// record index added to its last 4 bytes, and the additional data binds the index and a "last record"
// flag, so records can't be reordered, dropped, or truncated without the decryption failing.

const MAGIC = [0x53, 0x56, 0x4b, 0x46]; // "SVKF"
const VERSION = 1;
const DEFAULT_ITERATIONS = 600_000;
export const CHUNK = 1024 * 1024;
const HEADER = 4 + 1 + 4 + 4 + 16 + 12;

export class CryptError extends Error {}

/** A file-like source, so tests can pass a Blob or bytes without a browser File. */
type Source = { size: number; slice: (start: number, end: number) => Blob };

async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
function ivFor(base: Uint8Array, index: number) {
  const iv = new Uint8Array(base);
  const view = new DataView(iv.buffer);
  view.setUint32(8, (view.getUint32(8) + index) >>> 0);
  return iv;
}
function aad(index: number, last: boolean) {
  const a = new Uint8Array(9);
  a.set(MAGIC); new DataView(a.buffer).setUint32(4, index); a[8] = last ? 1 : 0;
  return a;
}
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };

export type Meta = { name: string; type: string; size: number; modified: number };

/** Encrypts a file into a Blob made of parts; `onProgress` gets 0–1. */
export async function encryptFile(source: Source, meta: Meta, password: string, onProgress?: (done: number) => void, iterations = DEFAULT_ITERATIONS): Promise<Blob> {
  if (!password) throw new CryptError("Enter a password.");
  const salt = crypto.getRandomValues(new Uint8Array(16)), base = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(password, salt, iterations);
  const header = new Uint8Array(HEADER);
  header.set(MAGIC); header[4] = VERSION;
  const hv = new DataView(header.buffer); hv.setUint32(5, iterations); hv.setUint32(9, CHUNK);
  header.set(salt, 13); header.set(base, 29);
  const parts: BlobPart[] = [header];
  const chunks = Math.ceil(source.size / CHUNK);
  const seal = async (index: number, data: Uint8Array<ArrayBuffer>, last: boolean) => {
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: ivFor(base, index), additionalData: aad(index, last) }, key, data));
    parts.push(u32(sealed.length), sealed);
  };
  await seal(0, new TextEncoder().encode(JSON.stringify(meta)), chunks === 0);
  for (let i = 0; i < chunks; i++) {
    const data = new Uint8Array(await source.slice(i * CHUNK, Math.min(source.size, (i + 1) * CHUNK)).arrayBuffer());
    await seal(i + 1, data, i === chunks - 1);
    onProgress?.((i + 1) / chunks);
  }
  return new Blob(parts, { type: "application/octet-stream" });
}

export const isEncrypted = async (source: Source) => { const head = new Uint8Array(await source.slice(0, 4).arrayBuffer()); return MAGIC.every((v, i) => head[i] === v); };

/** Decrypts back to the original bytes and metadata. Wrong passwords and any tampering are reported. */
export async function decryptFile(source: Source, password: string, onProgress?: (done: number) => void): Promise<{ meta: Meta; blob: Blob }> {
  if (!password) throw new CryptError("Enter the password the file was encrypted with.");
  if (source.size < HEADER + 4 + 16) throw new CryptError("This isn’t a file encrypted with this tool, or it’s incomplete.");
  const header = new Uint8Array(await source.slice(0, HEADER).arrayBuffer());
  if (!MAGIC.every((v, i) => header[i] === v)) throw new CryptError("This isn’t a file encrypted with this tool (.svakit).");
  if (header[4] !== VERSION) throw new CryptError("This file was made by a newer version of this tool.");
  const hv = new DataView(header.buffer), iterations = hv.getUint32(5);
  if (iterations < 10_000 || iterations > 10_000_000) throw new CryptError("This file’s header is damaged.");
  const key = await keyFor(password, header.slice(13, 29), iterations), base = header.slice(29, 41);
  let offset = HEADER, index = 0, meta: Meta | null = null, sawLast = false;
  const parts: BlobPart[] = [];
  while (offset < source.size) {
    const len = new DataView(await source.slice(offset, offset + 4).arrayBuffer()).getUint32(0);
    const sealed = new Uint8Array(await source.slice(offset + 4, offset + 4 + len).arrayBuffer());
    if (sealed.length !== len) throw new CryptError("The file is truncated: part of it is missing.");
    offset += 4 + len;
    const last = offset >= source.size;
    let plain: Uint8Array;
    try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivFor(base, index), additionalData: aad(index, last) }, key, sealed)); }
    catch { throw new CryptError(index === 0 ? "Wrong password, or the file was changed." : "The file was changed or damaged after it was encrypted."); }
    if (index === 0) {
      try { meta = JSON.parse(new TextDecoder().decode(plain)) as Meta; } catch { throw new CryptError("This file’s details are damaged."); }
    } else parts.push(plain as Uint8Array<ArrayBuffer>);
    sawLast = last;
    index++;
    if (meta && meta.size) onProgress?.(Math.min(1, ((index - 1) * CHUNK) / meta.size));
  }
  if (!meta || !sawLast) throw new CryptError("The file is truncated: part of it is missing.");
  const blob = new Blob(parts, { type: meta.type || "application/octet-stream" });
  if (blob.size !== meta.size) throw new CryptError("The decrypted size doesn’t match the original; the file may be damaged.");
  return { meta, blob };
}

/** Rough password strength: entropy from the character pool, with penalties for common patterns. */
export function passwordStrength(password: string) {
  if (!password) return { bits: 0, label: "None", score: 0 };
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 33;
  let bits = [...password].length * Math.log2(Math.max(pool, 2));
  if (/^(.)\1+$/.test(password)) bits = Math.log2(pool) + 2;
  if (/(password|qwerty|123456|letmein|admin|welcome|iloveyou)/i.test(password)) bits = Math.min(bits, 20);
  if (/^[a-z]+\d{1,4}$/i.test(password)) bits *= 0.6;
  const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { bits: Math.round(bits), label: ["Very weak", "Weak", "Fair", "Strong", "Very strong"][score], score };
}
