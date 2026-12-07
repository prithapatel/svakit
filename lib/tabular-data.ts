import { parseTree } from "jsonc-parser";
import type { Node, ParseError } from "jsonc-parser";

export const delimiters = { ",": "Comma", "\t": "Tab", ";": "Semicolon", "|": "Pipe" } as const;
export type Delimiter = keyof typeof delimiters;
export type CsvOptions = { delimiter: Delimiter | "auto"; header: boolean };
export type DataIssue = { offset: number; length: number; message: string };
type CsvField = { value: string; start: number; end: number };
type CsvRow = { fields: CsvField[]; start: number; end: number };

function readRows(input: string, delimiter: Delimiter, limit = Infinity) {
  const rows: CsvRow[] = [];
  let cursor = input.charCodeAt(0) === 0xfeff ? 1 : 0;
  const atBreak = () => input[cursor] === "\n" || input[cursor] === "\r";
  const fail = (offset: number, message: string) => ({ rows, issue: { offset, length: 1, message } });

  while (cursor < input.length && rows.length < limit) {
    const rowStart = cursor;
    if (atBreak()) {
      cursor += input[cursor] === "\r" && input[cursor + 1] === "\n" ? 2 : 1;
      continue;
    }
    const fields: CsvField[] = [];
    while (true) {
      const start = cursor;
      let value: string;
      if (input[cursor] === '"') {
        cursor++;
        let segment = cursor;
        const parts: string[] = [];
        while (true) {
          const quote = input.indexOf('"', cursor);
          if (quote < 0) return fail(start, "Close this quoted field with a double quote.");
          cursor = quote + 1;
          if (input[cursor] !== '"') {
            parts.push(input.slice(segment, quote));
            break;
          }
          parts.push(input.slice(segment, cursor));
          cursor++;
          segment = cursor;
        }
        if (cursor < input.length && input[cursor] !== delimiter && !atBreak()) {
          return fail(cursor, "Put a delimiter or line break after the closing quote.");
        }
        value = parts.join("");
      } else {
        while (cursor < input.length && input[cursor] !== delimiter && !atBreak()) {
          if (input[cursor] === '"') return fail(cursor, "Wrap this field in double quotes and double any quotes inside it.");
          cursor++;
        }
        value = input.slice(start, cursor);
      }
      fields.push({ value, start, end: cursor });
      if (input[cursor] !== delimiter) break;
      cursor++;
    }
    rows.push({ fields, start: rowStart, end: cursor });
    if (atBreak()) cursor += input[cursor] === "\r" && input[cursor + 1] === "\n" ? 2 : 1;
  }
  return { rows, issue: null };
}

export function analyzeCsv(input: string, options: CsvOptions, nest = false) {
  let delimiter: Delimiter = ",";
  if (options.delimiter !== "auto") {
    delimiter = options.delimiter;
  } else {
    let width = 1;
    for (const candidate of Object.keys(delimiters) as Delimiter[]) {
      const fields = readRows(input, candidate, 1).rows[0]?.fields.length ?? 0;
      if (fields > width) {
        width = fields;
        delimiter = candidate;
      }
    }
  }
  const parsed = readRows(input, delimiter);
  const rows = options.header ? parsed.rows.slice(1) : parsed.rows;
  const first = parsed.rows[0];
  const width = first?.fields.length ?? 0;
  const headers = first?.fields.map((field, index) => options.header ? field.value : "column_" + (index + 1)) ?? [];
  const issues: DataIssue[] = [];
  let issueCount = 0;
  const add = (issue: DataIssue) => {
    issueCount++;
    if (issues.length < 25) issues.push(issue);
  };
  const seen = new Set<string>();
  const branches = new Set<string>();
  if (options.header && first) {
    for (const field of first.fields) {
      const name = field.value;
      const segments = nest ? name.split(".") : [name];
      const ancestors: string[] = [];
      let path = segments[0];
      for (const segment of segments.slice(1)) {
        ancestors.push(path);
        path += "." + segment;
      }
      let message = "";
      if (!name.trim()) message = "Give this column a name.";
      else if (seen.has(name)) message = "Rename this duplicate column.";
      else if (nest && (segments.some((segment) => !segment.trim()) || branches.has(name) || ancestors.some((key) => seen.has(key)))) {
        message = "Choose a unique dotted path for this column or turn off nesting.";
      }
      if (message) add({ offset: field.start, length: Math.max(1, field.end - field.start), message });
      seen.add(name);
      for (const ancestor of ancestors) branches.add(ancestor);
    }
  }
  for (const row of rows) {
    const count = row.fields.length;
    if (count !== width) {
      const extra = row.fields[width];
      add({
        offset: extra?.start ?? row.start,
        length: extra ? Math.max(1, extra.end - extra.start) : Math.max(1, row.end - row.start),
        message: count < width ? "This row has " + count + " fields. Add " + (width - count) + " to match the expected " + width + "."
          : "This row has " + count + " fields. Remove extra fields or quote values containing the delimiter.",
      });
    }
  }
  if (parsed.issue) add(parsed.issue);
  if (!first && !parsed.issue) add({ offset: 0, length: 0, message: "Enter at least one row." });
  return { delimiter, rows, headers, issues, issueCount };
}

export function issuePosition(input: string, offset: number) {
  const lines = input.slice(0, offset).split(/\r\n?|\n/);
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

type JsonFields = Map<string, string | JsonFields>;

export function csvAsJson(csv: ReturnType<typeof analyzeCsv>, infer: boolean, nest: boolean) {
  const render = (fields: JsonFields, indent: string): string => {
    const inner = indent + "  ";
    const entries = Array.from(fields, ([key, value]) => inner + JSON.stringify(key) + ": " +
      (typeof value === "string" ? value : render(value, inner)));
    return "{\n" + entries.join(",\n") + "\n" + indent + "}";
  };
  if (!csv.rows.length) return "[]\n";
  const records = csv.rows.map((row) => {
    const root: JsonFields = new Map();
    csv.headers.forEach((name, index) => {
      const path = nest ? name.split(".") : [name];
      let fields = root;
      for (const part of path.slice(0, -1)) {
        const child = fields.get(part);
        if (child instanceof Map) fields = child;
        else {
          const next: JsonFields = new Map();
          fields.set(part, next);
          fields = next;
        }
      }
      const value = row.fields[index].value;
      const scalar = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(value);
      fields.set(path[path.length - 1], infer && scalar && value.trim() === value ? value : JSON.stringify(value));
    });
    return "  " + render(root, "  ");
  });
  return "[\n" + records.join(",\n") + "\n]\n";
}

function tableValue(node: Node, input: string): string {
  switch (node.type) {
    case "string": return node.value;
    case "null": return "";
    case "array": return (node.children ?? []).map((child) => child.type === "object" || child.type === "array"
      ? input.slice(child.offset, child.offset + child.length) : tableValue(child, input)).join("; ");
    default: return input.slice(node.offset, node.offset + node.length);
  }
}

export function jsonAsCsv(input: string, delimiter: Delimiter) {
  const errors: ParseError[] = [];
  const root = parseTree(input, errors, { disallowComments: true });
  if (errors.length || !root) return { output: null, rows: 0, issue: errors[0] ?? { offset: 0, length: 0 } };
  const entries = root.type === "array" ? root.children ?? [] : [root];
  const headers = new Set<string>();
  let conflict: DataIssue | null = null;
  const rows = entries.map((entry) => {
    const row = new Map<string, string>();
    const collect = (node: Node, prefix: string | null) => {
      if (node.type === "object" && (prefix === null || node.children?.length)) {
        for (const property of node.children ?? []) {
          const [key, value] = property.children ?? [];
          if (key && value) collect(value, prefix === null ? key.value : prefix + "." + key.value);
        }
        return;
      }
      const column = prefix ?? "value";
      if (row.has(column)) {
        conflict ??= { offset: node.offset, length: node.length, message: 'More than one value maps to column "' + column + '". Rename one field.' };
      }
      row.set(column, tableValue(node, input));
      headers.add(column);
    };
    collect(entry, null);
    return row;
  });
  if (conflict) return { output: null, rows: 0, issue: conflict as DataIssue };
  const columns = [...headers];
  const escape = (value: string) => value === "" || value.includes(delimiter) || /["\r\n]/.test(value)
    ? '"' + value.replaceAll('"', '""') + '"' : value;
  const write = (cells: string[]) => cells.map(escape).join(delimiter);
  const output = columns.length ? [write(columns), ...rows.map((row) => write(columns.map((name) => row.get(name) ?? "")))].join("\r\n") + "\r\n" : "";
  return { output, rows: rows.length, issue: null };
}
