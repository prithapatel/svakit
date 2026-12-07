import { describeJsonIssue } from "../json-issue.ts";
import { analyzeCsv } from "../tabular-data.ts";
import { pascalCase } from "./case.ts";
import { TransformError } from "./encode.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Parses JSON, or throws a TransformError with the line and column of the problem. */
function parseJson(input: string): Json {
  try { return JSON.parse(input) as Json; }
  catch {
    const issue = describeJsonIssue(input);
    throw new TransformError(issue?.message ?? "This isn’t valid JSON.", issue?.line, issue?.column);
  }
}

const isObject = (value: Json): value is { [key: string]: Json } => typeof value === "object" && value !== null && !Array.isArray(value);
const indentOf = (value: string | number) => value === "tab" ? "\t" : Number(value);

export const minifyJson = (input: string) => JSON.stringify(parseJson(input));

export function sortKeys(input: string, options: { order: "asc" | "desc"; indent: string | number; arrays: boolean }) {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const sort = (value: Json): Json => {
    if (Array.isArray(value)) {
      const items = value.map(sort);
      return options.arrays && items.every((item) => typeof item !== "object" || item === null) ? [...items].sort((a, b) => collator.compare(String(a), String(b))) : items;
    }
    if (!isObject(value)) return value;
    const keys = Object.keys(value).sort(collator.compare);
    if (options.order === "desc") keys.reverse();
    return Object.fromEntries(keys.map((key) => [key, sort(value[key])]));
  };
  return JSON.stringify(sort(parseJson(input)), null, indentOf(options.indent));
}

/** {"a":{"b":[1]}} → {"a.b.0": 1} (or "a.b[0]" with bracket style). Empty objects and arrays are kept as values. */
export function flatten(input: string, options: { separator: string; brackets: boolean; indent: string | number }) {
  const out: Record<string, Json> = {};
  const walk = (value: Json, path: string) => {
    if (Array.isArray(value) && value.length) value.forEach((item, index) => walk(item, options.brackets ? `${path}[${index}]` : path ? path + options.separator + index : String(index)));
    else if (isObject(value) && Object.keys(value).length) for (const [key, child] of Object.entries(value)) walk(child, path ? path + options.separator + key : key);
    else out[path] = value;
  };
  const root = parseJson(input);
  if (!isObject(root) && !Array.isArray(root)) throw new TransformError("Flattening needs a JSON object or array.");
  walk(root, "");
  return JSON.stringify(out, null, indentOf(options.indent));
}

export function unflatten(input: string, options: { separator: string; indent: string | number }) {
  const flat = parseJson(input);
  if (!isObject(flat)) throw new TransformError("Unflattening needs a flat JSON object, like {\"a.b\": 1}.");
  const root: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat)) {
    const parts = key.replace(/\[(\d+)\]/g, options.separator + "$1").split(options.separator).filter((part) => part !== "");
    let node = root;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) node[part] = value;
      else node = (node[part] ??= {}) as Record<string, unknown>;
    });
  }
  // Objects whose keys are exactly 0, 1, 2, … become arrays.
  const arrays = (value: unknown): unknown => {
    if (typeof value !== "object" || value === null) return value;
    const entries = Object.entries(value).map(([key, child]) => [key, arrays(child)] as const);
    return entries.length && entries.every(([key], index) => key === String(index)) ? entries.map(([, child]) => child) : Object.fromEntries(entries);
  };
  return JSON.stringify(arrays(root), null, indentOf(options.indent));
}

/** A readable report: valid or not (with where), the top-level type, size, and depth. */
export function validateJson(input: string) {
  if (!input.trim()) return "";
  const value = parseJson(input);
  let nodes = 0, depth = 0;
  const walk = (node: Json, level: number) => {
    nodes++; depth = Math.max(depth, level);
    if (Array.isArray(node)) node.forEach((child) => walk(child, level + 1));
    else if (isObject(node)) Object.values(node).forEach((child) => walk(child, level + 1));
  };
  walk(value, 0);
  const type = Array.isArray(value) ? `array with ${value.length} item${value.length === 1 ? "" : "s"}` : isObject(value) ? `object with ${Object.keys(value).length} key${Object.keys(value).length === 1 ? "" : "s"}` : typeof value === "string" ? "string" : value === null ? "null" : typeof value;
  return `✓ Valid JSON\n\nTop level: ${type}\nValues: ${nodes.toLocaleString()}\nDepth: ${depth}\nSize: ${new TextEncoder().encode(input).length.toLocaleString()} bytes`;
}

// ---------- JSON to TypeScript ----------

const identifier = (key: string) => /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
const typeName = (key: string, fallback: string) => pascalCase(key).replace(/^\d/, "_$&") || fallback;

/**
 * Infers TypeScript types from sample JSON. Arrays of objects are merged into one type, with keys
 * missing from some items marked optional; mixed values become unions.
 */
export function jsonToTypeScript(input: string, options: { root: string; style: "interface" | "type"; optionalNulls: boolean; exportTypes: boolean }) {
  const value = parseJson(input);
  const declarations: string[] = [];
  const used = new Set<string>();
  const unique = (name: string) => { let candidate = name, n = 2; while (used.has(candidate)) candidate = name + n++; used.add(candidate); return candidate; };
  const keyword = options.exportTypes ? "export " : "";

  const typeOf = (samples: Json[], name: string): string => {
    const kinds = new Set<string>();
    const objects = samples.filter(isObject);
    const arrays = samples.filter(Array.isArray) as Json[][];
    for (const sample of samples) {
      if (sample === null) kinds.add("null");
      else if (typeof sample !== "object") kinds.add(typeof sample);
    }
    if (objects.length) kinds.add(objectType(objects, name));
    if (arrays.length) {
      const items = arrays.flat();
      const inner = items.length ? typeOf(items, name.replace(/s$/, "") === name ? name + "Item" : name.replace(/s$/, "")) : "unknown";
      kinds.add(inner.includes(" | ") ? `(${inner})[]` : `${inner}[]`);
    }
    return [...kinds].join(" | ") || "unknown";
  };
  const objectType = (objects: { [key: string]: Json }[], name: string) => {
    const typeId = unique(typeName(name, "Item"));
    const keys = [...new Set(objects.flatMap(Object.keys))];
    const lines = keys.map((key) => {
      const present = objects.filter((object) => key in object).map((object) => object[key]);
      const optional = present.length < objects.length || (options.optionalNulls && present.every((value) => value === null));
      return `  ${identifier(key)}${optional ? "?" : ""}: ${typeOf(present, key)};`;
    });
    const body = lines.length ? `{\n${lines.join("\n")}\n}` : "Record<string, unknown>";
    declarations.unshift(options.style === "interface" && lines.length ? `${keyword}interface ${typeId} ${body}` : `${keyword}type ${typeId} = ${body};`);
    return typeId;
  };

  const rootName = typeName(options.root, "Root");
  if (isObject(value)) objectType([value], rootName);
  else declarations.push(`${keyword}type ${unique(rootName)} = ${typeOf([value], rootName + "Item")};`);
  // Declarations were collected inner-first; show the root first.
  const rootIndex = declarations.findIndex((declaration) => new RegExp(`(interface|type) ${rootName}\\b`).test(declaration));
  if (rootIndex > 0) declarations.unshift(...declarations.splice(rootIndex, 1));
  return declarations.join("\n\n") + "\n";
}

// ---------- JSON Schema ----------

const formats: [string, RegExp][] = [
  ["date-time", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/],
  ["date", /^\d{4}-\d{2}-\d{2}$/],
  ["email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/],
  ["uri", /^https?:\/\/\S+$/],
  ["uuid", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i],
];

/** A JSON Schema (draft 2020-12) describing the sample: types, required keys, array items, and common string formats. */
export function jsonSchema(input: string, options: { title: string; required: boolean; formats: boolean; indent: string | number }) {
  const schemaOf = (samples: Json[]): Record<string, unknown> => {
    const types = new Set<string>();
    for (const sample of samples) types.add(sample === null ? "null" : Array.isArray(sample) ? "array" : typeof sample === "number" ? (Number.isInteger(sample) ? "integer" : "number") : typeof sample);
    if (types.has("integer") && types.has("number")) types.delete("integer");
    const schema: Record<string, unknown> = { type: types.size === 1 ? [...types][0] : [...types] };
    const objects = samples.filter(isObject);
    if (objects.length) {
      const keys = [...new Set(objects.flatMap(Object.keys))];
      schema.properties = Object.fromEntries(keys.map((key) => [key, schemaOf(objects.filter((object) => key in object).map((object) => object[key]))]));
      const required = keys.filter((key) => objects.every((object) => key in object));
      if (options.required && required.length) schema.required = required;
    }
    const arrays = samples.filter(Array.isArray) as Json[][];
    if (arrays.length) { const items = arrays.flat(); if (items.length) schema.items = schemaOf(items); }
    const strings = samples.filter((sample): sample is string => typeof sample === "string");
    if (options.formats && strings.length && strings.length === samples.length) {
      const match = formats.find(([, pattern]) => strings.every((value) => pattern.test(value)));
      if (match) schema.format = match[0];
    }
    return schema;
  };
  const schema = { $schema: "https://json-schema.org/draft/2020-12/schema", ...(options.title ? { title: options.title } : {}), ...schemaOf([parseJson(input)]) };
  return JSON.stringify(schema, null, indentOf(options.indent));
}

// ---------- YAML ----------

export async function yamlToJson(input: string, indent: string | number) {
  const { parseAllDocuments } = await import("yaml");
  const documents = parseAllDocuments(input);
  const docs = Array.isArray(documents) ? documents : [documents];
  for (const doc of docs) if (doc.errors.length) { const error = doc.errors[0]; throw new TransformError(error.message.split("\n")[0], error.linePos?.[0].line, error.linePos?.[0].col); }
  const values = docs.map((doc) => doc.toJS());
  return JSON.stringify(values.length === 1 ? values[0] : values, null, indentOf(indent));
}
export async function jsonToYaml(input: string, indent: number) {
  const { stringify } = await import("yaml");
  return stringify(parseJson(input), { indent, lineWidth: 0 });
}

// ---------- SQL ----------

export type Dialect = "postgresql" | "mysql" | "sqlserver" | "sqlite";
const quoteName = (name: string, dialect: Dialect) => dialect === "mysql" ? "`" + name.replace(/`/g, "``") + "`" : dialect === "sqlserver" ? "[" + name.replace(/]/g, "]]") + "]" : '"' + name.replace(/"/g, '""') + '"';
const sqlString = (value: string) => "'" + value.replace(/'/g, "''") + "'";
function sqlValue(value: unknown, dialect: Dialect): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return dialect === "postgresql" ? String(value).toUpperCase() : value ? "1" : "0";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "object") return sqlString(JSON.stringify(value));
  return sqlString(String(value));
}
function columnType(values: unknown[], dialect: Dialect) {
  const present = values.filter((value) => value !== null && value !== undefined);
  if (!present.length) return "TEXT";
  if (present.every((value) => typeof value === "boolean")) return dialect === "sqlserver" ? "BIT" : dialect === "mysql" ? "TINYINT(1)" : "BOOLEAN";
  if (present.every((value) => typeof value === "number" && Number.isInteger(value))) return Math.max(...present.map((value) => Math.abs(value as number))) > 2147483647 ? "BIGINT" : "INTEGER";
  if (present.every((value) => typeof value === "number")) return { sqlserver: "FLOAT", mysql: "DOUBLE", sqlite: "REAL", postgresql: "DOUBLE PRECISION" }[dialect];
  if (present.some((value) => typeof value === "object")) return dialect === "postgresql" ? "JSONB" : dialect === "mysql" ? "JSON" : "TEXT";
  return dialect === "sqlserver" ? "NVARCHAR(MAX)" : "TEXT";
}

export function rowsToSql(rows: Record<string, unknown>[], options: { table: string; dialect: Dialect; create: boolean; batch: boolean }) {
  if (!rows.length) throw new TransformError("There are no rows to insert.");
  const columns = [...new Set(rows.flatMap(Object.keys))];
  const table = options.table.split(".").map((part) => quoteName(part, options.dialect)).join(".");
  const names = columns.map((column) => quoteName(column, options.dialect)).join(", ");
  const out: string[] = [];
  if (options.create) out.push(`CREATE TABLE ${table} (\n${columns.map((column) => `  ${quoteName(column, options.dialect)} ${columnType(rows.map((row) => row[column]), options.dialect)}`).join(",\n")}\n);\n`);
  const tuple = (row: Record<string, unknown>) => "(" + columns.map((column) => sqlValue(row[column], options.dialect)).join(", ") + ")";
  if (options.batch) {
    // SQL Server allows at most 1,000 rows per VALUES list.
    for (let start = 0; start < rows.length; start += 1000) out.push(`INSERT INTO ${table} (${names}) VALUES\n${rows.slice(start, start + 1000).map((row) => "  " + tuple(row)).join(",\n")};`);
  } else out.push(...rows.map((row) => `INSERT INTO ${table} (${names}) VALUES ${tuple(row)};`));
  return out.join("\n") + "\n";
}

export function jsonToSql(input: string, options: { table: string; dialect: Dialect; create: boolean; batch: boolean }) {
  const value = parseJson(input);
  const rows = Array.isArray(value) ? value : [value];
  if (!rows.every(isObject)) throw new TransformError("Use a JSON object or an array of objects, one per row.");
  return rowsToSql(rows, options);
}

export function csvToSql(input: string, options: { table: string; dialect: Dialect; create: boolean; batch: boolean; infer: boolean }) {
  const csv = analyzeCsv(input, { delimiter: "auto", header: true });
  if (csv.issues.length && !csv.rows.length) throw new TransformError(csv.issues[0].message);
  const convert = (value: string): unknown => {
    if (!options.infer) return value;
    if (value === "") return null;
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)) return Number(value);
    if (/^(true|false)$/i.test(value)) return value.toLowerCase() === "true";
    return value;
  };
  const rows = csv.rows.map((row) => Object.fromEntries(csv.headers.map((header, index) => [header || "column_" + (index + 1), convert(row.fields[index]?.value ?? "")])));
  return rowsToSql(rows, options);
}

/** A list (one per line, or comma separated) as a SQL IN clause. Numbers stay unquoted unless forced. */
export function sqlInClause(input: string, options: { quote: "auto" | "always" | "never"; unique: boolean; column: string }) {
  let values = input.split(/[\n,]+/).map((value) => value.trim().replace(/^(['"])(.*)\1$/, "$2")).filter(Boolean);
  if (options.unique) values = [...new Set(values)];
  if (!values.length) return "";
  const numeric = values.every((value) => /^-?\d+(\.\d+)?$/.test(value));
  const quote = options.quote === "always" || (options.quote === "auto" && !numeric);
  const list = values.map((value) => quote ? sqlString(value) : value).join(", ");
  return (options.column ? options.column + " " : "") + `IN (${list})`;
}
