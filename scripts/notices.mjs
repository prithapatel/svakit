// Writes out/licenses/third-party-notices.txt: the license of every production dependency (everything the site's
// code can include), plus Tailwind CSS, whose base styles are compiled into the CSS. Run after `next build`.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const paths = execSync("npm ls --omit=dev --all --parseable", { encoding: "utf8" })
  .split(/\r?\n/).filter(Boolean).slice(1); // the first line is this project
paths.push(join(root, "node_modules", "tailwindcss"));

const seen = new Map();
for (const path of paths) {
  const manifest = join(path, "package.json");
  if (!existsSync(manifest)) continue;
  const { name, version, license, licenses, author, repository } = JSON.parse(readFileSync(manifest, "utf8"));
  const key = `${name}@${version}`;
  // Next.js's server-side image optimizer and its native binaries never run in a static export.
  if (seen.has(key) || name === "sharp" || name.startsWith("@img/")) continue;
  const files = readdirSync(path).filter((file) => /^(licen[cs]e|copying|notice)(\.|$|-)/i.test(file)).sort();
  const text = files.map((file) => readFileSync(join(path, file), "utf8").trim()).join("\n\n");
  const type = (typeof license === "object" ? license?.type : license) ?? licenses?.map((entry) => entry.type ?? entry).join(" OR ") ?? "UNKNOWN";
  const source = typeof repository === "string" ? repository : repository?.url;
  seen.set(key, { name, version, type, text, author: typeof author === "string" ? author : author?.name, source });
}

const entries = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const missing = entries.filter((entry) => !entry.text);
const body = entries.map((entry) => [
  "-".repeat(78),
  `${entry.name} ${entry.version}`,
  `License: ${entry.type}`,
  entry.source && `Source: ${entry.source.replace(/^git\+/, "")}`,
  "",
  entry.text || `No license file is included in this package. It is distributed under ${entry.type}${entry.author ? `, copyright ${entry.author}` : ""}.`,
].filter((line) => line !== undefined && line !== null).join("\n")).join("\n\n");

const header = `Third-party software in Svakit

Svakit is MIT-licensed. Its production dependencies, listed below, keep their own licenses.
Fonts, word lists, and encoders that are not npm packages are credited in this folder: https://github.com/prithapatel/svakit/tree/main/public/licenses

${entries.length} packages.
`;
mkdirSync(join(root, "out", "licenses"), { recursive: true });
writeFileSync(join(root, "out", "licenses", "third-party-notices.txt"), header + "\n" + body + "\n");
console.log(`Third-party notices: ${entries.length} packages${missing.length ? `, ${missing.length} without a license file (named by their license field)` : ""}.`);
