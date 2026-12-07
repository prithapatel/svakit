// Password-based text encryption: PBKDF2-SHA-256 → AES-256-GCM, all in Web Crypto.
// Format (Base64): "SVK" + version byte | 16-byte salt | 12-byte IV | ciphertext + tag.
import { TransformError } from "../transforms/encode.ts";

const MAGIC = [0x53, 0x56, 0x4b, 0x01];
const ITERATIONS = 600_000;

async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const toBase64 = (bytes: Uint8Array) => { let binary = ""; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary); };
const wrap = (text: string, width: number) => width ? text.replace(new RegExp(`.{1,${width}}`, "g"), "$&\n").trimEnd() : text;

export async function encryptText(text: string, password: string, lineWidth = 0) {
  if (!password) throw new TransformError("Enter a password.");
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFor(password, salt), new TextEncoder().encode(text)));
  const out = new Uint8Array(MAGIC.length + salt.length + iv.length + sealed.length);
  out.set(MAGIC); out.set(salt, 4); out.set(iv, 20); out.set(sealed, 32);
  return wrap(toBase64(out), lineWidth);
}

export async function decryptText(encoded: string, password: string) {
  if (!password) throw new TransformError("Enter the password the text was encrypted with.");
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = Uint8Array.from(atob(encoded.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0)); }
  catch { throw new TransformError("This isn’t encrypted text from this tool: it isn’t valid Base64."); }
  if (bytes.length < 32 + 16 || MAGIC.some((value, index) => bytes[index] !== value)) throw new TransformError("This isn’t encrypted text from this tool, or part of it is missing.");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(20, 32) }, await keyFor(password, bytes.slice(4, 20)), bytes.slice(32));
    return new TextDecoder().decode(plain);
  } catch { throw new TransformError("Wrong password, or the encrypted text was changed."); }
}
