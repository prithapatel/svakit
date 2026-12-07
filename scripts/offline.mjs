import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const output = "out";
const files = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).replaceAll("\\", "/"))
  // Host config (_headers) is never served, so it must not be precached.
  .filter((path) => !path.endsWith(".map") && !path.startsWith("out/offline/") && !["out/sw.js", "out/cache-manifest.js", "out/_headers"].includes(path))
  // The LaTeX engine (213 MB) is never part of "Save all": it is kept like any other file once the editor loads it.
  .filter((path) => !path.startsWith("out/latex/"))
  .sort();

// Next's static client requests dotted segment filenames. Also emit those
// names when the export places a route segment in nested directories.
for (const path of [...files]) {
  const segment = path.indexOf("/__next.");
  if (segment === -1 || !path.endsWith(".txt")) continue;
  const clientPath = path.slice(0, segment + 1) + path.slice(segment + 1).replaceAll("/", ".");
  if (clientPath === path) continue;
  await copyFile(path, clientPath);
  files.push(clientPath);
}

const hash = createHash("sha256");
for (const path of files) hash.update(path).update(await readFile(path));
const toUrl = (path) => path.slice(output.length).replace(/\/index\.html$/, "/");

// Light offline (public/sw.js): installing saves only the app's code and the home page; pages are saved as
// they're opened, and Settings can save every page of one language. Each language gets its own list, with
// the bytes it will take on the device and an estimate of the data it costs to download (sent compressed).
const locales = (await readdir(output, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && files.includes(output + "/" + entry.name + "/index.html") && files.includes(output + "/" + entry.name + "/tools/json-formatter/index.html"))
  .map((entry) => entry.name);
const localeOf = (path) => locales.find((code) => path.startsWith(output + "/" + code + "/"));
const isShell = (path) => path.startsWith(output + "/_next/") || path === output + "/index.html"
  || (!path.slice(output.length + 1).includes("/") && /\.(png|ico|svg|webmanifest|woff2)$/.test(path));
const measure = async (paths) => {
  let stored = 0, sent = 0;
  for (const path of paths) {
    const bytes = await readFile(path);
    stored += bytes.length;
    sent += /\.(wasm|png|jpe?g|woff2|ico)$/.test(path) ? bytes.length : gzipSync(bytes, { level: 6 }).length;
  }
  return { stored, sent };
};
await mkdir(join(output, "offline"), { recursive: true });
// Nothing is downloaded just for offline use until the visitor asks: "Save all" fetches the app's code plus
// every page of one language. (Pages they open are kept as they load, at no extra cost.)
const shellFiles = files.filter(isShell);
const english = [...shellFiles, ...files.filter((path) => !localeOf(path) && !isShell(path))];
await writeFile(join(output, "offline", "en.json"), JSON.stringify({ urls: english.map(toUrl), ...await measure(english) }));
for (const code of locales) {
  const pages = [...shellFiles, ...files.filter((path) => localeOf(path) === code)];
  await writeFile(join(output, "offline", code + ".json"), JSON.stringify({ urls: pages.map(toUrl), ...await measure(pages) }));
}
const manifest = { version: hash.digest("hex").slice(0, 16), locales: ["en", ...locales] };
await writeFile(join(output, "cache-manifest.js"), "self.SVAKIT_OFFLINE = " + JSON.stringify(manifest) + ";\n");
