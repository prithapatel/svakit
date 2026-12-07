// The LaTeX Editor's engine: busytex (TeX Live 2023 compiled to WebAssembly, https://github.com/busytex/busytex).
// Its release files are too large for git (one is 104 MB), so they are downloaded here, checked against the pinned
// SHA-256 hashes, cached in node_modules/.cache, and copied to public/latex/<version>/. Files over 20 MiB are split
// into parts so every file fits any static host; app's worker (scripts/latex-worker.js) joins them again.
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { latexEngineVersion as latexVersion } from "../lib/latex.ts";
const release = "https://github.com/busytex/busytex/releases/download/build_wasm_4499aa69fd3cf77ad86a47287d9a5193cf5ad993_7936974349_1/";
const files = {
  "busytex.wasm": "a7785b59bfddb8667e7738443f111430e3ee2bd3ec0c1c26629267849e091415",
  "busytex.js": "f381d9ba816d9a4389d429f54fe85f13396aa2f822973d9b66e1f527ced3434b",
  "busytex_pipeline.js": "f8741cfd1fb0ac3c11daeee8386bc024f59d8b14c3000ad64b9c00dce7d61265",
  "texlive-basic.js": "23cc4ce427d27d555fe2a050b97ff8c95bb331425018e9159130e74b62373ff1",
  "texlive-basic.data": "c955651ca293f09b2e57d6360fa2cb61ad710b4ae51e9fbc04b049477a8aeb71",
  "ubuntu-texlive-latex-base.js": "807f0bfbe66ff919c1799737acd751dfba6c1ca2afd8d71db2bb30c3c5c62144",
  "ubuntu-texlive-latex-base.data": "0dd2dfaaa2e6a9674090cbf8cf3a01419ce37063080f762aee0d82ad7263ead8",
  "ubuntu-texlive-latex-recommended.js": "bbd975921a74adae9119988ae8a740ca9f4837db772061d313c67729fba1d9ee",
  "ubuntu-texlive-latex-recommended.data": "fa9a03f928a0af0e9c5a24e2ce2956e64db9d580dd2c3a7517176aac16dc9006",
  "ubuntu-texlive-latex-extra.js": "a99a68b79e6a93f3ca9d94f46afe8a62e7e06b6d4c5e90a705ec15fc42d8ecda",
  "ubuntu-texlive-latex-extra.data": "fb4dc0440f4b2bd2d5138dbb5689e6a33cd20c9704934422436cb97af5d623c4",
  "ubuntu-texlive-fonts-recommended.js": "708f60e5fc46b64204e8361a0d0939b3f8f0713f9b7fae379baa67e5dbe0c37a",
  "ubuntu-texlive-fonts-recommended.data": "3154397a58db2ac62d6bcf99e44786c6ea62cc31c2343adc42d51f2088b6a3f1",
  "ubuntu-texlive-science.js": "cf6ddcc894f0b8a5a9493286edc8abba67280041c21cdfa51d7dadffea85c19a",
  "ubuntu-texlive-science.data": "23c5decd471c214f1a4d16eabe02f2fe1a0b5aee94a8708713d03c4616cd5d61",
};
const partSize = 20 * 1048576;
// PGF/TikZ is not in busytex's package bundles; TeX Live 2023 shipped PGF 3.1.10 (LPPL 1.3c or GPL 2).
const pgf = { url: "https://github.com/pgf-tikz/pgf/releases/download/3.1.10/pgf_3.1.10.tds.zip", name: "pgf_3.1.10.tds.zip", sha256: "a0cb887e3f958c6de1f43de73156a1318df305adb582a148f86556e79266385e" };

const cacheDir = new URL(`../node_modules/.cache/svakit-latex/${latexVersion}/`, import.meta.url);
const outDir = new URL(`../public/latex/${latexVersion}/`, import.meta.url);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function cached(name, url = release + name, hash = files[name]) {
  const path = new URL(name, cacheDir);
  try {
    const bytes = await readFile(path);
    if (sha256(bytes) === hash) return bytes;
  } catch { /* Not cached yet. */ }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`LaTeX engine: ${name} could not be downloaded (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== hash) throw new Error(`LaTeX engine: ${name} does not match its pinned SHA-256.`);
  await writeFile(path, bytes);
  return bytes;
}

await mkdir(cacheDir, { recursive: true });
await rm(new URL("../public/latex/", import.meta.url), { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
const manifest = { version: latexVersion, files: {} };
for (const name of Object.keys(files)) {
  const bytes = await cached(name);
  const parts = Math.max(1, Math.ceil(bytes.length / partSize));
  if (parts === 1) await writeFile(new URL(name, outDir), bytes);
  else for (let i = 0; i < parts; i++) await writeFile(new URL(`${name}.part${i}`, outDir), bytes.subarray(i * partSize, (i + 1) * partSize));
  manifest.files[name] = { size: bytes.length, parts, sha256: files[name] };
}
// PGF/TikZ as local package files (texmf/texmf-dist/tex/..., busytex adds <local>/texmf-dist to TEXMFDIST), fetched by the worker only for documents that use it.
const pgfZip = unzipSync(await cached(pgf.name, pgf.url, pgf.sha256));
const pgfFiles = Object.fromEntries(Object.entries(pgfZip).filter(([path]) => /^tex\/(generic|latex)\/pgf\/.+[^/]$/.test(path))
  .map(([path, bytes]) => ["texmf/texmf-dist/" + path, new TextDecoder().decode(bytes)]));
await writeFile(new URL("pgf.json", outDir), JSON.stringify(pgfFiles));
manifest.pgf = { file: "pgf.json", files: Object.keys(pgfFiles).length };
await writeFile(new URL("manifest.json", outDir), JSON.stringify(manifest, null, 1));
// The worker is our code and changes between releases, so it lives outside the year-cached engine folder.
await copyFile(new URL("latex-worker.js", import.meta.url), new URL("../public/latex-worker.js", import.meta.url));
const total = Object.values(manifest.files).reduce((sum, file) => sum + file.size, 0);
console.log(`LaTeX engine ${latexVersion}: ${Object.keys(files).length} files, ${(total / 1048576).toFixed(0)} MB`);
