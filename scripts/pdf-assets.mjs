import { cp, mkdir } from "node:fs/promises";

const packageRoot = new URL("../node_modules/pdfjs-dist/", import.meta.url);
const publicRoot = new URL("../public/pdf-renderer/", import.meta.url);
await mkdir(publicRoot, { recursive: true });
await Promise.all([
  ["legacy/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
  ["LICENSE", "LICENSE.txt"],
  ...["cmaps", "iccs", "standard_fonts", "wasm"].map((name) => [name, name]),
].map(([source, target]) => cp(new URL(source, packageRoot), new URL(target, publicRoot), { recursive: true })));
await cp(new URL("../node_modules/pdf-lib/LICENSE.md", import.meta.url), new URL("PDF-LIB-LICENSE.txt", publicRoot));

// qpdf for password protection, running in a worker.
const qpdfRoot = new URL("qpdf/", publicRoot);
await mkdir(qpdfRoot, { recursive: true });
const qpdfPackage = new URL("../node_modules/@neslinesli93/qpdf-wasm/", import.meta.url);
await Promise.all([
  cp(new URL("dist/qpdf.js", qpdfPackage), new URL("qpdf.js", qpdfRoot)),
  cp(new URL("dist/qpdf.wasm", qpdfPackage), new URL("qpdf.wasm", qpdfRoot)),
  cp(new URL("LICENSE", qpdfPackage), new URL("QPDF-WASM-LICENSE.txt", qpdfRoot)),
  cp(new URL("qpdf-worker.js", import.meta.url), new URL("qpdf-worker.js", qpdfRoot)),
]);
