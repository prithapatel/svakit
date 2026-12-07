import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCsv, csvAsJson, issuePosition, jsonAsCsv } from "../lib/tabular-data.ts";

const withHeader = { delimiter: "auto", header: true } as const;

test("CSV reads BOM, quoted delimiters and newlines, escaped quotes, and empty final cells", () => {
  const csv = analyzeCsv('\uFEFFname;notes;id\r\n"Ada; A.";"London\r\nsaid ""hi""";\r\nGrace;東京;007\r\n', withHeader);
  assert.equal(csv.delimiter, ";");
  assert.equal(csv.issueCount, 0);
  assert.deepEqual(JSON.parse(csvAsJson(csv, false, false)), [
    { name: "Ada; A.", notes: 'London\r\nsaid "hi"', id: "" },
    { name: "Grace", notes: "東京", id: "007" },
  ]);
});

test("CSV diagnostics use physical lines and flag malformed quoting, duplicate columns, and inconsistent row widths", () => {
  const input = 'name,score,score\r\n"Grace\r\nHopper",97,90\r\nAda,98\r\nTim,88,89,90\r\n';
  const csv = analyzeCsv(input, withHeader);
  assert.equal(csv.issueCount, 3);
  assert.deepEqual(csv.issues.map((issue) => issuePosition(input, issue.offset)), [
    { line: 1, column: 12 }, { line: 4, column: 1 }, { line: 5, column: 11 },
  ]);
  assert.match(analyzeCsv('name,score\n"Ada,98', withHeader).issues[0].message, /Close this quoted field/);
  assert.match(analyzeCsv('name,score\n"Ada"x,98', withHeader).issues[0].message, /after the closing quote/);
});

test("CSV supports headerless data and opt-in nested paths and type inference without losing identifiers", () => {
  const withoutHeader = analyzeCsv("Ada\t97\nGrace\t98", { delimiter: "\t", header: false });
  assert.deepEqual(JSON.parse(csvAsJson(withoutHeader, false, false)), [
    { column_1: "Ada", column_2: "97" }, { column_1: "Grace", column_2: "98" },
  ]);
  const csv = analyzeCsv('person.active,person.id,big,note\ntrue,007,9007199254740993,"1\n"', withHeader, true);
  const json = csvAsJson(csv, true, true);
  assert.match(json, /"big": 9007199254740993/);
  assert.deepEqual(JSON.parse(json).map(({ person, note }: Record<string, unknown>) => ({ person, note })), [
    { person: { active: true, id: "007" }, note: "1\n" },
  ]);
  assert.equal(analyzeCsv("a,a.b\n1,2", withHeader, true).issueCount, 1);
  assert.equal(analyzeCsv("a.b,a\n1,2", withHeader, true).issueCount, 1);
  const special = csvAsJson(analyzeCsv("__proto__.flag\ntrue", withHeader, true), true, true);
  const record = JSON.parse(special)[0];
  assert.equal(Object.hasOwn(record, "__proto__"), true);
  assert.equal(record.__proto__.flag, true);
  assert.equal(Object.prototype.hasOwnProperty("flag"), false);
});

test("JSON converts nested records with exact numeric literals and detects overlapping columns", () => {
  const converted = jsonAsCsv('[{"name":"Ada, A.","meta":{"id":9007199254740993},"tags":["a","b"]},{"name":"Grace","meta":{"id":null}}]', ",");
  assert.equal(converted.output, 'name,meta.id,tags\r\n"Ada, A.",9007199254740993,a; b\r\nGrace,"",""\r\n');
  assert.equal(converted.rows, 2);
  assert.equal(converted.issue, null);
  assert.equal(jsonAsCsv('{"key":1,"key":2}', ",").output, null);
  assert.equal(jsonAsCsv('{"a.b":1,"a":{"b":2}}', ",").output, null);
  assert.equal(jsonAsCsv('[{"a":1},]', ",").output, null);
});
