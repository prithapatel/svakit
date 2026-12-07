// Validates translation files against the English source: node scripts/i18n-check.mts <source.json> <translation.json>...
import { readFileSync } from "node:fs";
import { validateMessages } from "../lib/i18n/validate.ts";

const [sourcePath, ...files] = process.argv.slice(2);
const source = JSON.parse(readFileSync(sourcePath, "utf8"));
let failed = false;
for (const file of files) {
  let problems: string[];
  try { problems = validateMessages(source, JSON.parse(readFileSync(file, "utf8"))); } catch (error) { problems = ["invalid JSON: " + (error as Error).message]; }
  console.log(file + ": " + (problems.length ? problems.length + " problems\n  " + problems.slice(0, 40).join("\n  ") : "OK"));
  failed ||= problems.length > 0;
}
process.exit(failed ? 1 : 0);
