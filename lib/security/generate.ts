// Secret generators on crypto.getRandomValues: passwords, passphrases, PINs, and random keys, with
// entropy and brute-force estimates. Index picking uses rejection sampling, so there's no modulo bias.

import { effShortWords } from "./wordlist.ts";

export type RandomBytes = (n: number) => Uint8Array;
const secureBytes: RandomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

/** A uniform integer in [0, n) by rejection sampling on 32-bit values. */
export function randomIndex(n: number, bytes: RandomBytes = secureBytes) {
  if (n <= 0 || n > 2 ** 32) throw new Error("Range out of bounds.");
  const limit = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    const b = bytes(4), v = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
    if (v < limit) return v % n;
  }
}

const sets = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789", symbols: "!@#$%^&*()-_=+[]{};:,.?/~" };
const ambiguous = /[Il1O0o]/g;
export type PasswordOptions = { length: number; lower: boolean; upper: boolean; digits: boolean; symbols: boolean; avoidAmbiguous: boolean; custom?: string };

function passwordAlphabet(o: PasswordOptions) {
  const groups = (["lower", "upper", "digits", "symbols"] as const).filter((k) => o[k]).map((k) => o.avoidAmbiguous ? sets[k].replace(ambiguous, "") : sets[k]);
  if (o.custom) groups.push([...new Set(o.custom)].join(""));
  return groups.filter(Boolean);
}
/** A password with at least one character from every chosen group, shuffled so their positions are random. */
export function password(o: PasswordOptions, bytes: RandomBytes = secureBytes) {
  const groups = passwordAlphabet(o);
  if (!groups.length) throw new Error("Choose at least one kind of character.");
  if (o.length < groups.length) throw new Error(`Use at least ${groups.length} characters to include every kind you chose.`);
  const all = [...new Set(groups.join(""))].join("");
  const chars = groups.map((g) => g[randomIndex(g.length, bytes)]);
  while (chars.length < o.length) chars.push(all[randomIndex(all.length, bytes)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = randomIndex(i + 1, bytes); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join("");
}
export const passwordBits = (o: PasswordOptions) => o.length * Math.log2(Math.max(1, new Set(passwordAlphabet(o).join("")).size));

export type PassphraseOptions = { words: number; separator: string; capitalize: boolean; number: boolean };
export function passphrase(o: PassphraseOptions, bytes: RandomBytes = secureBytes) {
  const words = Array.from({ length: o.words }, () => effShortWords[randomIndex(effShortWords.length, bytes)]).map((w) => o.capitalize ? w[0].toUpperCase() + w.slice(1) : w);
  // One random digit after one random word: easy to remember, and satisfies "must contain a number" rules.
  if (o.number && words.length) { const i = randomIndex(words.length, bytes); words[i] += String(randomIndex(10, bytes)); }
  return words.join(o.separator);
}
export const passphraseBits = (o: PassphraseOptions) => o.words * Math.log2(effShortWords.length) + (o.number && o.words ? Math.log2(10 * o.words) : 0);
export const wordCount = effShortWords.length;

/** PINs that people guess first: repeats, runs, and common choices. */
export function weakPin(pin: string) {
  if (/^(\d)\1+$/.test(pin)) return true;
  const d = [...pin].map(Number);
  if (d.every((v, i) => i === 0 || v === (d[i - 1] + 1) % 10) || d.every((v, i) => i === 0 || v === (d[i - 1] + 9) % 10)) return true;
  if (/^(\d\d)\1+$/.test(pin)) return true;
  if (pin.length === 4 && (/^(19|20)\d\d$/.test(pin) || ["1004", "2580", "0852", "1212", "6969", "1122", "7777", "5683"].includes(pin))) return true;
  if (pin.length === 6 && ["123123", "112233", "121212", "696969", "159753", "147258"].includes(pin)) return true;
  return false;
}
export function pin(length: number, avoidWeak: boolean, bytes: RandomBytes = secureBytes) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const p = Array.from({ length }, () => String(randomIndex(10, bytes))).join("");
    if (!avoidWeak || !weakPin(p)) return p;
  }
  throw new Error("Couldn’t make a PIN.");
}

export type KeyEncoding = "hex" | "HEX" | "base64" | "base64url";
export function encodeBytes(b: Uint8Array, encoding: KeyEncoding) {
  if (encoding === "hex" || encoding === "HEX") { const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); return encoding === "HEX" ? h.toUpperCase() : h; }
  let s = ""; for (const x of b) s += String.fromCharCode(x);
  const b64 = btoa(s);
  return encoding === "base64" ? b64 : b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const randomKey = (bytesLength: number, encoding: KeyEncoding, bytes: RandomBytes = secureBytes) => encodeBytes(bytes(bytesLength), encoding);

/** Time to try half the possibilities at a given guess rate, in words. */
export function crackTime(bits: number, guessesPerSecond: number) {
  const seconds = 2 ** (bits - 1) / guessesPerSecond;
  if (seconds < 1) return "instantly";
  const units: [number, string][] = [[60, "seconds"], [3600, "minutes"], [86400, "hours"], [86400 * 365.25, "days"], [86400 * 365.25 * 1000, "years"], [86400 * 365.25 * 1e6, "thousand years"], [86400 * 365.25 * 1e9, "million years"], [86400 * 365.25 * 1e12, "billion years"]];
  const div: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400, years: 86400 * 365.25, "thousand years": 86400 * 365.25 * 1e3, "million years": 86400 * 365.25 * 1e6, "billion years": 86400 * 365.25 * 1e9 };
  for (const [limit, name] of units) if (seconds < limit) return `about ${Math.max(1, Math.round(seconds / div[name])).toLocaleString("en-US")} ${name}`;
  return "over a trillion years";
}
export function strengthLabel(bits: number) {
  return bits < 28 ? "Very weak" : bits < 40 ? "Weak" : bits < 60 ? "Fair" : bits < 80 ? "Strong" : bits < 128 ? "Very strong" : "Excellent";
}
