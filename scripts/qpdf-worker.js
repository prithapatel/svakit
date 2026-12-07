/* Runs qpdf (WebAssembly) off the main thread. Copied to public/pdf-renderer/qpdf/ by pdf-assets.mjs. */
/* global importScripts, Module */
let stdout = [];
let stderr = [];
// qpdf binds console.log and console.error when it loads, so route them through swappable sinks first.
console.log = (...parts) => { stdout.push(parts.join(" ")); };
console.error = (...parts) => { stderr.push(parts.join(" ")); };
importScripts("qpdf.js");

let compiled;
async function instance() {
  compiled ??= WebAssembly.compileStreaming(fetch("qpdf.wasm"));
  const wasm = await compiled;
  // A fresh instance per job keeps the virtual file system and exit state clean.
  return Module({
    noInitialRun: true,
    instantiateWasm(imports, done) { WebAssembly.instantiate(wasm, imports).then((result) => done(result)); return {}; },
  });
}

self.onmessage = async ({ data }) => {
  const { id, args, files, outputs } = data;
  stdout = []; stderr = [];
  try {
    const qpdf = await instance();
    for (const [name, bytes] of Object.entries(files)) qpdf.FS.writeFile("/" + name, bytes);
    let code;
    try { code = qpdf.callMain(args); } catch (exit) { code = typeof exit?.status === "number" ? exit.status : 2; if (typeof exit?.status !== "number") stderr.push(String(exit)); }
    const results = {};
    for (const name of outputs) { try { results[name] = qpdf.FS.readFile("/" + name); } catch { /* not written */ } }
    self.postMessage({ id, code, stdout: stdout.join("\n"), stderr: stderr.join("\n"), outputs: results }, Object.values(results).map((bytes) => bytes.buffer));
  } catch (error) {
    self.postMessage({ id, code: -1, stdout: "", stderr: String(error), outputs: {} });
  }
};
