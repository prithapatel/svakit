// LaTeX compiler worker for the LaTeX Editor (copied to public/latex-worker.js by scripts/latex-assets.mjs).
// Runs busytex (TeX Live 2023 in WebAssembly). Files over 20 MiB are stored in parts; they are joined here into
// Blob URLs, and busytex's data packages find them through BusytexPipeline.locateFile. Smaller data packages load
// from their own URLs only when a document needs them. Nothing leaves the browser.
/* global BusytexPipeline */

let pipeline = null;
let ready = null;

// The engine folder (public/latex/<version>/, cached for a year) is named in this worker's URL. The worker itself is
// served from /latex-worker.js with normal caching, so a new version of it reaches browsers right away.
const engineVersion = new URL(self.location.href).searchParams.get("engine") ?? "";
const base = new URL(`/latex/${encodeURIComponent(engineVersion)}/`, self.location.href).href;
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

// Files TeX writes for its next pass: references, contents lists, bookmarks, the bibliography, beamer's navigation.
const carried = /\.(aux|toc|lof|lot|out|bbl|nav|snm|vrb)$/i;
// TeX (or a package) asking for another pass.
const wantsRerun = /Rerun to get|Rerun LaTeX|Label\(s\) may have changed|There were undefined references|rerunfilecheck|has changed\.\s+Rerun/;

/** The helper files the last compile left in the project folder (busytex keeps them until the next compile). */
async function helperFiles() {
  const { FS } = await pipeline.Module;
  const found = [];
  const walk = (dir, prefix) => {
    for (const name of FS.readdir(dir)) {
      if (name === "." || name === ".." || (!prefix && name === "texmf")) continue;
      const path = `${dir}/${name}`;
      if (FS.isDir(FS.stat(path).mode)) walk(path, `${prefix}${name}/`);
      else if (carried.test(name)) found.push({ path: prefix + name, contents: FS.readFile(path, { encoding: "utf8" }) });
    }
  };
  try { walk(pipeline.project_dir, ""); } catch { /* Nothing written. */ }
  return found;
}

const sameFiles = (a, b) => a.length === b.length && a.every((file) => b.some((other) => other.path === file.path && other.contents === file.contents));

/**
 * One document, run like latexmk: each compile() is one pass, and the helper files it writes (.aux, .toc, .out, .bbl…)
 * go into the next, until they stop changing (at most 4 passes). Each pass is a separate compile() because busytex
 * starts every compile in a fresh folder, and because in this build TeX can't start again after BibTeX within one
 * compile() (it exits at once with no log); the first pass runs BibTeX when the document needs it, and the .bbl it
 * writes is carried like the other files. The helper files are also kept between compiles of the same project (as
 * they would be in a folder on disk), so after an edit one pass is usually enough.
 */
const kept = new Map();
// What BibTeX reads: the citations, database names and style in the .aux files.
const bibtexInput = (helpers) => helpers.filter((file) => file.path.endsWith(".aux"))
  .flatMap((file) => file.contents.split("\n").filter((line) => /^\\(citation|bibdata|bibstyle)\{/.test(line))).join("\n");
async function compileDocument(files, main, driver, verbose, packages, project) {
  const key = `${project}|${main}|${driver}`;
  const databases = files.filter((file) => /\.(bib|bst)$/i.test(file.path)).map((file) => `${file.path}\n${file.contents}`).join("\n");
  const run = async (start) => {
    let helpers = start;
    let result = null;
    const logs = [];
    // Like latexmk, BibTeX runs only when its input changed: no kept .bbl yet, an edited .bib, or different citations.
    let bibtex = !(start.some((file) => file.path.endsWith(".bbl")) && kept.get(key)?.databases === databases);
    for (let pass = 0; pass < 4; pass++) {
      const input = [...files.filter((file) => !helpers.some((helper) => helper.path === file.path)), ...helpers];
      // null lets busytex run BibTeX when the document has a bibliography; false skips it.
      result = await pipeline.compile(input, main, bibtex ? null : false, verbose, driver, packages);
      const ranBibtex = bibtex;
      bibtex = false;
      const steps = result.logs ?? [];
      logs.push(...steps);
      const written = await helperFiles();
      const bib = steps.findIndex(isBibtex);
      // The run after BibTeX that couldn't start: BibTeX's .bbl is in the folder, so the next pass finishes the job.
      const stoppedAfterBibtex = bib >= 0 && steps[bib].exit_code === 0 && steps[bib + 1] && steps[bib + 1].exit_code !== 0 && !steps[bib + 1].log;
      if (!result.pdf && !stoppedAfterBibtex) return { result, logs, helpers: [] };
      // New or removed citations after a pass without BibTeX: run it in the next pass.
      if (!ranBibtex && bibtexInput(written) !== bibtexInput(helpers) && /\\bibdata\{/.test(bibtexInput(written))) bibtex = true;
      const lastTex = steps.filter((step) => !isBibtex(step) && step.log).at(-1)?.log ?? "";
      // Done when the helper files are what this pass read, or when nothing was carried in and TeX asks for nothing
      // (a one-pass document). A table of contents changes its .toc without any warning, so changes alone rerun.
      const settled = sameFiles(written, helpers);
      helpers = written;
      if (result.pdf && !bibtex && (settled || (!wantsRerun.test(lastTex) && !written.some((file) => /\.(toc|lof|lot|nav|out)$/i.test(file.path))))) break;
    }
    return { result, logs, helpers };
  };
  let outcome = await run(kept.get(key)?.helpers ?? []);
  // Files kept from an earlier compile can break a pass (a package was removed, a label renamed): start clean once.
  if (!outcome.result.pdf && kept.has(key)) { kept.delete(key); outcome = await run([]); }
  if (outcome.result.pdf) kept.set(key, { helpers: outcome.helpers, databases }); else kept.delete(key);
  return { ...outcome.result, logs: outcome.logs };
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
      let result = await compileDocument(files, data.main, driver, verbose, null, data.project ?? "");
      // That scan only reads \usepackage lines, so classes (beamer) and packages loaded by other packages are missed.
      // On a missing .sty or .cls, compile once more with every bundle: busytex loads all of them when a \usepackage
      // names something no bundle provides, so the main file gets such a line after \end{document}, where TeX stops reading.
      const missing = /! LaTeX Error: File `([^']+)\.(sty|cls)' not found/.exec((result.logs ?? []).map((step) => step.log).join("\n"));
      if (!result.pdf && missing) {
        // A package that needs PGF without saying so in the document (a theme, a style) gets it on the retry.
        const retry = /^(pgf|tikz)/.test(missing[1]) ? await withPgf(files, true) : files;
        const everything = retry.map((file) => file.path === data.main && typeof file.contents === "string"
          ? { ...file, contents: `${file.contents}\n\\usepackage{svakit-load-every-bundle}\n` } : file);
        result = await compileDocument(everything, data.main, driver, verbose, null, data.project ?? "");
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
