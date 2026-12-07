import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { checkPassword, encryptArgs, fullPermissions, passwordNeeded, PasswordError, passwordStrength, permissionsFromFlags, protectPdf, readSecurity, unlockPdf } from "../lib/pdf-security.ts";
import { run } from "./helpers/qpdf-node.mts";

async function sample() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText("Secret", { x: 50, y: 700, size: 20, font });
  doc.setTitle("Quarterly");
  return doc.save();
}

test("permission flags decode for old and new security handlers", () => {
  assert.deepEqual(permissionsFromFlags(-1, 6), fullPermissions);
  // -3388 is what qpdf writes for: low-quality printing only, accessibility allowed.
  assert.deepEqual(permissionsFromFlags(-3388, 6), { printing: "low", copying: false, editing: false, commenting: false, forms: false, assembly: false });
  assert.equal(permissionsFromFlags(-4, 2).printing, "high");
  assert.equal(permissionsFromFlags(-8, 3).printing, "none");
  assert.deepEqual(encryptArgs({ userPassword: "a b", ownerPassword: "o=1", permissions: fullPermissions, bits: 128 }, "old").slice(0, 6),
    ["--password=old", "--encrypt", "--user-password=a b", "--owner-password=o=1", "--bits=128", "--use-aes=y"]);
  assert.equal(passwordStrength(""), 0);
  assert.equal(passwordStrength("password123"), 0);
  assert.equal(passwordStrength("Tr0ub4dor&3xample!"), 4);
});

test("protect, check, change, and unlock round trip with qpdf", async () => {
  const original = await sample();
  assert.deepEqual(await readSecurity(original), { encrypted: false });
  assert.equal(await passwordNeeded(run, original), "unencrypted");

  const permissions = { ...fullPermissions, printing: "low" as const, copying: false };
  const locked = await protectPdf(run, original, { userPassword: "open sesame", ownerPassword: "owner-ü", permissions, bits: 256 });
  const info = await readSecurity(locked);
  assert.ok(info.encrypted);
  assert.equal(info.algorithm, "AES 256-bit");
  assert.deepEqual(info.permissions, permissions);
  assert.equal(await passwordNeeded(run, locked), "required");
  assert.equal(await checkPassword(run, locked, "open sesame"), "user");
  assert.equal(await checkPassword(run, locked, "owner-ü"), "owner");
  assert.equal(await checkPassword(run, locked, "wrong"), null);
  await assert.rejects(unlockPdf(run, locked, "wrong"), PasswordError);

  const changed = await protectPdf(run, locked, { userPassword: "new", ownerPassword: "new-owner", permissions: fullPermissions, bits: 128 }, "open sesame");
  const changedInfo = await readSecurity(changed);
  assert.ok(changedInfo.encrypted && changedInfo.algorithm === "AES 128-bit" && !changedInfo.restricted);
  assert.equal(await checkPassword(run, changed, "open sesame"), null);

  const unlocked = await unlockPdf(run, changed, "new");
  assert.deepEqual(await readSecurity(unlocked), { encrypted: false });
  const reopened = await PDFDocument.load(unlocked);
  assert.equal(reopened.getTitle(), "Quarterly");
  assert.equal(reopened.getPageCount(), 1);
});

test("restrictions without an open password: opens freely and unlocks with an empty password", async () => {
  const restricted = await protectPdf(run, await sample(), { userPassword: "", ownerPassword: "owner", permissions: { ...fullPermissions, printing: "none" }, bits: 256 });
  assert.equal(await passwordNeeded(run, restricted), "none");
  const info = await readSecurity(restricted);
  assert.ok(info.encrypted && info.restricted && info.permissions.printing === "none");
  assert.deepEqual(await readSecurity(await unlockPdf(run, restricted, "")), { encrypted: false });
});
