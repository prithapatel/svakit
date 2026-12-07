// LaTeX compiler worker for the LaTeX Editor (copied to public/latex/<version>/ by scripts/latex-assets.mjs).
// Runs busytex (TeX Live 2023 in WebAssembly). Files over 20 MiB are stored in parts; they are joined here into
// Blob URLs, and busytex's data packages find them through BusytexPipeline.locateFile. Smaller data packages load
// from their own URLs only when a document needs them. Nothing leaves the browser.
/* global BusytexPipeline */

let pipeline = null;
let ready = null;

const base = new URL("./", self.location.href).href;
const post = (message, transfer) => self.postMessage(message, transfer ?? []);

async function joinParts(name, file, onBytes) {
  const chunks = [];
  for (let i = 0; i < file.parts; i++) {
    const response = await fetch(`${base}${name}.part${i}`);
    if (!response.ok) throw new Error(`Couldn't download the LaTeX engine (${response.status}).`);
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      onBytes(value.byteLength);
    }
  }
  return URL.createObjectURL(new Blob(chunks, { type: name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" }));
}

async function start() {
  const manifest = await (await fetch(`${base}manifest.json`)).json();
  const urls = {};
  const split = Object.entries(manifest.files).filter(([, file]) => file.parts > 1);
  const total = split.reduce((sum, [, file]) => sum + file.size, 0);
  let loaded = 0;
  post({ type: "progress", loaded, total });
  for (const [name, file] of split) {
    urls[name] = await joinParts(name, file, (bytes) => { loaded += bytes; post({ type: "progress", loaded, total }); });
  }
  for (const [name, file] of Object.entries(manifest.files)) if (file.parts === 1) urls[name] = base + name;

  self.importScripts(urls["busytex_pipeline.js"]);
  // Data package scripts ask for "<name>.data" by its base name.
  BusytexPipeline.locateFile = (name) => urls[name.split("/").pop()] ?? base + name;
  const packages = Object.keys(manifest.files).filter((name) => name.startsWith("ubuntu-") && name.endsWith(".js")).map((name) => urls[name]);
  await new Promise((resolve, reject) => {
    try {
      pipeline = new BusytexPipeline(urls["busytex.js"], urls["busytex.wasm"], packages, [urls["texlive-basic.js"]], ["./texmf"],
        () => {}, () => resolve(), true, BusytexPipeline.ScriptLoaderWorker);
    } catch (error) { reject(error); }
  });
  post({ type: "ready" });
}

// PGF/TikZ (not in busytex's bundles) as local package files, loaded once for documents that use it.
// Beamer is built on PGF, so beamer documents need it too.
let pgfFiles = null;
const usesPgf = (files) => files.some((file) => typeof file.contents === "string"
  && /\\usepackage(\[[^\]]*\])?\{[^}]*\b(tikz|pgf|pgfcore|pgffor|pgfkeys|pgfmath|pgfplots)\b[^}]*\}|\\usetikzlibrary|\\(RequirePackage|input)\{?\s*(tikz|pgf)|\\documentclass(\[[^\]]*\])?\{beamer\}/.test(file.contents));
async function withPgf(files, force = false) {
  if (!force && !usesPgf(files)) return files;
  pgfFiles ??= fetch(`${base}pgf.json`).then((response) => response.json());
  const extra = Object.entries(await pgfFiles).map(([path, contents]) => ({ path, contents }));
  return [...files.filter((file) => !file.path.startsWith("texmf/texmf-dist/tex/generic/pgf/") && !file.path.startsWith("texmf/texmf-dist/tex/latex/pgf/")), ...extra];
}

const isBibtex = (step) => /\bbibtex8\b/.test(step.cmd);

/**
 * One document: busytex's TeX → BibTeX → TeX → TeX run. In this build TeX can't start again after BibTeX within one
 * compile() (the run exits at once with no log), while a new compile() starts cleanly. So when that happens, the
 * remaining passes run as separate compiles, with the .bbl BibTeX wrote and each pass's .aux passed back in.
 */
async function compileDocument(files, main, driver, verbose, packages) {
  const result = await pipeline.compile(files, main, null, verbose, driver, packages);
  const steps = result.logs ?? [];
  const bib = steps.findIndex(isBibtex);
  const after = steps[bib + 1];
  if (result.pdf || bib < 1 || steps[bib].exit_code !== 0 || !steps[bib].aux || !after || after.exit_code === 0 || after.log) return result;
  const stem = main.replace(/\.tex$/i, "");
  const withBibliography = (aux) => [
    ...files.filter((file) => file.path !== `${stem}.bbl` && file.path !== `${stem}.aux`),
    { path: `${stem}.bbl`, contents: steps[bib].aux },
    { path: `${stem}.aux`, contents: aux },
  ];
  // Pass 2 reads the bibliography and writes its labels to the .aux; pass 3 resolves citations and references.
  const second = await pipeline.compile(withBibliography(steps[0].aux), main, false, verbose, driver, packages);
  const secondAux = (second.logs ?? []).find((step) => !isBibtex(step))?.aux;
  if (!secondAux) return { ...second, logs: [...steps.slice(0, bib + 1), ...(second.logs ?? [])] };
  const third = await pipeline.compile(withBibliography(secondAux), main, false, verbose, driver, packages);
  return { ...third, logs: [...steps.slice(0, bib + 1), ...(second.logs ?? []), ...(third.logs ?? [])] };
}

self.onmessage = async ({ data }) => {
  if (data.type === "start") {
    ready ??= start().catch((error) => { ready = null; post({ type: "error", message: String(error?.message ?? error) }); throw error; });
    return;
  }
  if (data.type === "compile") {
    try {
      ready ??= start();
      await ready;
      const driver = data.engine === "xetex" ? "xetex_bibtex8_dvipdfmx" : "pdftex_bibtex8";
      const verbose = data.verbose ?? BusytexPipeline.VerboseSilent;
      // busytex picks bundles from \usepackage lines only, so a beamer document gets a hint naming beamerarticle (in the
      // same bundle as beamer.cls) after \end{document}, where TeX stops reading. That avoids a failed first pass.
      const hinted = data.files.map((file) => file.path === data.main && typeof file.contents === "string" && /\\documentclass(\[[^\]]*\])?\{beamer\}/.test(file.contents)
        ? { ...file, contents: `${file.contents}\n\\usepackage{beamerarticle}\n` } : file);
      const files = await withPgf(hinted);
      // null: busytex picks package bundles from the main file's \usepackage lines (its default, [], loads none).
      let result = await compileDocument(files, data.main, driver, verbose, null);
      // That scan only reads \usepackage lines, so classes (beamer) and packages loaded by other packages are missed.
      // On a missing .sty or .cls, compile once more with every bundle: busytex loads all of them when a \usepackage
      // names something no bundle provides, so the main file gets such a line after \end{document}, where TeX stops reading.
      const missing = /! LaTeX Error: File `([^']+)\.(sty|cls)' not found/.exec((result.logs ?? []).map((step) => step.log).join("\n"));
      if (!result.pdf && missing) {
        // A package that needs PGF without saying so in the document (a theme, a style) gets it on the retry.
        const retry = /^(pgf|tikz)/.test(missing[1]) ? await withPgf(files, true) : files;
        const everything = retry.map((file) => file.path === data.main && typeof file.contents === "string"
          ? { ...file, contents: `${file.contents}\n\\usepackage{svakit-load-every-bundle}\n` } : file);
        result = await compileDocument(everything, data.main, driver, verbose, null);
      }
      const pdf = result.pdf ? result.pdf.slice().buffer : null;
      // The last TeX pass's log (earlier passes warn about references that later passes resolve), BibTeX's report
      // when it warned, and the output of a step that failed.
      const steps = result.logs ?? [];
      const tex = steps.filter((step) => !isBibtex(step) && step.log);
      const bibtex = steps.find((step) => isBibtex(step) && /Warning--|error message/i.test(step.log ?? ""));
      const failed = steps.find((step) => step.exit_code !== 0 && !(isBibtex(step) && step.exit_code === 2));
      const log = [tex.at(-1)?.log ?? result.log ?? "", bibtex ? `BibTeX:\n${bibtex.log}` : "",
        failed && !failed.log ? `$ ${failed.cmd}\nExit code ${failed.exit_code}\n${[failed.stdout, failed.stderr].filter(Boolean).join("\n").slice(-6000)}` : ""].filter(Boolean).join("\n\n");
      post({ type: "result", id: data.id, pdf, log, exitCode: result.exit_code }, pdf ? [pdf] : []);
    } catch (error) {
      post({ type: "result", id: data.id, pdf: null, log: String(error?.stack ?? error), exitCode: -1 });
    }
  }
};
