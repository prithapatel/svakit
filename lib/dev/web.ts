// URLs, query strings, cron expressions, and regular expressions.

function parseUrl(input: string) {
  const text = input.trim();
  try { return new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : "https://" + text); }
  catch { throw new Error("This isn’t a valid URL."); }
}

export function urlReport(input: string) {
  if (!input.trim()) return "";
  const url = parseUrl(input);
  const params = [...url.searchParams];
  const rows = [
    ["Protocol", url.protocol], ["Username", url.username], ["Password", url.password ? "•".repeat(url.password.length) : ""], ["Host", url.hostname], ["Port", url.port || "(default)"],
    ["Origin", url.origin], ["Path", decodeURIComponent(url.pathname)], ["Query", url.search], ["Fragment", url.hash ? decodeURIComponent(url.hash) : ""],
  ].filter(([, value]) => value);
  const lines = rows.map(([label, value]) => `${label.padEnd(10)} ${value}`);
  if (url.pathname.length > 1) lines.push("", "Path segments", ...url.pathname.split("/").filter(Boolean).map((segment, index) => `  ${index + 1}. ${decodeURIComponent(segment)}`));
  if (params.length) lines.push("", `Query parameters (${params.length})`, ...params.map(([key, value]) => `  ${key} = ${value}`));
  return lines.join("\n");
}

export function queryToJson(input: string) {
  const text = input.trim();
  if (!text) return "";
  const query = text.includes("?") ? text.slice(text.indexOf("?") + 1).split("#")[0] : text.replace(/^[?#]/, "");
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const name = key.replace(/\[\]$/, "");
    const existing = out[name];
    if (existing === undefined) out[name] = key.endsWith("[]") ? [value] : value;
    else out[name] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return JSON.stringify(out, null, 2);
}

export function buildQuery(pairs: [string, string][], base: string) {
  const params = new URLSearchParams();
  for (const [key, value] of pairs) if (key.trim()) params.append(key.trim(), value);
  const query = params.toString();
  if (!base.trim()) return query ? "?" + query : "";
  try {
    const url = parseUrl(base);
    for (const [key, value] of params) url.searchParams.append(key, value);
    return url.toString();
  } catch { return base + (query ? (base.includes("?") ? "&" : "?") + query : ""); }
}

// Tracking parameters from analytics and ad platforms. Matching is by exact name or prefix (utm_*).
const trackingExact = new Set(["fbclid", "gclid", "dclid", "gbraid", "wbraid", "msclkid", "yclid", "twclid", "ttclid", "li_fat_id", "mc_cid", "mc_eid", "_hsenc", "_hsmi", "hsCtaTracking", "igshid", "igsh", "si", "s_cid", "mkt_tok", "oly_anon_id", "oly_enc_id", "vero_id", "wickedid", "_ga", "_gl", "ref_src", "ref_url", "spm", "scm", "cmpid", "srsltid"]);
const trackingPrefixes = ["utm_", "pk_", "mtm_", "piwik_", "hsa_", "ga_"];
const isTracking = (key: string) => trackingExact.has(key) || trackingPrefixes.some((prefix) => key.toLowerCase().startsWith(prefix));

/** Removes tracking parameters from each URL (one per line). With `onlyUtm`, only utm_* are removed. */
export function cleanUrls(input: string, options: { onlyUtm: boolean; dropHash: boolean }) {
  return input.split(/\n/).map((line) => {
    if (!line.trim()) return line;
    let url: URL;
    try { url = parseUrl(line); } catch { return line; }
    for (const key of [...url.searchParams.keys()]) if (options.onlyUtm ? key.toLowerCase().startsWith("utm_") : isTracking(key)) url.searchParams.delete(key);
    if (options.dropHash) url.hash = "";
    // Amazon product links: keep only /dp/ID.
    if (!options.onlyUtm && /(^|\.)amazon\.[a-z.]+$/.test(url.hostname)) { const id = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/.exec(url.pathname)?.[1]; if (id) { url.pathname = "/dp/" + id; url.search = ""; } }
    return url.toString().replace(/\?$/, "");
  }).join("\n");
}

export function buildUtm(base: string, fields: Record<"source" | "medium" | "campaign" | "term" | "content" | "id", string>, lowercase: boolean) {
  const url = parseUrl(base);
  for (const [key, value] of Object.entries(fields)) {
    const clean = value.trim();
    url.searchParams.delete("utm_" + key);
    if (clean) url.searchParams.set("utm_" + key, lowercase ? clean.toLowerCase().replace(/\s+/g, "_") : clean);
  }
  return url.toString();
}

export function githubReport(input: string) {
  if (!input.trim()) return "";
  const text = input.trim().replace(/^git\+/, "");
  const ssh = /^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/.exec(text);
  const url = ssh ? null : parseUrl(text);
  if (url && !/(^|\.)github(usercontent)?\.com$/.test(url.hostname)) throw new Error("This isn’t a GitHub URL.");
  let owner = "", repo = "", kind = "Repository", ref = "", path = "", number = "";
  if (ssh) [owner, repo] = [ssh[1], ssh[2]];
  else if (url!.hostname === "raw.githubusercontent.com") { const parts = url!.pathname.split("/").filter(Boolean); [owner, repo, ref] = parts; path = parts.slice(3).join("/"); kind = "Raw file"; }
  else {
    const parts = url!.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    [owner, repo] = parts; repo = (repo ?? "").replace(/\.git$/, "");
    const section = parts[2];
    if (section === "blob" || section === "tree") { kind = section === "blob" ? "File" : "Folder"; ref = parts[3] ?? ""; path = parts.slice(4).join("/"); }
    else if (section === "issues" || section === "pull" || section === "discussions") { kind = { issues: "Issue", pull: "Pull request", discussions: "Discussion" }[section]; number = parts[3] ?? ""; }
    else if (section === "commit") { kind = "Commit"; ref = parts[3] ?? ""; }
    else if (section === "releases") { kind = "Release"; ref = parts[4] ?? ""; }
    else if (!repo) kind = "User or organization";
  }
  const lines = [`Type:     ${kind}`, `Owner:    ${owner}`];
  if (repo) lines.push(`Repo:     ${repo}`);
  if (ref) lines.push(`Ref:      ${ref}`);
  if (path) lines.push(`Path:     ${path}`);
  if (number) lines.push(`Number:   #${number}`);
  if (repo) {
    lines.push("", `Web:      https://github.com/${owner}/${repo}`, `Clone:    https://github.com/${owner}/${repo}.git`, `SSH:      git@github.com:${owner}/${repo}.git`, `API:      https://api.github.com/repos/${owner}/${repo}`);
    if (path && (kind === "File" || kind === "Raw file")) lines.push(`Raw:      https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${path}`);
  }
  return lines.join("\n");
}

// ---------- Cron ----------

const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const dayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const fieldSpecs = [
  { name: "minute", min: 0, max: 59 }, { name: "hour", min: 0, max: 23 }, { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12, names: monthNames }, { name: "day of week", min: 0, max: 7, names: dayNames },
] as const;
const macros: Record<string, string> = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };

export type Cron = { fields: number[][]; anyDay: boolean; anyWeekday: boolean; source: string };
export function parseCron(expression: string): Cron {
  const source = macros[expression.trim().toLowerCase()] ?? expression.trim();
  const parts = source.split(/\s+/);
  if (parts.length !== 5) throw new Error("Use five fields: minute hour day-of-month month day-of-week (or a macro like @daily).");
  const fields = parts.map((part, index) => {
    const spec = fieldSpecs[index], values = new Set<number>();
    for (const piece of part.split(",")) {
      const [range, stepText] = piece.split("/");
      const step = stepText === undefined ? 1 : Number(stepText);
      if (!Number.isInteger(step) || step < 1) throw new Error(`“${piece}” has an invalid step in the ${spec.name} field.`);
      const value = (text: string) => {
        const named = "names" in spec ? spec.names.indexOf(text.toLowerCase() as never) : -1;
        const number = named >= 0 ? named + (index === 3 ? 1 : 0) : Number(text);
        if (!Number.isInteger(number) || number < spec.min || number > spec.max) throw new Error(`“${text}” is out of range for ${spec.name} (${spec.min}–${spec.max}).`);
        return number;
      };
      let [from, to] = [spec.min as number, spec.max as number];
      if (range !== "*") { const [a, b] = range.split("-"); from = value(a); to = b === undefined ? (stepText === undefined ? from : spec.max) : value(b); }
      if (to < from) throw new Error(`“${piece}” runs backwards in the ${spec.name} field.`);
      for (let n = from; n <= to; n += step) values.add(index === 4 && n === 7 ? 0 : n);
    }
    return [...values].sort((a, b) => a - b);
  });
  return { fields, anyDay: parts[2] === "*", anyWeekday: parts[4] === "*", source };
}

/** Next run times. Like cron, if both day fields are restricted, a day matching either one runs. */
export function nextRuns(cron: Cron, from: Date, count: number) {
  const runs: Date[] = [];
  const date = new Date(from.getTime());
  date.setSeconds(0, 0); date.setMinutes(date.getMinutes() + 1);
  const [minutes, hours, days, months, weekdays] = cron.fields;
  for (let guard = 0; runs.length < count && guard < 500_000; guard++) {
    if (!months.includes(date.getMonth() + 1)) { date.setMonth(date.getMonth() + 1, 1); date.setHours(0, 0, 0, 0); continue; }
    const dayOk = days.includes(date.getDate()), weekdayOk = weekdays.includes(date.getDay());
    const matchesDay = cron.anyDay && cron.anyWeekday ? true : cron.anyDay ? weekdayOk : cron.anyWeekday ? dayOk : dayOk || weekdayOk;
    if (!matchesDay) { date.setDate(date.getDate() + 1); date.setHours(0, 0, 0, 0); continue; }
    if (!hours.includes(date.getHours())) { date.setHours(date.getHours() + 1, 0, 0, 0); continue; }
    if (!minutes.includes(date.getMinutes())) { date.setMinutes(date.getMinutes() + 1, 0, 0); continue; }
    runs.push(new Date(date.getTime()));
    date.setMinutes(date.getMinutes() + 1);
  }
  return runs;
}

const ordinal = (n: number) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
const list = (items: string[]) => items.length <= 1 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
const time = (hour: number, minute: number) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

/** A plain-English description, such as "At 09:30, Monday through Friday". */
export function describeCron(cron: Cron) {
  const [minutes, hours, days, months, weekdays] = cron.fields;
  const parts = cron.source.split(/\s+/);
  const full = (values: number[], index: number) => values.length === fieldSpecs[index].max - fieldSpecs[index].min + 1 - (index === 4 ? 1 : 0);
  let when: string;
  const step = (part: string) => /^\*\/(\d+)$/.exec(part)?.[1];
  if (full(minutes, 0) && full(hours, 1)) when = "Every minute";
  else if (step(parts[0]) && full(hours, 1)) when = `Every ${step(parts[0])} minutes`;
  else if (minutes.length === 1 && full(hours, 1)) when = `At minute ${minutes[0]} of every hour`;
  else if (minutes.length === 1 && step(parts[1])) when = `At minute ${minutes[0]}, every ${step(parts[1])} hours`;
  else if (minutes.length * hours.length <= 6) when = "At " + list(hours.flatMap((hour) => minutes.map((minute) => time(hour, minute))));
  else when = `At minute ${list(minutes.map(String))} past hour ${list(hours.map(String))}`;
  const conditions: string[] = [];
  if (!cron.anyDay) conditions.push("on the " + list(days.map(ordinal)) + " of the month");
  if (!cron.anyWeekday) {
    const names = weekdays.map((day) => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][day]);
    conditions.push(weekdays.join() === "1,2,3,4,5" ? "Monday through Friday" : weekdays.join() === "0,6" ? "on weekends" : "on " + list(names));
  }
  if (!full(months, 3)) conditions.push("in " + list(months.map((month) => new Date(2000, month - 1, 1).toLocaleString("en", { month: "long" }))));
  return when + (conditions.length ? ", " + conditions.join(cron.anyDay || cron.anyWeekday ? ", " : " or ") : "");
}

export function cronReport(input: string, count: number, now = new Date()) {
  if (!input.trim()) return "";
  const cron = parseCron(input);
  const runs = nextRuns(cron, now, count);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [describeCron(cron), "", `Next ${runs.length} runs (${zone}):`, ...runs.map((run) => "  " + run.toLocaleString("en-GB", { weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }))].join("\n");
}

// ---------- Regular expressions ----------

export function makeRegex(pattern: string, flags: string) {
  try { return new RegExp(pattern, [...new Set(flags.replace(/[^dgimsuyv]/g, ""))].join("")); }
  catch (error) { throw new Error(error instanceof Error ? error.message.replace(/^Invalid regular expression: /, "") : "Invalid regular expression."); }
}
export type RegexMatch = { index: number; text: string; groups: (string | undefined)[]; named: Record<string, string | undefined> };
export function findMatches(regex: RegExp, text: string, limit = 5000): RegexMatch[] {
  const global = regex.flags.includes("g") ? regex : new RegExp(regex.source, regex.flags + "g");
  const out: RegexMatch[] = [];
  for (const match of text.matchAll(global)) {
    out.push({ index: match.index ?? 0, text: match[0], groups: match.slice(1), named: { ...(match.groups ?? {}) } });
    if (out.length >= limit) break;
  }
  return out;
}
export function extractMatches(input: string, options: { pattern: string; flags: string; group: number; unique: boolean; separator: string }) {
  if (!options.pattern) throw new Error("Enter a regular expression above.");
  let values = findMatches(makeRegex(options.pattern, options.flags), input).map((match) => (options.group ? match.groups[options.group - 1] : match.text) ?? "");
  if (options.unique) values = [...new Set(values)];
  return values.join(options.separator === "newline" ? "\n" : options.separator === "comma" ? ", " : options.separator === "tab" ? "\t" : " ");
}
export function splitByRegex(input: string, options: { pattern: string; flags: string; trim: boolean; dropEmpty: boolean }) {
  if (!options.pattern) throw new Error("Enter a regular expression above.");
  let parts = input.split(makeRegex(options.pattern, options.flags.replace("g", "")));
  if (options.trim) parts = parts.map((part) => part?.trim());
  if (options.dropEmpty) parts = parts.filter((part) => part);
  return parts.join("\n");
}
