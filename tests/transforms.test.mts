import assert from "node:assert/strict";
import test from "node:test";
import { transforms, TransformError } from "../lib/transforms/index.ts";
import type { Values } from "../lib/transforms/index.ts";
import { words } from "../lib/transforms/case.ts";

/** Runs a tool with its default options, overridden by `values`. */
async function run(slug: string, input: string, values: Values = {}) {
  const spec = transforms[slug];
  const defaults = Object.fromEntries((spec.options ?? []).map((option) => [option.id, option.default]));
  return spec.run(input, { ...defaults, ...values });
}
async function fails(slug: string, input: string, values: Values = {}) {
  await assert.rejects(async () => run(slug, input, values), TransformError);
}

test("every tool runs its own sample without errors", async () => {
  for (const [slug, spec] of Object.entries(transforms)) {
    const output = await run(slug, spec.sample);
    assert.equal(typeof output, "string", slug);
    assert.ok(output.length > 0, slug + " gave empty output");
  }
});

test("two-way tools round-trip their samples", async () => {
  for (const [slug, spec] of Object.entries(transforms)) {
    if (!spec.direction || slug === "yaml-json") continue;
    const there = await run(slug, spec.sample, { [spec.direction.option]: spec.direction.forward });
    const back = await run(slug, there, { [spec.direction.option]: spec.direction.back });
    assert.equal(back, spec.sample, slug);
  }
});

test("words split camel humps, acronyms, digits, and separators", () => {
  assert.deepEqual(words("parseHTTPResponse"), ["parse", "HTTP", "Response"]);
  assert.deepEqual(words("user_id-2 value.v2"), ["user", "id", "2", "value", "v2"]);
  assert.deepEqual(words("ÜberCool straße"), ["Über", "Cool", "straße"]);
});

test("identifier cases convert each line", async () => {
  const input = "user profile settings\nparseHTTPResponse";
  assert.equal(await run("camel-case", input), "userProfileSettings\nparseHttpResponse");
  assert.equal(await run("pascal-case", input), "UserProfileSettings\nParseHttpResponse");
  assert.equal(await run("snake-case", input), "user_profile_settings\nparse_http_response");
  assert.equal(await run("constant-case", input), "USER_PROFILE_SETTINGS\nPARSE_HTTP_RESPONSE");
  assert.equal(await run("kebab-case", input), "user-profile-settings\nparse-http-response");
  assert.equal(await run("dot-case", "Hello World"), "hello.world");
  assert.equal(await run("path-case", "Hello World"), "hello/world");
});

test("title case keeps small words and acronyms; sentence case fixes capitals", async () => {
  assert.equal(await run("title-case", "the lord of the rings: a guide to NASA"), "The Lord of the Rings: A Guide to NASA");
  assert.equal(await run("title-case", "state-of-the-art tools for you"), "State-of-the-Art Tools for You");
  assert.equal(await run("sentence-case", "HELLO THERE. how ARE you? i am fine!"), "Hello there. How are you? I am fine!");
});

test("slugs drop accents, symbols, and respect the length limit at word boundaries", async () => {
  assert.equal(await run("slug-generator", "Ten Tips for Café Owners & Baristas!"), "ten-tips-for-cafe-owners-and-baristas");
  assert.equal(await run("slug-generator", "Über die Brücke", { separator: "_" }), "uber_die_brucke");
  assert.equal(await run("slug-generator", "one two three four five", { max: 12 }), "one-two");
});

test("byte encodings handle UTF-8 and reject invalid input", async () => {
  assert.equal(await run("binary-converter", "Hi"), "01001000 01101001");
  assert.equal(await run("binary-converter", "0100100001101001", { direction: "decode" }), "Hi");
  assert.equal(await run("octal-converter", "A"), "101");
  assert.equal(await run("hex-encoder", "✓"), "e29c93");
  assert.equal(await run("hex-encoder", "Hi", { separator: "escape", upper: true }), "\\x48\\x69");
  assert.equal(await run("hex-decoder", "0x48 0x69"), "Hi");
  assert.equal(await run("hex-decoder", "\\x48\\x69"), "Hi");
  await fails("hex-decoder", "zz");
  await fails("hex-decoder", "ff");
  await fails("binary-converter", "2", { direction: "decode" });
});

test("character codes and code points", async () => {
  assert.equal(await run("ascii-converter", "Hi"), "72 105");
  assert.equal(await run("ascii-converter", "Hi", { format: "hex" }), "0x48 0x69");
  assert.equal(await run("ascii-converter", "72, 105 0x21", { direction: "decode" }), "Hi!");
  assert.equal(await run("code-point-converter", "A😀"), "U+0041 U+1F600");
  await fails("code-point-converter", "U+ZZZZ", { direction: "decode" });
});

test("Base32 matches RFC 4648 test vectors", async () => {
  for (const [plain, encoded] of [["f", "MY======"], ["fo", "MZXQ===="], ["foobar", "MZXW6YTBOI======"]]) {
    assert.equal(await run("base32-encoder", plain), encoded);
    assert.equal(await run("base32-encoder", encoded, { direction: "decode" }), plain);
  }
  assert.equal(await run("base32-encoder", "f", { padding: false }), "MY");
  await fails("base32-encoder", "M1", { direction: "decode" });
});

test("Unicode escapes in every syntax, decoded together", async () => {
  assert.equal(await run("unicode-converter", "é😀"), "\\u00E9\\uD83D\\uDE00");
  assert.equal(await run("unicode-converter", "é😀", { format: "es6" }), "\\u{E9}\\u{1F600}");
  assert.equal(await run("unicode-converter", "é", { format: "html-dec" }), "&#233;");
  assert.equal(await run("unicode-converter", "a", { all: true }), "\\u0061");
  assert.equal(await run("unicode-converter", "\\u00e9 \\u{1F600} &#x41; \\x42 \\U0001F600 \\E9 x", { direction: "decode" }), "é 😀 A B 😀 éx");
  assert.equal(await run("unicode-converter", "line\\nfeed \\b", { direction: "decode" }), "line\\nfeed \\b", "single-letter escapes aren't mistaken for CSS hex");
});

test("HTML entities encode safely and decode named and numeric references", async () => {
  assert.equal(await run("html-entities", `<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(await run("html-entities", "café", { nonAscii: "named" }), "caf&eacute;");
  assert.equal(await run("html-entities", "→", { nonAscii: "named" }), "&rarr;");
  assert.equal(await run("html-entities", "😀", { nonAscii: "named" }), "&#128512;");
  assert.equal(await run("html-decode", "&lt;b&gt; &amp;amp; &eacute;&hellip; &#169; &#x1F600; &bogus; &copy"), "<b> &amp; é… © 😀 &bogus; ©");
});

test("ROT13, ROT47, and Morse", async () => {
  assert.equal(await run("rot13", "Hello"), "Uryyb");
  assert.equal(await run("rot13", "Hello 123", { rot47: true }), "w6==@ `ab");
  assert.equal(await run("morse-code", "SOS help"), "... --- ... / .... . .-.. .--.");
  assert.equal(await run("morse-code", "... --- ... / .... . .-.. .--."), "SOS HELP");
  assert.equal(await run("morse-code", "·−− · −"), "WET", "middle dots and minus signs are accepted");
});

test("regex and JSON escaping", async () => {
  const escaped = await run("regex-escape", "a.b*c(1)[x]$");
  assert.ok(new RegExp(escaped).test("a.b*c(1)[x]$"));
  assert.equal(await run("json-escape", 'say "hi"\n'), 'say \\"hi\\"\\n');
  assert.equal(await run("json-escape", "x", { quotes: true }), '"x"');
  assert.equal(await run("json-unescape", 'say \\"hi\\"\\n\\u2713'), 'say "hi"\n✓');
  assert.equal(await run("json-unescape", '"quoted\\tvalue"'), "quoted\tvalue");
  await fails("json-unescape", "bad \\q escape");
});

test("JSON minify, sort, flatten, and unflatten", async () => {
  assert.equal(await run("json-minifier", '{ "a" : [1, 2] }'), '{"a":[1,2]}');
  await assert.rejects(async () => run("json-minifier", '{"a":1,}'), (error: TransformError) => error.line === 1 && error.column === 7 && /comma/.test(error.message));
  assert.equal(await run("json-sort-keys", '{"b":1,"A":{"d":1,"c":2},"a10":0,"a2":0}', { indent: "0" }), '{"A":{"c":2,"d":1},"a2":0,"a10":0,"b":1}');
  assert.equal(await run("json-sort-keys", '{"x":[3,1,2]}', { indent: "0", arrays: true }), '{"x":[1,2,3]}');
  const flat = await run("json-flatten", '{"a":{"b":[1,{"c":2}],"e":{}}}', { indent: "0" });
  assert.equal(flat, '{"a.b.0":1,"a.b.1.c":2,"a.e":{}}');
  assert.equal(await run("json-flatten", '{"a":[1]}', { indent: "0", brackets: true }), '{"a[0]":1}');
  assert.equal(await run("json-unflatten", flat, { indent: "0" }), '{"a":{"b":[1,{"c":2}],"e":{}}}');
  assert.equal(await run("json-unflatten", '{"a[0]":1,"a[1]":2}', { indent: "0" }), '{"a":[1,2]}');
  await fails("json-flatten", "42");
});

test("JSON validation reports size and depth, or the error position", async () => {
  const report = await run("json-validator", '{"a":[1,{"b":null}]}');
  assert.match(report, /Valid JSON/);
  assert.match(report, /object with 1 key/);
  assert.match(report, /Depth: 3/);
  await assert.rejects(async () => run("json-validator", '{\n  "a": 1\n  "b": 2\n}'), (error: TransformError) => error.line === 3 && error.column === 3);
});

test("JSON to TypeScript merges arrays of objects and marks missing keys optional", async () => {
  const ts = await run("json-to-typescript", '{"id":1,"tags":["a"],"posts":[{"id":1,"title":"x"},{"id":2,"draft":true}],"owner":null}');
  assert.match(ts, /^export interface Root \{/);
  assert.match(ts, /  tags: string\[\];/);
  assert.match(ts, /  posts: Post\[\];/);
  assert.match(ts, /export interface Post \{\n  id: number;\n  title\?: string;\n  draft\?: boolean;\n\}/);
  assert.match(ts, /  owner: null;/);
  const typeStyle = await run("json-to-typescript", '[1,"a"]', { style: "type", exportTypes: false, root: "values" });
  assert.equal(typeStyle.trim(), "type Values = (number | string)[];");
  assert.match(await run("json-to-typescript", '{"my-key":1}'), /"my-key": number;/);
});

test("JSON Schema infers types, required keys, items, and formats", async () => {
  const schema = JSON.parse(await run("json-schema", '[{"id":1,"email":"a@b.co","when":"2025-01-02"},{"id":2.5,"email":"c@d.io"}]'));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.type, "array");
  assert.deepEqual(schema.items.required, ["id", "email"]);
  assert.equal(schema.items.properties.id.type, "number");
  assert.equal(schema.items.properties.email.format, "email");
  assert.equal(schema.items.properties.when.format, "date");
});

test("YAML and JSON convert both ways, with errors located", async () => {
  assert.equal(await run("yaml-json", "a: 1\nb: [x, y]\n", { indent: "0" }), '{"a":1,"b":["x","y"]}');
  assert.equal(await run("yaml-json", "a: 1\n---\nb: 2\n", { indent: "0" }), '[{"a":1},{"b":2}]');
  assert.equal(await run("yaml-json", '{"a":1,"b":["x"]}', { direction: "json" }), "a: 1\nb:\n  - x\n");
  await assert.rejects(async () => run("yaml-json", "a: [1\nb: 2"), (error: TransformError) => error.line !== undefined);
});

test("SQL generation quotes names and values for each dialect", async () => {
  const pg = await run("json-to-sql", '[{"id":1,"name":"O\'Brien","ok":true,"meta":{"a":1}},{"id":2,"name":null}]', { table: "app.users" });
  assert.match(pg, /CREATE TABLE "app"\."users" \(\n  "id" INTEGER,\n  "name" TEXT,\n  "ok" BOOLEAN,\n  "meta" JSONB\n\);/);
  assert.match(pg, /\(1, 'O''Brien', TRUE, '\{"a":1\}'\)/);
  assert.match(pg, /\(2, NULL, NULL, NULL\);/);
  const mysql = await run("json-to-sql", '{"a b":true}', { dialect: "mysql", create: false, batch: false, table: "t" });
  assert.equal(mysql.trim(), "INSERT INTO `t` (`a b`) VALUES (1);");
  const tsql = await run("csv-to-sql", "id,price\n1,9.5\n2,", { dialect: "sqlserver", table: "p", create: true });
  assert.match(tsql, /\[price\] FLOAT/);
  assert.match(tsql, /\(2, NULL\)/);
  assert.match(await run("csv-to-sql", "id\n007", { infer: false, create: false }), /\('007'\)/);
  await fails("json-to-sql", "[1,2]");
});

test("SQL IN clauses quote text, keep numbers, and dedupe", async () => {
  assert.equal(await run("sql-in-clause", "1\n2\n2"), "IN (1, 2)");
  assert.equal(await run("sql-in-clause", "ana, o'brien", { column: "name" }), "name IN ('ana', 'o''brien')");
  assert.equal(await run("sql-in-clause", "1\n2", { quote: "always" }), "IN ('1', '2')");
});

test("CSS minifier keeps strings, calc spacing, and descendant pseudo-selectors", async () => {
  const out = await run("css-minifier", '/* c */ .a :hover { width: calc(100% - 2rem) ; content: "  x  " }\n/*! keep */');
  assert.equal(out, '.a :hover{width:calc(100% - 2rem);content:"  x  "}/*! keep */');
});

test("HTML minifier preserves pre and conditional comments", async () => {
  const out = await run("html-minifier", "<!-- x --><div>\n  <p> a  b </p>\n</div><pre>  keep\n  me</pre><!--[if IE]>ie<![endif]-->");
  assert.equal(out, "<div><p> a b </p></div><pre>  keep\n  me</pre><!--[if IE]>ie<![endif]-->");
});

test("formatters for CSS, HTML, XML, YAML, and SQL", async () => {
  assert.equal(await run("css-formatter", "a{color:red;margin:0}"), "a {\n  color: red;\n  margin: 0\n}\n");
  assert.match(await run("html-formatter", "<div><p>hi</p></div>"), /<div>\n  <p>hi<\/p>\n<\/div>/);
  assert.equal(await run("xml-formatter", '<a><b x="1">t</b><c/><!--n--></a>'), '<a>\n  <b x="1">t</b>\n  <c/>\n  <!--n-->\n</a>\n');
  await assert.rejects(async () => run("xml-formatter", "<a><b></a>"), (error: TransformError) => error.line === 1);
  assert.match(await run("xml-validator", "<root><x/><y/></root>"), /Root element: <root>\nElements: 3/);
  assert.equal(await run("yaml-formatter", "a:   1   # note\nb: [1,  2]\n"), "a: 1 # note\nb: [ 1, 2 ]\n");
  assert.equal(await run("sql-formatter", "select a from t where b=1", { keywordCase: "upper" }), "SELECT\n  a\nFROM\n  t\nWHERE\n  b = 1\n");
});

test("SQL minifier removes comments but never creates new ones or touches strings", async () => {
  assert.equal(await run("sql-minifier", "SELECT a, -- c\n  b FROM t WHERE x = 'a  -- b' AND y > - 1 /* z */;"), "SELECT a,b FROM t WHERE x='a  -- b' AND y>- 1;");
});
