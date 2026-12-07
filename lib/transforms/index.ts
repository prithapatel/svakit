import * as cases from "./case.ts";
import * as enc from "./encode.ts";
import * as json from "./json-tools.ts";
import * as code from "./code-format.ts";
import { devTransforms } from "./dev.ts";
import { textTransforms } from "./text.ts";

export { TransformError } from "./encode.ts";

export type OptionValue = string | number | boolean;
export type Option =
  | { id: string; label: string; type: "select"; choices: readonly (readonly [string, string])[]; default: string }
  | { id: string; label: string; type: "toggle"; default: boolean }
  | { id: string; label: string; type: "number"; min: number; max: number; default: number }
  | { id: string; label: string; type: "text"; default: string; placeholder?: string };
export type Values = Record<string, OptionValue>;

export type TransformSpec = {
  run: (input: string, values: Values) => string | Promise<string>;
  options?: Option[];
  sample: string;
  /** For two-way tools: the option holding the direction, and its values for "forward" and "back". */
  direction?: { option: string; forward: string; back: string };
  input?: string; output?: string; extension?: string;
  /** Output is a report rather than converted text (validators). */
  report?: boolean;
};

const indent = (fallback: string | number = 2): Option => ({ id: "indent", label: "Indentation", type: "select", choices: [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tabs"]], default: String(fallback) });
const jsonIndent: Option = { id: "indent", label: "Indentation", type: "select", choices: [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tabs"], ["0", "Minified"]], default: "2" };
const two = (forward: string, back: string, labels: [string, string]): Option => ({ id: "direction", label: "Direction", type: "select", choices: [[forward, labels[0]], [back, labels[1]]], default: forward });
const dialect: Option = { id: "dialect", label: "SQL dialect", type: "select", choices: [["postgresql", "PostgreSQL"], ["mysql", "MySQL / MariaDB"], ["sqlserver", "SQL Server"], ["sqlite", "SQLite"]], default: "postgresql" };
const sqlOptions = (table: string): Option[] => [
  { id: "table", label: "Table name", type: "text", default: table },
  dialect,
  { id: "create", label: "Include CREATE TABLE", type: "toggle", default: true },
  { id: "batch", label: "One INSERT with many rows", type: "toggle", default: true },
];
const caseSample = "user profile settings\nparseHTTPResponse\nfirst_name\nOrder-ID 42";
const s = (value: OptionValue) => String(value);
const n = (value: OptionValue) => Number(value);
const b = (value: OptionValue) => value === true || value === "true";

export const transforms: Record<string, TransformSpec> = {
  "camel-case": { run: cases.camelCase, sample: caseSample },
  "pascal-case": { run: cases.pascalCase, sample: caseSample },
  "snake-case": { run: cases.snakeCase, sample: caseSample },
  "constant-case": { run: cases.constantCase, sample: caseSample },
  "kebab-case": { run: cases.kebabCase, sample: caseSample },
  "dot-case": { run: cases.dotCase, sample: caseSample },
  "path-case": { run: cases.pathCase, sample: caseSample },
  "title-case": { run: cases.titleCase, sample: "the lord of the rings: the return of the king\na guide to NASA's well-known missions" },
  "sentence-case": { run: cases.sentenceCase, sample: "THIS SENTENCE WAS WRITTEN IN CAPS. so was half of this one! i fixed it." },
  uppercase: { run: (input) => input.toLocaleUpperCase(), sample: "Make this text louder." },
  lowercase: { run: (input) => input.toLocaleLowerCase(), sample: "PLEASE STOP SHOUTING." },
  "slug-generator": {
    run: (input, v) => cases.slugify(input, s(v.separator), n(v.max)), sample: "Ten Tips for Café Owners & Baristas!\nÜber die Brücke — 2025 Edition",
    options: [{ id: "separator", label: "Separator", type: "select", choices: [["-", "Hyphen (-)"], ["_", "Underscore (_)"]], default: "-" }, { id: "max", label: "Maximum length (0 = no limit)", type: "number", min: 0, max: 200, default: 0 }],
  },

  "ascii-converter": {
    run: (input, v) => v.direction === "encode" ? enc.textToCodes(input, s(v.format) as "decimal" | "hex") : enc.codesToText(input),
    options: [two("encode", "decode", ["Text → codes", "Codes → text"]), { id: "format", label: "Number format", type: "select", choices: [["decimal", "Decimal (72)"], ["hex", "Hex (0x48)"]], default: "decimal" }],
    direction: { option: "direction", forward: "encode", back: "decode" }, sample: "Hello, ASCII!",
  },
  "binary-converter": {
    run: (input, v) => v.direction === "encode" ? enc.textToBytes(input, 2) : enc.bytesToText(input, 2),
    options: [two("encode", "decode", ["Text → binary", "Binary → text"])], direction: { option: "direction", forward: "encode", back: "decode" }, sample: "Hi 👋",
  },
  "octal-converter": {
    run: (input, v) => v.direction === "encode" ? enc.textToBytes(input, 8) : enc.bytesToText(input, 8),
    options: [two("encode", "decode", ["Text → octal", "Octal → text"])], direction: { option: "direction", forward: "encode", back: "decode" }, sample: "Octal",
  },
  "hex-encoder": {
    run: (input, v) => enc.textToBytes(input, 16, s(v.separator) === "none" ? "" : s(v.separator) === "space" ? " " : s(v.separator) === "colon" ? ":" : "\\x", b(v.upper)).replace(/^(?=.)/, s(v.separator) === "escape" ? "\\x" : ""),
    options: [{ id: "separator", label: "Separator", type: "select", choices: [["none", "None (48656c6c6f)"], ["space", "Space (48 65)"], ["colon", "Colon (48:65)"], ["escape", "\\x escapes"]], default: "none" }, { id: "upper", label: "Uppercase letters", type: "toggle", default: false }],
    sample: "Hello, world! ✓",
  },
  "hex-decoder": { run: (input) => enc.bytesToText(input, 16), sample: "48656c6c6f2c20776f726c642120e29c93" },
  "base32-encoder": {
    run: (input, v) => v.direction === "encode" ? enc.base32Encode(input, b(v.padding)) : enc.base32Decode(input),
    options: [two("encode", "decode", ["Encode", "Decode"]), { id: "padding", label: "Add = padding", type: "toggle", default: true }],
    direction: { option: "direction", forward: "encode", back: "decode" }, sample: "Base32 is used for 2FA secrets.",
  },
  "code-point-converter": {
    run: (input, v) => v.direction === "encode" ? enc.textToCodePoints(input) : enc.codesToText(input),
    options: [two("encode", "decode", ["Text → code points", "Code points → text"])], direction: { option: "direction", forward: "encode", back: "decode" }, sample: "Añ€😀",
  },
  "unicode-converter": {
    run: (input, v) => v.direction === "encode" ? enc.unicodeEscape(input, s(v.format) as "js", b(v.all)) : enc.unicodeUnescape(input),
    options: [two("encode", "decode", ["Escape", "Unescape"]),
      { id: "format", label: "Escape style", type: "select", choices: [["js", "JavaScript / JSON (\\u00e9)"], ["es6", "ES6 (\\u{1F600})"], ["python", "Python (\\U0001F600)"], ["css", "CSS (\\E9)"], ["html-hex", "HTML hex (&#xE9;)"], ["html-dec", "HTML decimal (&#233;)"]], default: "js" },
      { id: "all", label: "Escape every character", type: "toggle", default: false }],
    direction: { option: "direction", forward: "encode", back: "decode" }, sample: "Café ☕ – naïve 😀",
  },
  "html-entities": {
    run: (input, v) => enc.htmlEncode(input, { nonAscii: s(v.nonAscii) as "keep", quotes: b(v.quotes) }),
    options: [{ id: "nonAscii", label: "Non-ASCII characters", type: "select", choices: [["keep", "Keep as is"], ["named", "Named entities (&eacute;)"], ["numeric", "Numeric (&#233;)"]], default: "keep" }, { id: "quotes", label: "Encode quotes", type: "toggle", default: true }],
    sample: '<a href="/search?q=fish&chips">Café “menu”</a>',
  },
  "html-decode": { run: enc.htmlDecode, sample: "&lt;p&gt;Fish &amp; chips &mdash; &euro;9.50 &copy; Caf&eacute; &#x1F41F;&lt;/p&gt;" },
  rot13: { run: (input, v) => enc.rot13(input, b(v.rot47)), options: [{ id: "rot47", label: "ROT47 (also numbers and symbols)", type: "toggle", default: false }], sample: "Why did the chicken cross the road? Gb trg gb gur bgure fvqr." },
  "morse-code": {
    run: (input, v) => (v.direction === "auto" ? enc.looksLikeMorse(input) : v.direction === "decode") ? enc.fromMorseCode(input) : enc.toMorse(input),
    options: [{ id: "direction", label: "Direction", type: "select", choices: [["auto", "Detect automatically"], ["encode", "Text → Morse"], ["decode", "Morse → text"]], default: "auto" }],
    sample: "SOS. Help is on the way",
  },
  "regex-escape": { run: enc.regexEscape, sample: "Price: $9.99 (or [less])? *50%* off + tax." },
  "json-escape": { run: (input, v) => enc.jsonEscape(input, b(v.quotes)), options: [{ id: "quotes", label: "Wrap in quotes", type: "toggle", default: false }], sample: 'She said "hi"\nand left.\tC:\\path\\file' },
  "json-unescape": { run: enc.jsonUnescape, sample: 'She said \\"hi\\"\\nand left.\\tC:\\\\path\\\\file \\u2713' },

  "json-minifier": { run: json.minifyJson, sample: '{\n  "name": "Svakit",\n  "tools": ["json", "csv"],\n  "offline": true\n}', extension: "json" },
  "json-sort-keys": {
    run: (input, v) => json.sortKeys(input, { order: s(v.order) as "asc", indent: s(v.indent), arrays: b(v.arrays) }), extension: "json",
    options: [{ id: "order", label: "Order", type: "select", choices: [["asc", "A → Z"], ["desc", "Z → A"]], default: "asc" }, jsonIndent, { id: "arrays", label: "Also sort simple arrays", type: "toggle", default: false }],
    sample: '{"zeta":1,"alpha":{"delta":true,"beta":[3,1,2]},"Mike":null}',
  },
  "json-flatten": {
    run: (input, v) => json.flatten(input, { separator: s(v.separator), brackets: b(v.brackets), indent: s(v.indent) }), extension: "json",
    options: [{ id: "separator", label: "Separator", type: "select", choices: [[".", "Dot (a.b)"], ["_", "Underscore (a_b)"], ["/", "Slash (a/b)"]], default: "." }, { id: "brackets", label: "Array indexes as [0]", type: "toggle", default: false }, jsonIndent],
    sample: '{"user":{"name":"Ana","tags":["admin","dev"],"address":{"city":"Lisbon"}}}',
  },
  "json-unflatten": {
    run: (input, v) => json.unflatten(input, { separator: s(v.separator), indent: s(v.indent) }), extension: "json",
    options: [{ id: "separator", label: "Separator", type: "select", choices: [[".", "Dot (a.b)"], ["_", "Underscore (a_b)"], ["/", "Slash (a/b)"]], default: "." }, jsonIndent],
    sample: '{"user.name":"Ana","user.tags.0":"admin","user.tags.1":"dev","user.address.city":"Lisbon"}',
  },
  "json-validator": { run: json.validateJson, report: true, sample: '{"valid": true, "items": [1, 2, 3]}', output: "Result" },
  "json-to-typescript": {
    run: (input, v) => json.jsonToTypeScript(input, { root: s(v.root), style: s(v.style) as "interface", optionalNulls: b(v.optionalNulls), exportTypes: b(v.exportTypes) }), extension: "ts",
    options: [{ id: "root", label: "Root type name", type: "text", default: "Root" }, { id: "style", label: "Declare as", type: "select", choices: [["interface", "interface"], ["type", "type"]], default: "interface" }, { id: "optionalNulls", label: "Make always-null fields optional", type: "toggle", default: false }, { id: "exportTypes", label: "Export types", type: "toggle", default: true }],
    sample: '{"id":7,"name":"Ana","email":null,"roles":["admin"],"posts":[{"id":1,"title":"Hello","draft":false},{"id":2,"title":"Again","tags":["news"]}]}',
  },
  "json-schema": {
    run: (input, v) => json.jsonSchema(input, { title: s(v.title), required: b(v.required), formats: b(v.formats), indent: s(v.indent) }), extension: "json",
    options: [{ id: "title", label: "Title", type: "text", default: "" , placeholder: "Optional" }, { id: "required", label: "Mark keys present in every sample as required", type: "toggle", default: true }, { id: "formats", label: "Detect formats (date, email, URI, UUID)", type: "toggle", default: true }, jsonIndent],
    sample: '[{"id":"2b7c6f2e-8d3a-4c1e-9f0a-1234567890ab","email":"ana@example.com","created":"2025-03-01T10:00:00Z","score":9.5},{"id":"5d1e0a4b-3c2f-4e6d-8a9b-0987654321cd","email":"bo@example.com","created":"2025-04-11T08:30:00Z","score":7}]',
  },
  "yaml-json": {
    run: (input, v) => v.direction === "yaml" ? json.yamlToJson(input, s(v.indent)) : json.jsonToYaml(input, s(v.indent) === "4" ? 4 : 2),
    options: [two("yaml", "json", ["YAML → JSON", "JSON → YAML"]), indent()], direction: { option: "direction", forward: "yaml", back: "json" },
    sample: "# App settings\nname: Svakit\nfeatures:\n  - offline\n  - private\nlimits:\n  upload_mb: 0\n  free: true\n",
  },
  "json-to-sql": {
    run: (input, v) => json.jsonToSql(input, { table: s(v.table) || "items", dialect: s(v.dialect) as json.Dialect, create: b(v.create), batch: b(v.batch) }), extension: "sql",
    options: sqlOptions("users"), sample: '[{"id":1,"name":"Ana","active":true,"meta":{"plan":"pro"}},{"id":2,"name":"O\'Brien","active":false,"meta":null}]',
  },
  "csv-to-sql": {
    run: (input, v) => json.csvToSql(input, { table: s(v.table) || "items", dialect: s(v.dialect) as json.Dialect, create: b(v.create), batch: b(v.batch), infer: b(v.infer) }), extension: "sql",
    options: [...sqlOptions("products"), { id: "infer", label: "Detect numbers, booleans, and empty values", type: "toggle", default: true }],
    sample: "id,name,price,in_stock\n1,Coffee beans,12.5,true\n2,\"Mug, large\",8,false\n3,Filter papers,,true",
  },
  "sql-in-clause": {
    run: (input, v) => json.sqlInClause(input, { quote: s(v.quote) as "auto", unique: b(v.unique), column: s(v.column) }), extension: "sql",
    options: [{ id: "column", label: "Column (optional)", type: "text", default: "", placeholder: "user_id" }, { id: "quote", label: "Quote values", type: "select", choices: [["auto", "Auto (numbers unquoted)"], ["always", "Always"], ["never", "Never"]], default: "auto" }, { id: "unique", label: "Remove duplicates", type: "toggle", default: true }],
    sample: "1001\n1002\n1003\n1002",
  },

  "css-formatter": { run: (input, v) => code.formatCss(input, s(v.indent)), options: [indent()], extension: "css", sample: "body{margin:0;font:16px/1.5 system-ui}.card>h2,.card>h3{color:#333;margin:0 0 .5rem}@media (min-width:600px){.grid{display:grid;grid-template-columns:repeat(3,1fr)}}" },
  "css-minifier": { run: code.minifyCss, extension: "css", sample: "/* Card styles */\n.card {\n  padding: 1rem;\n  width: calc(100% - 2rem);\n}\n\n.card :first-child {\n  margin-top: 0 !important;\n}\n\n.card::after { content: \"  →  \"; }\n" },
  "html-formatter": { run: (input, v) => code.formatHtml(input, s(v.indent), n(v.wrap)), options: [indent(), { id: "wrap", label: "Wrap lines at (0 = never)", type: "number", min: 0, max: 400, default: 0 }], extension: "html", sample: '<!doctype html><html><head><title>Demo</title></head><body><nav><a href="/">Home</a><a href="/about">About</a></nav><main><h1>Hello</h1><p>Some <b>bold</b> text.</p><ul><li>One</li><li>Two</li></ul></main></body></html>' },
  "html-minifier": { run: (input, v) => code.minifyHtml(input, { comments: b(v.comments) }), options: [{ id: "comments", label: "Remove comments", type: "toggle", default: true }], extension: "html", sample: "<!-- Page header -->\n<header>\n    <h1>  Hello   world  </h1>\n</header>\n<pre>\n  keep   this\n    spacing\n</pre>\n" },
  "xml-formatter": { run: (input, v) => code.formatXml(input, s(v.indent)), options: [indent()], extension: "xml", sample: '<?xml version="1.0"?><catalog><!-- books --><book id="1"><title>XML Basics</title><price currency="EUR">19.90</price></book><book id="2"><title>More XML</title><notes><![CDATA[Uses <tags> & more]]></notes></book></catalog>' },
  "xml-validator": { run: code.xmlReport, report: true, output: "Result", sample: '<note>\n  <to>Ana</to>\n  <from>Bo</from>\n  <body>Don\'t forget the meeting!</body>\n</note>' },
  "yaml-formatter": { run: (input, v) => code.formatYaml(input, s(v.indent) === "4" ? 4 : 2), options: [{ id: "indent", label: "Indentation", type: "select", choices: [["2", "2 spaces"], ["4", "4 spaces"]], default: "2" }], extension: "yaml", sample: "# Service\nname:   api\nports: [80,   443]\nenv:\n    DEBUG: false   # off in production\n    LEVEL:   info\n" },
  "sql-formatter": {
    run: (input, v) => code.formatSql(input, { language: s(v.language), keywordCase: s(v.keywordCase) as "upper", indent: s(v.indent) }), extension: "sql",
    options: [{ id: "language", label: "Dialect", type: "select", choices: [["sql", "Standard SQL"], ["postgresql", "PostgreSQL"], ["mysql", "MySQL"], ["mariadb", "MariaDB"], ["sqlite", "SQLite"], ["transactsql", "SQL Server (T-SQL)"], ["plsql", "Oracle PL/SQL"], ["bigquery", "BigQuery"], ["snowflake", "Snowflake"], ["redshift", "Redshift"], ["spark", "Spark"], ["duckdb", "DuckDB"]], default: "sql" },
      { id: "keywordCase", label: "Keywords", type: "select", choices: [["upper", "UPPERCASE"], ["lower", "lowercase"], ["preserve", "As written"]], default: "upper" }, indent()],
    sample: "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.active = true and o.created_at > '2025-01-01' group by u.id, u.name having count(o.id) > 2 order by orders desc limit 10;",
  },
  "sql-minifier": { run: code.minifySql, extension: "sql", sample: "-- Active users\nSELECT id,\n       name -- display name\nFROM   users\nWHERE  note = 'two  spaces -- not a comment'\n  AND  score > - 1;\n" },
  ...devTransforms,
  ...textTransforms,
};
