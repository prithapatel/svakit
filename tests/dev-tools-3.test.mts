import assert from "node:assert/strict";
import test from "node:test";
import { emptyRequest, parseCurl, shellWords, toAxios, toCurl, toFetch, toHttpie, toPython } from "../lib/dev/http.ts";
import * as d from "../lib/dev/data.ts";
import { buildGitignore, gitignoreTemplates, httpStatuses, mimeTypes } from "../lib/dev/reference.ts";

test("shell words handle quotes, escapes, continuations, and $'…'", () => {
  assert.deepEqual(shellWords(`curl -H 'A: b c' "x \\"y\\"" a\\ b \\\n --data $'line\\nnext'`), ["curl", "-H", "A: b c", 'x "y"', "a b", "--data", "line\nnext"]);
  assert.throws(() => shellWords("curl 'open"), /isn’t closed/);
});

test("cURL commands parse into a request", () => {
  const request = parseCurl(`curl 'https://api.example.com/users' -H 'Authorization: Bearer abc.def' -H 'Content-Type: application/json' --data-raw '{"name":"Ana"}' --compressed`);
  assert.equal(request.method, "POST");
  assert.equal(request.bodyType, "json");
  assert.equal(request.auth.type, "bearer");
  assert.equal(request.auth.token, "abc.def");
  assert.deepEqual(request.headers, [["Content-Type", "application/json"]]);
  const form = parseCurl("curl -X PUT https://x.dev/f -d a=1 -d b=two -u ana:secret -k");
  assert.equal(form.method, "PUT");
  assert.equal(form.bodyType, "form");
  assert.deepEqual(form.fields, [["a", "1"], ["b", "two"]]);
  assert.deepEqual([form.auth.user, form.auth.password, form.insecure], ["ana", "secret", true]);
  assert.equal(parseCurl("curl -G https://x.dev/s -d q=a").url, "https://x.dev/s?q=a");
  assert.equal(parseCurl("curl https://x.dev --data-urlencode 'q=a b&c'").body, "q=a%20b%26c");
  assert.equal(parseCurl("curl -F file=@photo.jpg -F name=x https://x.dev/up").bodyType, "multipart");
  assert.equal(parseCurl("curl example.com").url, "http://example.com");
  assert.throws(() => parseCurl("wget x"), /starts with curl/);
});

test("requests turn into cURL, fetch, Axios, HTTPie, and Python", () => {
  const request = { ...emptyRequest(), method: "POST", url: "https://api.example.com/users", headers: [["X-Trace", "1"]] as [string, string][], bodyType: "json" as const, body: '{"name":"Ana","admin":true}', auth: { type: "bearer" as const, user: "", password: "", token: "tok" } };
  const curl = toCurl(request);
  assert.match(curl, /^curl https:\/\/api\.example\.com\/users \\\n {2}-H 'X-Trace: 1' \\\n {2}-H 'Content-Type: application\/json' \\\n {2}-H 'Authorization: Bearer tok' \\\n {2}--data-raw '\{"name":"Ana","admin":true\}'/);
  // A generated cURL command parses back to the same request.
  const back = parseCurl(curl);
  assert.deepEqual([back.method, back.url, back.body, back.auth.token], ["POST", request.url, request.body, "tok"]);
  assert.match(toFetch(request), /method: "POST",\n {2}headers: \{\n {4}"X-Trace": "1",\n {4}"Content-Type": "application\/json",\n {4}"Authorization": "Bearer tok"\n {2}\},\n {2}body: JSON\.stringify\(\{\n {4}"name": "Ana"/);
  assert.match(toAxios(request), /data: \{\n {4}"name": "Ana",\n {4}"admin": true\n {2}\}/);
  assert.equal(toHttpie(request).trim(), "http --follow -A bearer -a tok POST https://api.example.com/users X-Trace:1 name=Ana admin:=true");
  assert.match(toPython(request), /payload = \{\n {2}"name": "Ana",\n {2}"admin": True\n\}/);
  assert.match(toPython(request), /requests\.post\("https:\/\/api\.example\.com\/users", headers=headers, json=payload\)/);
  const get = { ...emptyRequest(), url: "https://x.dev/a b", followRedirects: false };
  assert.equal(toCurl(get).trim(), "curl 'https://x.dev/a b'");
  assert.equal(toCurl({ ...emptyRequest(), method: "DELETE", url: "https://x.dev/1" }), "curl -X DELETE https://x.dev/1 \\\n  -L\n");
  assert.match(toFetch(get), /redirect: "manual"/);
});

test("JSONPath supports children, wildcards, slices, recursion, and filters", () => {
  const store = { store: { book: [{ title: "A", price: 8, tags: ["x"] }, { title: "B", price: 12 }, { title: "C", price: 22, isbn: "1" }], bike: { price: 199 } } };
  const titles = (path: string) => d.queryJsonPath(store, path).map((match) => match.value);
  assert.deepEqual(titles("$.store.book[*].title"), ["A", "B", "C"]);
  assert.deepEqual(titles("$..price"), [8, 12, 22, 199]);
  assert.deepEqual(titles("$.store.book[-1].title"), ["C"]);
  assert.deepEqual(titles("$.store.book[0:2].title"), ["A", "B"]);
  assert.deepEqual(titles("$.store.book[?(@.price < 15)].title"), ["A", "B"]);
  assert.deepEqual(titles("$.store.book[?(@.isbn)].title"), ["C"]);
  assert.deepEqual(titles("$.store.book[?(@.title == 'B' || @.price > 20)].title"), ["B", "C"]);
  assert.deepEqual(titles("$['store']['bike'].price"), [199]);
  assert.equal(d.queryJsonPath(store, "$.store.book[1]")[0].path, "$.store.book[1]");
  assert.throws(() => d.parseJsonPath("store.book"), /starts with \$/);
  // Half-typed filters must fail fast, not loop forever (this froze the tab while typing).
  for (const partial of ["$.orders[?", "$.orders[?(@.total>", "$.orders[?(@.total>5)", "$.a["]) assert.throws(() => d.parseJsonPath(partial), /isn’t closed/);
});

test("JSON diff ignores key order and reports paths", () => {
  const changes = d.diffJson({ a: 1, b: { c: [1, 2] }, d: "x" }, { b: { c: [1, 3, 4] }, a: 1, e: true });
  assert.deepEqual(changes.map((change) => `${change.kind} ${change.path}`), ["changed $.b.c[1]", "added $.b.c[2]", "removed $.d", "added $.e"]);
  assert.deepEqual(d.diffJson({ x: 1, y: 2 }, { y: 2, x: 1 }), []);
});

test("text diff finds the minimal line changes", () => {
  const ops = d.diffLines("a\nb\nc\nd", "a\nB\nc\nd\ne", { ignoreWhitespace: false, ignoreCase: false });
  assert.deepEqual(ops.map((op) => op.type[0] + op.text), ["sa", "rb", "aB", "sc", "sd", "ae"]);
  assert.equal(d.diffLines("A  b", "a b", { ignoreWhitespace: true, ignoreCase: true }).every((op) => op.type === "same"), true);
  const words = d.diffWords("the quick fox", "the slow fox");
  assert.deepEqual(words.filter((op) => op.type !== "same").map((op) => op.type + ":" + op.text), ["remove:quick", "add:slow"]);
  // Larger inputs stay correct: applying the ops to "before" yields "after".
  const before = Array.from({ length: 300 }, (_, i) => "line " + i), after = before.filter((_, i) => i % 7).map((line, i) => i % 11 ? line : line + "!");
  const result = d.diffSequences(before, after).filter((op) => op.type !== "remove").map((op) => op.item);
  assert.deepEqual(result, after);
});

test("mock data is seeded, typed, and exports to CSV", () => {
  const fields: d.MockField[] = [{ name: "id", type: "id" }, { name: "name", type: "fullName" }, { name: "email", type: "email" }, { name: "active", type: "boolean" }, { name: "joined", type: "date" }];
  const records = d.mockRecords(fields, 5, 42);
  assert.deepEqual(records, d.mockRecords(fields, 5, 42));
  assert.deepEqual(records.map((record) => record.id), [1, 2, 3, 4, 5]);
  assert.ok(records.every((record) => /^[a-z.]+@example\.(com|org|net)$/.test(String(record.email)) && typeof record.active === "boolean" && /^\d{4}-\d{2}-\d{2}$/.test(String(record.joined))));
  const csv = d.recordsToCsv([{ a: "x,y", b: 'say "hi"' }]);
  assert.equal(csv, 'a,b\n"x,y","say ""hi"""\n');
});

test("user agents, number bases, Unicode, whitespace", () => {
  const chrome = d.parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
  assert.deepEqual([chrome.browser, chrome.version, chrome.os, chrome.engine, chrome.device], ["Chrome", "131.0.0.0", "Windows", "Blink", "Desktop"]);
  const iphone = d.parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1");
  assert.deepEqual([iphone.browser, iphone.os, iphone.osVersion, iphone.device], ["Safari", "iOS", "17.5", "Mobile"]);
  assert.equal(d.parseUserAgent("Mozilla/5.0 ... Edg/131.0.2903.70").browser, "Edge");
  assert.equal(d.parseBase("0xff", "auto"), BigInt(255));
  assert.equal(d.parseBase("777", 8), BigInt(511));
  assert.equal(d.parseBase("-0b1010", "auto"), BigInt(-10));
  assert.equal(d.parseBase("18446744073709551616", "auto").toString(16), "10000000000000000", "beyond 2^53 stays exact");
  assert.throws(() => d.parseBase("12", 2), /base-2/);
  assert.match(d.baseReport("255", "auto", true), /Hex {9}0xFF\nOctal {7}0o377\nBinary {6}0b1111_1111/);
  assert.match(d.unicodeReport("é👋🏽"), /^3 code points · 2 visible characters · 5 UTF-16 units · 10 UTF-8 bytes/);
  assert.match(d.unicodeReport("€"), /U\+20AC\tCurrency symbol\tUTF-8: E2 82 AC/);
  const visual = d.visualizeWhitespace("a b\tc d \r\ne​");
  assert.match(visual, /Spaces: 2\nTabs: 1\nNBSP \(invisible\): 1\nWindows line endings \(CRLF\): 1\nZWSP \(invisible\): 1\nLines with trailing whitespace: 1/);
  assert.match(visual, /a·b→ {3}c⍽NBSPd·␍¶\ne⟨ZWSP⟩$/);
});

test("chmod, branch names, conventional commits", () => {
  assert.equal(d.chmodFromOctal("755").symbolic, "rwxr-xr-x");
  assert.equal(d.chmodFromOctal("4755").symbolic, "rwsr-xr-x");
  assert.equal(d.chmodFromOctal("1777").symbolic, "rwxrwxrwt");
  assert.equal(d.chmodFromOctal("2644").symbolic, "rw-r-Sr--");
  assert.equal(d.chmodFromSymbolic("rwxr-x---").octal, "750");
  assert.equal(d.chmodFromSymbolic("-rwsr-xr-x").octal, "4755");
  assert.throws(() => d.chmodFromOctal("89"), /octal/);
  assert.equal(d.branchName("Fix login button on Safari!", { prefix: "fix", ticket: "JIRA-123", separator: "-", maxLength: 0, lowercase: true }), "fix/JIRA-123-fix-login-button-on-safari", "ticket keys keep their case so issue trackers link them");
  assert.equal(d.branchName("Add café menu", { prefix: "", ticket: "", separator: "_", maxLength: 0, lowercase: true }), "add_cafe_menu");
  assert.equal(d.branchName("one two three four", { prefix: "feature", ticket: "", separator: "-", maxLength: 20, lowercase: true }), "feature/one-two");
  const commit = d.conventionalCommit({ type: "feat", scope: "api", breaking: true, subject: "drop v1 endpoints", body: "Clients must use /v2.", breakingNote: "v1 is gone", issues: "42, ABC-7" });
  assert.equal(commit.message, "feat(api)!: drop v1 endpoints\n\nClients must use /v2.\n\nBREAKING CHANGE: v1 is gone\nRefs: #42\nRefs: ABC-7\n");
  assert.deepEqual(commit.problems, []);
  assert.deepEqual(d.conventionalCommit({ type: "fix", scope: "", breaking: false, subject: "Fixed it.", body: "", breakingNote: "", issues: "" }).problems.length, 2);
});

test("hex dumps, file signatures, and table rows", () => {
  const bytes = new TextEncoder().encode("Hello, hex viewer!\n");
  const [line] = d.hexDumpLines(bytes, 0, 1);
  assert.deepEqual(line, { offset: "00000000", hex: "48 65 6c 6c 6f 2c 20 68  65 78 20 76 69 65 77 65", ascii: "Hello, hex viewe" });
  assert.equal(d.detectFileType(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10)), "PNG image");
  assert.equal(d.detectFileType(Uint8Array.of(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70)), "MP4 / MOV video");
  assert.deepEqual(d.rowsFromTable("id\tname\tok\n1\tAna\ttrue\n2\t\tfalse"), [{ id: 1, name: "Ana", ok: true }, { id: 2, name: null, ok: false }]);
  assert.deepEqual(d.rowsFromTable('[{"a":1}]'), [{ a: 1 }]);
});

test("reference data is consistent", () => {
  assert.equal(new Set(httpStatuses.map(([code]) => code)).size, httpStatuses.length);
  assert.ok(httpStatuses.some(([code]) => code === 429));
  assert.ok(mimeTypes.every(([, type]) => /^[a-z]+\/[\w.+-]+$/.test(type)));
  assert.equal(buildGitignore(["Node.js", "Secrets & env"], "tmp/").split("\n").filter((line) => line === ".env").length, 1, "duplicates across templates are dropped");
  assert.ok(Object.values(gitignoreTemplates).every((template) => template.lines.length));
});
