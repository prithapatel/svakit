import assert from "node:assert/strict";
import test from "node:test";
import jsQR from "jsqr";
import { evaluate, formatResult, gamma } from "../lib/calc/expression.ts";
import type { EvalContext } from "../lib/calc/expression.ts";
import * as codes from "../lib/utilities/codes.ts";
import * as rnd from "../lib/utilities/random.ts";
import * as zones from "../lib/utilities/zones.ts";
import * as audio from "../lib/utilities/audio.ts";
import { seededRandom } from "../lib/dev/data.ts";

const ctx: EvalContext = { angle: "deg", ans: 7, memory: 3 };
const calc = (text: string, extra: Partial<EvalContext> = {}) => formatResult(evaluate(text, { ...ctx, ...extra }));

test("expression evaluator follows maths conventions", () => {
  assert.equal(calc("2 + 3 × 4"), "14");
  assert.equal(calc("(2 + 3) × 4"), "20");
  assert.equal(calc("2^3^2"), "512", "^ is right-associative");
  assert.equal(calc("-2^2"), "-4", "unary minus binds looser than ^");
  assert.equal(calc("2(3+4)"), "14", "implicit multiplication");
  assert.equal(calc("2π"), formatResult(2 * Math.PI));
  assert.equal(calc("2sin(30) + √(16) × 3!"), "25", "the example from the placeholder");
  assert.equal(calc("sin 30"), "0.5");
  assert.equal(calc("sin(180)"), "0", "no floating-point noise at exact angles");
  assert.equal(calc("cos(90)"), "0");
  assert.equal(calc("asin(1)"), "90");
  assert.equal(calc("sin(pi/2)", { angle: "rad" }), "1");
  assert.equal(calc("sin(100)", { angle: "grad" }), "1");
  assert.equal(calc("50 + 10%"), "55", "desk-calculator percent");
  assert.equal(calc("50 - 10%"), "45");
  assert.equal(calc("200 × 15%"), "30");
  assert.equal(calc("10 mod 3"), "1");
  assert.equal(calc("-7 mod 3"), "2");
  assert.equal(calc("5 nCr 2"), "10");
  assert.equal(calc("5nPr2"), "20");
  assert.equal(calc("log(1000)"), "3");
  assert.equal(calc("log(8, 2)"), "3");
  assert.equal(calc("logb(81, 3)"), "4");
  assert.equal(calc("ln(e)"), "1");
  assert.equal(calc("root(27, 3)"), "3");
  assert.equal(calc("root(-8, 3)"), "-2");
  assert.equal(calc("|-5| + abs(-2)"), "7");
  assert.equal(calc("round(3.14159, 2)"), "3.14");
  assert.equal(calc("gcd(12, 18) + lcm(4, 6)"), "18");
  assert.equal(calc("Ans × 2 + M"), "17");
  assert.equal(calc("3²"), "9");
  assert.equal(calc("0.1 + 0.2"), "0.3");
  assert.equal(calc("2E3"), "2000");
  assert.equal(calc("1/3 × 3"), "1");
  assert.equal(calc("0.5!"), formatResult(Math.sqrt(Math.PI) / 2), "factorial of a fraction uses gamma");
  assert.ok(Math.abs(gamma(5) - 24) < 1e-9);
});

test("expression errors are explained", () => {
  for (const [text, message] of [["1/0", /divide by zero/], ["(2+3", /closing bracket/], ["2+3)", /without a matching/], ["sqrt(-4)", /negative/], ["tan(90)", /undefined/], ["asin(2)", /only accepts/], ["foo(2)", /known function/], ["", /Type an expression/], ["2 +", /ends too early/], ["(-3)!", /negative/]] as const)
    assert.throws(() => evaluate(text, ctx), message, text);
});

test("result formats", () => {
  assert.equal(formatResult(1234.5678, "fix", 2), "1234.57");
  assert.equal(formatResult(1234.5678, "sci", 3), "1.235e3");
  assert.equal(formatResult(12345, "eng", 3), "12.35e3");
  assert.equal(formatResult(1e20), "1e20");
  assert.equal(formatResult(Infinity), "∞");
});

test("QR payloads", () => {
  assert.equal(codes.wifiPayload({ ssid: "Café;Net", password: "p:ss\"word", security: "WPA", hidden: false }), 'WIFI:T:WPA;S:Café\\;Net;P:p\\:ss\\"word;;');
  assert.equal(codes.wifiPayload({ ssid: "Open", password: "x", security: "nopass", hidden: true }), "WIFI:T:nopass;S:Open;H:true;;");
  const card = codes.vcardPayload({ first: "Ana", last: "Silva", org: "Acme, Inc.", title: "", phone: "+1 555 0100", mobile: "", email: "ana@example.com", url: "", street: "", city: "Lisbon", region: "", postcode: "", country: "Portugal", note: "Line 1\nLine 2" });
  assert.match(card, /^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:Silva;Ana;;;\r\nFN:Ana Silva\r\nORG:Acme\\, Inc\.\r\n/);
  assert.match(card, /ADR;TYPE=WORK:;;;Lisbon;;;Portugal/);
  assert.match(card, /NOTE:Line 1\\nLine 2/);
  assert.equal(codes.qrPayload("url", { url: "example.com" }), "https://example.com");
  assert.equal(codes.qrPayload("email", { email: "a@b.co", subject: "Hi there", body: "" }), "mailto:a@b.co?subject=Hi%20there");
  assert.equal(codes.qrPayload("sms", { phone: "+1 (555) 010-0", message: "Hi" }), "SMSTO:+15550100:Hi");
});

test("generated QR codes decode to the same text", () => {
  for (const [text, ecc] of [["https://example.com/svakit?x=1", "M"], ["WIFI:T:WPA;S:Home;P:secret;;", "H"], ["Unicode ✓ café", "Q"]] as const) {
    const m = codes.qrMatrix(text, ecc), scale = 6, margin = 4, size = (m.size + margin * 2) * scale;
    const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.dark(x, y))
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) { const i = (((y + margin) * scale + dy) * size + (x + margin) * scale + dx) * 4; pixels[i] = pixels[i + 1] = pixels[i + 2] = 0; }
    assert.equal(jsQR(pixels, size, size)?.data, text, text);
  }
  const svg = codes.qrSvg(codes.qrMatrix("hi", "M"), { fg: "#000000", bg: "#ffffff", margin: 4, rounded: true });
  assert.match(svg, /^<svg[^>]+viewBox="0 0 29 29"/);
  assert.ok(codes.contrast("#000000", "#ffffff") > 20 && codes.contrast("#777777", "#888888") < 1.5);
});

test("barcode inputs: check digits are added or verified", async () => {
  assert.equal(codes.gs1CheckDigit("590123412345"), "7");
  assert.equal(codes.gs1CheckDigit("03600029145"), "2");
  assert.equal(codes.gs1CheckDigit("9638507"), "4");
  assert.deepEqual(codes.prepareBarcode("ean13", "590123412345"), { text: "5901234123457", note: "Check digit 7 added." });
  assert.deepEqual(codes.prepareBarcode("ean13", "5901234123457"), { text: "5901234123457" });
  assert.match((codes.prepareBarcode("ean13", "5901234123458") as { error: string }).error, /should be 7/);
  assert.match((codes.prepareBarcode("upca", "12AB") as { error: string }).error, /digits only/);
  assert.deepEqual(codes.prepareBarcode("code39", "svk-42"), { text: "SVK-42", note: "Code 39 has no lowercase; letters were capitalized." });
  for (const type of Object.keys(codes.barcodeTypes) as codes.BarcodeType[]) {
    const prepared = codes.prepareBarcode(type, codes.barcodeTypes[type].example);
    assert.ok("text" in prepared, type);
    const svg = await codes.barcodeSvg(type, prepared.text, { showText: true, height: 12, color: "#000000", background: "#ffffff" });
    assert.match(svg, /^<svg/, type);
  }
});

test("random generators", () => {
  const random = seededRandom(7);
  const unique = rnd.randomNumbers({ min: 1, max: 10, count: 10, unique: true, decimals: 0, sort: "asc" }, random);
  assert.deepEqual(unique, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.throws(() => rnd.randomNumbers({ min: 1, max: 5, count: 6, unique: true, decimals: 0, sort: "none" }), /only 5/);
  const decimals = rnd.randomNumbers({ min: 0, max: 1, count: 50, unique: false, decimals: 2, sort: "none" }, random);
  assert.ok(decimals.every((v) => v >= 0 && v <= 1 && Number(v.toFixed(2)) === v));
  // Unbiased: each face of a die appears about equally often.
  const counts = Array(6).fill(0);
  for (let i = 0; i < 60000; i++) counts[rnd.randomInt(1, 6) - 1]++;
  assert.ok(counts.every((c) => Math.abs(c - 10000) < 500), String(counts));
  const roll = rnd.rollDice("3d6 + 2", random);
  assert.equal(roll.groups[0].rolls.length, 3);
  assert.ok(roll.total >= 5 && roll.total <= 20 && roll.min === 5 && roll.max === 20);
  assert.equal(rnd.parseDice("d%").dice[0].sides, 100);
  assert.throws(() => rnd.parseDice("2x6"), /dice notation/);
  assert.equal(new Set(rnd.pickItems(["a", "b", "c", "d"], 4, random)).size, 4);
  const teams = rnd.makeTeams(["a", "b", "c", "d", "e"], 2, random);
  assert.deepEqual(teams.map((t) => t.length).sort(), [2, 3]);
  assert.equal(rnd.hslToHex(0, 100, 50), "#ff0000");
  assert.match(rnd.randomColor("pastel", random), /^#[0-9a-f]{6}$/);
  assert.equal(rnd.randomNames(5, "female", true, random).length, 5);
});

test("time zones handle daylight saving", () => {
  assert.equal(zones.zoneOffset("Asia/Kolkata", new Date("2026-06-01T00:00:00Z")), 330);
  assert.equal(zones.zoneOffset("America/New_York", new Date("2026-01-15T12:00:00Z")), -300);
  assert.equal(zones.zoneOffset("America/New_York", new Date("2026-07-15T12:00:00Z")), -240);
  assert.equal(zones.wallToInstant("Europe/London", 2026, 7, 1, 9, 0).toISOString(), "2026-07-01T08:00:00.000Z");
  assert.equal(zones.wallToInstant("Asia/Tokyo", 2026, 1, 1, 0, 0).toISOString(), "2025-12-31T15:00:00.000Z");
  // 2:30 on the spring-forward night doesn't exist in New York; it resolves to a real instant nearby.
  const gap = zones.wallToInstant("America/New_York", 2026, 3, 8, 2, 30);
  assert.ok(Math.abs(gap.getTime() - Date.parse("2026-03-08T07:30:00Z")) <= 3600000);
  assert.equal(zones.formatOffset(330), "UTC+5:30");
  assert.equal(zones.formatOffset(-240), "UTC−4");
  assert.equal(zones.dayShift("Pacific/Auckland", "America/Los_Angeles", new Date("2026-03-01T20:00:00Z")), 1);
  assert.ok(zones.allZones().length > 300);
});

test("audio helpers", () => {
  assert.equal(audio.noteFrequency(69), 440);
  assert.equal(audio.noteFrequency(60).toFixed(2), "261.63");
  assert.deepEqual(audio.nearestNote(445), { midi: 69, name: "A4", cents: 20 });
  const buffer = audio.fillNoise(new Float32Array(48000), "pink", seededRandom(1));
  const peak = buffer.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.1 && peak <= 1, "audible and not clipping: " + peak);
  assert.ok(buffer[0] === 0, "ends fade to avoid a click at the loop");
  const brown = audio.fillNoise(new Float32Array(48000), "brown", seededRandom(2));
  assert.ok(brown.every((v) => Math.abs(v) <= 1));
  const first = audio.scheduleBeats(0, 1.1, 0, 0, 120, 4);
  assert.deepEqual(first.beats.map((b) => [b.time, b.beat]), [[0, 0], [0.5, 1], [1, 2]]);
  const next = audio.scheduleBeats(1.1, 2.1, first.nextTime, first.nextBeat, 120, 4);
  assert.deepEqual(next.beats.map((b) => b.beat), [3, 0], "bars wrap and the accent returns");
  assert.equal(audio.tapTempo([0, 500, 1000, 1500]), 120);
  assert.equal(audio.tapTempo([0, 5000]), null, "a long pause starts over");
  assert.equal(audio.formatClock(3725000), "1:02:05");
  assert.equal(audio.formatClock(65430, true), "01:05.43");
});
