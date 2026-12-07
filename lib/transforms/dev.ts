import * as crypto from "../dev/crypto.ts";
import * as net from "../dev/net.ts";
import * as web from "../dev/web.ts";
import * as http from "../dev/http.ts";
import * as data from "../dev/data.ts";
import { rowsToSql } from "./json-tools.ts";
import type { Dialect } from "./json-tools.ts";
import { TransformError } from "./encode.ts";
import type { TransformSpec, Values } from "./index.ts";

const s = (value: Values[string]) => String(value);
const b = (value: Values[string]) => value === true || value === "true";
/** Re-throws plain errors from the dev libraries as TransformErrors so the UI shows them. */
const wrap = <T>(work: () => T) => { try { return work(); } catch (error) { if (error instanceof TransformError) throw error; throw new TransformError(error instanceof Error ? error.message : String(error)); } };
const regexOptions = [
  { id: "pattern", label: "Regular expression", type: "text" as const, default: "", placeholder: "e.g. [\\w.+-]+@[\\w-]+\\.\\w+" },
  { id: "flags", label: "Flags", type: "text" as const, default: "gi" },
];

export const devTransforms: Record<string, TransformSpec> = {
  "hash-generator": {
    run: (input, v) => crypto.hashReport(input, { algorithm: s(v.algorithm), key: s(v.key), upper: b(v.upper) }), output: "Hashes",
    options: [{ id: "algorithm", label: "Algorithm", type: "select", choices: [["all", "All"], ...crypto.hashNames.map((name) => [name, name] as const)], default: "all" },
      { id: "key", label: "HMAC key (optional)", type: "text", default: "", placeholder: "Leave empty for a plain hash" }, { id: "upper", label: "Uppercase", type: "toggle", default: false }],
    sample: "The quick brown fox jumps over the lazy dog",
  },
  "jwt-decoder": {
    run: (input) => wrap(() => crypto.jwtReport(input)), report: true, output: "Decoded token",
    sample: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFuYSBEZXYiLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3MzU2ODk2MDAsImV4cCI6MTczNTY5MzIwMH0.signature-not-checked",
  },
  "url-parser": { run: (input) => wrap(() => web.urlReport(input)), report: true, output: "Parts", sample: "https://user@shop.example.com:8443/products/shoes/running?color=blue&size=42&utm_source=news#reviews" },
  "query-string-parser": { run: (input) => wrap(() => web.queryToJson(input)), extension: "json", sample: "https://example.com/search?q=coffee+beans&sort=price&tag[]=organic&tag[]=fair-trade&page=2" },
  "url-cleaner": {
    run: (input, v) => web.cleanUrls(input, { onlyUtm: false, dropHash: b(v.dropHash) }), options: [{ id: "dropHash", label: "Also remove #fragment", type: "toggle", default: false }],
    sample: "https://example.com/article?id=42&utm_source=twitter&utm_medium=social&fbclid=IwAR0abc\nhttps://www.amazon.com/Some-Product-Name/dp/B08N5WRWNW/ref=sr_1_3?keywords=x&qid=1&th=1",
  },
  "utm-cleaner": { run: (input) => web.cleanUrls(input, { onlyUtm: true, dropHash: false }), sample: "https://example.com/pricing?plan=pro&utm_source=newsletter&utm_medium=email&utm_campaign=spring" },
  "github-url-parser": { run: (input) => wrap(() => web.githubReport(input)), report: true, output: "Parts", sample: "https://github.com/vercel/next.js/blob/canary/packages/next/package.json" },
  "ip-converter": { run: (input) => wrap(() => net.ipv4Report(input)), report: true, output: "Formats", sample: "192.168.1.10\n3232235786\n0x08080808" },
  "subnet-calculator": { run: (input) => wrap(() => net.subnetReport(input)), report: true, output: "Subnet", sample: "192.168.10.77/26\n10.0.0.1 255.255.240.0" },
  "cidr-splitter": {
    run: (input, v) => wrap(() => net.splitCidr(input, s(v.by) as "prefix", Number(v.amount))), output: "Subnets",
    options: [{ id: "by", label: "Split into", type: "select", choices: [["count", "This many parts"], ["prefix", "Subnets of prefix /n"]], default: "count" }, { id: "amount", label: "Number", type: "number", min: 1, max: 4096, default: 4 }],
    sample: "10.20.0.0/22",
  },
  "ip-range-to-cidr": { run: (input) => wrap(() => net.rangeReport(input)), output: "CIDR blocks", sample: "192.168.1.10 - 192.168.1.40" },
  "ipv6-calculator": { run: (input) => wrap(() => net.ipv6Report(input)), report: true, output: "Details", sample: "2001:0db8:0000:0000:0000:ff00:0042:8329/64\n::ffff:192.0.2.128" },
  "cron-helper": {
    run: (input, v) => wrap(() => web.cronReport(input, Number(v.count))), report: true, output: "Schedule",
    options: [{ id: "count", label: "Show next runs", type: "number", min: 1, max: 50, default: 8 }], sample: "30 9 * * 1-5",
  },
  "regex-match-extractor": {
    run: (input, v) => wrap(() => web.extractMatches(input, { pattern: s(v.pattern), flags: s(v.flags), group: Number(v.group), unique: b(v.unique), separator: s(v.separator) })),
    options: [{ ...regexOptions[0], default: "[\\w.+-]+@[\\w-]+\\.[\\w.]+" }, regexOptions[1], { id: "group", label: "Capture group (0 = whole match)", type: "number", min: 0, max: 20, default: 0 }, { id: "unique", label: "Remove duplicates", type: "toggle", default: true },
      { id: "separator", label: "Put each match", type: "select", choices: [["newline", "On its own line"], ["comma", "Comma separated"], ["tab", "Tab separated"], ["space", "Space separated"]], default: "newline" }],
    sample: "Contact ana@example.com or support@help.example.org.\nCC: ana@example.com, bo@mail.co",
  },
  "regex-splitter": {
    run: (input, v) => wrap(() => web.splitByRegex(input, { pattern: s(v.pattern), flags: s(v.flags), trim: b(v.trim), dropEmpty: b(v.dropEmpty) })),
    options: [{ ...regexOptions[0], default: "[,;|]\\s*" }, { ...regexOptions[1], default: "" }, { id: "trim", label: "Trim each part", type: "toggle", default: true }, { id: "dropEmpty", label: "Drop empty parts", type: "toggle", default: true }],
    sample: "apples, pears;bananas | kiwis,, plums",
  },
  "semver-parser": {
    run: async (input) => {
      const semver = (await import("semver")).default;
      return input.split("\n").filter((line) => line.trim()).map((line) => {
        const parsed = semver.parse(line.trim(), { loose: true });
        if (!parsed) return `${line.trim()}\n  ✗ Not a valid version${semver.coerce(line) ? ` (closest valid: ${semver.coerce(line)!.version})` : ""}`;
        return [`${parsed.version}`, `  Major:       ${parsed.major}`, `  Minor:       ${parsed.minor}`, `  Patch:       ${parsed.patch}`, `  Pre-release: ${parsed.prerelease.join(".") || "none"}`, `  Build:       ${parsed.build.join(".") || "none"}`, `  Stable:      ${parsed.prerelease.length || parsed.major === 0 ? "no" : "yes"}`].join("\n");
      }).join("\n\n");
    },
    report: true, output: "Parts", sample: "2.14.0-beta.3+build.789\nv1.2.3\n1.2",
  },
  "semver-calculator": {
    run: async (input, v) => {
      const semver = (await import("semver")).default;
      const versions = input.split(/[\s,]+/).filter(Boolean);
      const valid = versions.filter((version) => semver.valid(version)), invalid = versions.filter((version) => !semver.valid(version));
      const range = s(v.range).trim();
      if (range && !semver.validRange(range)) throw new TransformError(`“${range}” isn’t a valid range. Try ^1.2.0, ~1.4, >=2 <3, or 1.x.`);
      const sorted = semver.sort([...valid]);
      const lines: string[] = [];
      if (range) {
        const matching = sorted.filter((version) => semver.satisfies(version, range));
        lines.push(`Range ${range} means: ${semver.validRange(range)}`, `Matches ${matching.length} of ${valid.length}: ${matching.join(", ") || "none"}`, `Highest match: ${semver.maxSatisfying(valid, range) ?? "none"}`, "");
      }
      lines.push(`Sorted: ${sorted.join(", ")}`);
      if (sorted.length) {
        const latest = sorted[sorted.length - 1];
        lines.push(`Latest: ${latest}`, "", `Next versions after ${latest}:`, ...(["patch", "minor", "major", "prerelease"] as const).map((kind) => `  ${kind.padEnd(10)} ${semver.inc(latest, kind, "beta")}`));
      }
      if (invalid.length) lines.push("", `Skipped (not valid versions): ${invalid.join(", ")}`);
      return lines.join("\n");
    },
    options: [{ id: "range", label: "Check against range (optional)", type: "text", default: "^1.4.0", placeholder: "^1.2.0" }], report: true, output: "Result",
    sample: "1.4.0 1.10.2 1.5.0-rc.1 2.0.0 1.4.9 0.9.1",
  },

  "curl-converter": {
    run: (input, v) => wrap(() => http.generators[s(v.target) as http.Target](http.parseCurl(input))), output: "Code",
    options: [{ id: "target", label: "Convert to", type: "select", choices: [["fetch", "JavaScript fetch()"], ["axios", "Axios"], ["python", "Python requests"], ["httpie", "HTTPie"], ["curl", "cURL (tidied)"]], default: "fetch" }],
    sample: `curl 'https://api.example.com/v1/orders?status=open' \\n  -H 'Authorization: Bearer sk_test_123' \\n  -H 'Content-Type: application/json' \\n  --data-raw '{"item":"coffee","quantity":2}'`,
  },
  "user-agent": { run: (input) => input.split("\n").filter((line) => line.trim()).map((line) => { const ua = data.parseUserAgent(line); return [`Browser:  ${ua.browser} ${ua.version}`, `Engine:   ${ua.engine}`, `System:   ${ua.os} ${ua.osVersion}`.trimEnd(), `Device:   ${ua.device}`, ...(ua.bot ? [`Bot:      ${ua.bot}`] : [])].join("\n"); }).join("\n\n"), report: true, output: "Details", sample: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1\nMozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70" },
  "number-base-converter": {
    run: (input, v) => wrap(() => data.baseReport(input, v.base === "auto" ? "auto" : Number(v.base), b(v.group))), report: true, output: "Conversions",
    options: [{ id: "base", label: "Input base", type: "select", choices: [["auto", "Detect (0x, 0o, 0b, or decimal)"], ["10", "Decimal (10)"], ["16", "Hexadecimal (16)"], ["8", "Octal (8)"], ["2", "Binary (2)"], ["36", "Base 36"]], default: "auto" }, { id: "group", label: "Group digits", type: "toggle", default: true }],
    sample: "255\n0xDEADBEEF\n0b101010",
  },
  "unicode-inspector": { run: (input) => data.unicodeReport(input), report: true, output: "Characters", sample: "Café ☕ 👋🏽 — “quotes” ​(zero-width space)" },
  "whitespace-visualizer": { run: (input) => data.visualizeWhitespace(input), report: true, output: "Visible whitespace", sample: "function hello() {\n\treturn \"hi\";   \n}\r\nNon-breaking space and a zero​width space." },
  "json-path": {
    run: (input, v) => { const root = JSON.parse(input); const matches = wrap(() => data.queryJsonPath(root, s(v.path))); return matches.length ? matches.map((match) => `${match.path}\n${JSON.stringify(match.value, null, 2)}`).join("\n\n") : "No matches."; },
    options: [{ id: "path", label: "JSONPath expression", type: "text", default: "$.store.book[?(@.price < 15)].title" }], report: true, output: "Matches",
    sample: JSON.stringify({ store: { book: [{ title: "Sayings of the Century", author: "Nigel Rees", price: 8.95 }, { title: "Sword of Honour", author: "Evelyn Waugh", price: 12.99 }, { title: "Moby Dick", author: "Herman Melville", price: 22.5, isbn: "0-553-21311-3" }], bicycle: { color: "red", price: 199 } } }, null, 2),
  },
  "git-branch-name": {
    run: (input, v) => data.branchName(input, { prefix: s(v.prefix), ticket: s(v.ticket), separator: s(v.separator), maxLength: Number(v.max), lowercase: b(v.lowercase) }),
    options: [{ id: "prefix", label: "Type", type: "select", choices: [["feature", "feature/"], ["fix", "fix/"], ["bugfix", "bugfix/"], ["hotfix", "hotfix/"], ["chore", "chore/"], ["docs", "docs/"], ["refactor", "refactor/"], ["release", "release/"], ["", "No prefix"]], default: "feature" },
      { id: "ticket", label: "Ticket (optional)", type: "text", default: "", placeholder: "PROJ-123" }, { id: "separator", label: "Separator", type: "select", choices: [["-", "Hyphen"], ["_", "Underscore"]], default: "-" },
      { id: "max", label: "Maximum length (0 = none)", type: "number", min: 0, max: 200, default: 60 }, { id: "lowercase", label: "Lowercase", type: "toggle", default: true }],
    sample: "Add dark mode to the settings page\nFix crash when uploading HEIC photos",
  },
  "sql-insert-generator": {
    run: (input, v) => wrap(() => rowsToSql(data.rowsFromTable(input), { table: s(v.table) || "items", dialect: s(v.dialect) as Dialect, create: b(v.create), batch: b(v.batch) })), extension: "sql",
    options: [{ id: "table", label: "Table name", type: "text", default: "customers" }, { id: "dialect", label: "SQL dialect", type: "select", choices: [["postgresql", "PostgreSQL"], ["mysql", "MySQL / MariaDB"], ["sqlserver", "SQL Server"], ["sqlite", "SQLite"]], default: "postgresql" }, { id: "create", label: "Include CREATE TABLE", type: "toggle", default: false }, { id: "batch", label: "One INSERT with many rows", type: "toggle", default: true }],
    input: "Rows (paste from a spreadsheet, CSV, or JSON)", sample: "id\tname\temail\tvip\n1\tAna Silva\tana@example.com\ttrue\n2\tBen O'Neil\tben@example.com\tfalse",
  },
};
