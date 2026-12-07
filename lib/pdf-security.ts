import type { PDFDict as PDFDictType } from "pdf-lib";

export type Printing = "high" | "low" | "none";
export type Permissions = { printing: Printing; copying: boolean; editing: boolean; commenting: boolean; forms: boolean; assembly: boolean };
export const fullPermissions: Permissions = { printing: "high", copying: true, editing: true, commenting: true, forms: true, assembly: true };

export type SecurityInfo =
  | { encrypted: false }
  | { encrypted: true; algorithm: string; revision: number; permissions: Permissions; restricted: boolean };

/** Reads the user access flags (P) of the standard security handler. Bits are numbered from 1, as in the PDF specification. */
export function permissionsFromFlags(flags: number, revision: number): Permissions {
  const bit = (position: number) => (flags & (1 << (position - 1))) !== 0;
  const print = bit(3);
  return {
    printing: !print ? "none" : revision >= 3 && !bit(12) ? "low" : "high",
    editing: bit(4),
    copying: bit(5),
    commenting: bit(6),
    forms: revision >= 3 ? bit(9) || bit(6) : bit(6),
    assembly: revision >= 3 ? bit(11) || bit(4) : bit(4),
  };
}

export const isRestricted = (permissions: Permissions) => (Object.keys(fullPermissions) as (keyof Permissions)[]).some((key) => permissions[key] !== fullPermissions[key]);

function describeAlgorithm(filterV: number, revision: number, length: number, method: string) {
  if (revision >= 5 || method === "AESV3") return "AES 256-bit";
  if (method === "AESV2") return "AES 128-bit";
  if (filterV === 1 || revision === 2) return "RC4 40-bit";
  return "RC4 " + (length || 128) + "-bit";
}

/** Reads a PDF's encryption settings without a password. */
export async function readSecurity(bytes: Uint8Array): Promise<SecurityInfo> {
  const { PDFDocument, PDFDict, PDFName, PDFNumber } = await import("pdf-lib");
  let doc;
  try { doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false }); }
  catch { throw new Error("This file could not be opened as a PDF. Try another copy."); }
  const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt);
  if (!(encrypt instanceof PDFDict)) return { encrypted: false };
  const number = (dict: PDFDictType | undefined, key: string) => { const value = dict?.lookup(PDFName.of(key)); return value instanceof PDFNumber ? value.asNumber() : 0; };
  const filter = encrypt.lookup(PDFName.of("Filter"));
  if (filter instanceof PDFName && filter.decodeText() !== "Standard") throw new Error("This PDF is protected with a certificate rather than a password, which this tool can’t open.");
  const revision = number(encrypt, "R");
  const crypt = encrypt.lookupMaybe(PDFName.of("CF"), PDFDict)?.lookupMaybe(PDFName.of("StdCF"), PDFDict);
  const method = crypt?.lookup(PDFName.of("CFM"));
  const permissions = permissionsFromFlags(number(encrypt, "P"), revision);
  return {
    encrypted: true,
    revision,
    algorithm: describeAlgorithm(number(encrypt, "V"), revision, number(encrypt, "Length"), method instanceof PDFName ? method.decodeText() : ""),
    permissions,
    restricted: isRestricted(permissions),
  };
}

export type QpdfResult = { code: number; stdout: string; stderr: string; outputs: Record<string, Uint8Array> };
export type QpdfRunner = (args: string[], files: Record<string, Uint8Array>, outputs: string[]) => Promise<QpdfResult>;

/** qpdf restriction options for 128- and 256-bit encryption. Accessibility extraction always stays allowed for screen readers. */
function restrictionArgs(permissions: Permissions) {
  const yesNo = (value: boolean) => (value ? "y" : "n");
  return [
    "--print=" + (permissions.printing === "high" ? "full" : permissions.printing),
    "--extract=" + yesNo(permissions.copying),
    "--modify-other=" + yesNo(permissions.editing),
    "--annotate=" + yesNo(permissions.commenting),
    "--form=" + yesNo(permissions.forms),
    "--assemble=" + yesNo(permissions.assembly),
  ];
}

export type ProtectOptions = { userPassword: string; ownerPassword: string; permissions: Permissions; bits: 256 | 128 };

export function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function encryptArgs(options: ProtectOptions, currentPassword?: string) {
  return [
    ...(currentPassword !== undefined ? ["--password=" + currentPassword] : []),
    "--encrypt", "--user-password=" + options.userPassword, "--owner-password=" + options.ownerPassword, "--bits=" + options.bits,
    ...(options.bits === 128 ? ["--use-aes=y"] : []),
    ...restrictionArgs(options.permissions),
    "--", "input.pdf", "output.pdf",
  ];
}

// qpdf exit codes: 0 success, 2 error, 3 success with warnings.
const succeeded = (result: QpdfResult) => (result.code === 0 || result.code === 3) && result.outputs["output.pdf"]?.length > 0;
const passwordError = (result: QpdfResult) => /invalid password/i.test(result.stderr);
function failure(result: QpdfResult, fallback: string): never {
  if (passwordError(result)) throw new PasswordError();
  throw new Error(fallback + (result.stderr ? " (" + result.stderr.split("\n").filter(Boolean).pop()?.replace(/^[^:]*:\s*/, "") + ")" : ""));
}

export class PasswordError extends Error {
  constructor() { super("That password isn’t correct. Check the spelling and capital letters."); this.name = "PasswordError"; }
}

/** Encrypts a PDF. Pass the current password to re-encrypt an already protected file. */
export async function protectPdf(run: QpdfRunner, bytes: Uint8Array, options: ProtectOptions, currentPassword?: string) {
  if (!options.ownerPassword) throw new Error("An owner password is required.");
  const result = await run(encryptArgs(options, currentPassword), { "input.pdf": bytes }, ["output.pdf"]);
  if (!succeeded(result)) failure(result, "The PDF could not be protected.");
  return result.outputs["output.pdf"];
}

/** Removes the password and restrictions. Restricted files that open without a password take an empty password. */
export async function unlockPdf(run: QpdfRunner, bytes: Uint8Array, password: string) {
  const result = await run(["--password=" + password, "--decrypt", "input.pdf", "output.pdf"], { "input.pdf": bytes }, ["output.pdf"]);
  if (!succeeded(result)) failure(result, "The PDF could not be unlocked.");
  return result.outputs["output.pdf"];
}

/** Whether opening the file needs a password: "required", "none" (restrictions only), or "unencrypted". */
export async function passwordNeeded(run: QpdfRunner, bytes: Uint8Array) {
  // qpdf's --requires-password exit codes aren't reliable in the WebAssembly build, so try the empty password instead.
  const result = await run(["--password=", "--show-encryption", "input.pdf"], { "input.pdf": bytes }, []);
  if (result.code !== 0 && result.code !== 3) return passwordError(result) ? "required" : "unencrypted";
  return /not encrypted/i.test(result.stdout) ? "unencrypted" : "none";
}

/** Checks a password. Returns which password it is, or null if it’s wrong. */
export async function checkPassword(run: QpdfRunner, bytes: Uint8Array, password: string): Promise<"owner" | "user" | null> {
  const result = await run(["--password=" + password, "--show-encryption", "input.pdf"], { "input.pdf": bytes }, []);
  if (result.code !== 0 && result.code !== 3) return null;
  return /owner password/i.test(result.stdout) ? "owner" : "user";
}

/** A rough strength score from 0 (weak) to 4 (strong), based on length and variety. */
export function passwordStrength(password: string) {
  if (!password) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(password)).length;
  const length = Array.from(password).length;
  let score = length >= 16 ? 3 : length >= 12 ? 2 : length >= 8 ? 1 : 0;
  if (kinds >= 3 && length >= 8) score++;
  if (/^(.)\1+$/.test(password) || /^(password|12345678|qwerty)/i.test(password)) score = 0;
  return Math.min(4, score);
}
