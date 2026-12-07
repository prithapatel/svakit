import { createRequire } from "node:module";
import type { QpdfRunner } from "../../lib/pdf-security.ts";

const require = createRequire(import.meta.url);
const createModule = require("@neslinesli93/qpdf-wasm") as (options: object) => Promise<{ callMain(args: string[]): number; FS: { writeFile(path: string, data: Uint8Array): void; readFile(path: string): Uint8Array } }>;

/** The same contract as the browser worker: a fresh qpdf per run, with its console output captured. */
export const run: QpdfRunner = async (args, files, outputs) => {
  const stdout: string[] = [], stderr: string[] = [];
  const { log, error } = console;
  console.log = (...parts: unknown[]) => { stdout.push(parts.join(" ")); };
  console.error = (...parts: unknown[]) => { stderr.push(parts.join(" ")); };
  try {
    const qpdf = await createModule({ noInitialRun: true });
    for (const [name, bytes] of Object.entries(files)) qpdf.FS.writeFile("/" + name, bytes);
    let code: number;
    try { code = qpdf.callMain(args); } catch (exit) { code = (exit as { status?: number }).status ?? 2; }
    const results: Record<string, Uint8Array> = {};
    for (const name of outputs) { try { results[name] = qpdf.FS.readFile("/" + name); } catch { /* not written */ } }
    return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n"), outputs: results };
  } finally {
    console.log = log; console.error = error;
    process.exitCode = 0;
  }
};

