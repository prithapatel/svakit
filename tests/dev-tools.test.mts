import assert from "node:assert/strict";
import test from "node:test";
import * as c from "../lib/dev/crypto.ts";
import * as net from "../lib/dev/net.ts";
import * as web from "../lib/dev/web.ts";
import { patterns } from "../lib/dev/regex-library.ts";
import { transforms } from "../lib/transforms/index.ts";

const text = (value: string) => new TextEncoder().encode(value);
const fox = "The quick brown fox jumps over the lazy dog";

test("hashes match published test vectors", async () => {
  assert.equal(c.md5(text("")), "d41d8cd98f00b204e9800998ecf8427e");
  assert.equal(c.md5(text(fox)), "9e107d9d372bb6826bd81d3542a419d6");
  assert.equal(c.md5(new Uint8Array(1000).fill(97)), "cabe45dcc9ae5b66ba86600cca6b8ba8");
  assert.equal(await c.digest("SHA-1", text(fox)), "2fd4e1c67a2d28fced849ee1bb76e7391b93eb12");
  assert.equal(await c.digest("SHA-256", text("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(c.crc32(text(fox)), "414fa339");
  // RFC 4231 test case 2.
  const mac = await c.hmac("SHA-256", text("Jefe"), text("what do ya want for nothing?"));
  assert.equal(Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join(""), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  assert.match(await c.hashReport("abc", { algorithm: "all", key: "", upper: false }), /^MD5 {6}900150983cd24fb0d6963f7d28e17f72$/m);
});

test("TOTP matches the RFC 6238 test vectors", async () => {
  const key = text("12345678901234567890");
  for (const [seconds, code] of [[59, "94287082"], [1111111109, "07081804"], [1234567890, "89005924"], [20000000000, "65353130"]] as const)
    assert.equal(await c.totp(key, seconds * 1000, 30, 8, "SHA-1"), code);
  // The same key as Base32, as authenticator apps use it.
  assert.deepEqual(c.base32ToBytes("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"), key);
  const parsed = c.parseOtpauth("otpauth://totp/Example:ana@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&digits=6");
  assert.deepEqual([parsed.issuer, parsed.account, parsed.secret, parsed.period], ["Example", "ana@example.com", "JBSWY3DPEHPK3PXP", 30]);
  assert.match(c.otpauthUri({ secret: "ABC", issuer: "My App", account: "ana", digits: 6, period: 30 }), /^otpauth:\/\/totp\/My%20App%3Aana\?secret=ABC&issuer=My%20App/);
});

test("IDs and random strings use the requested alphabet without bias", () => {
  assert.match(c.uuidV4(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const v7 = c.uuidV7(1735689600000);
  assert.equal(c.uuidVersion(v7), "7");
  assert.equal(c.uuidV7Time(v7), 1735689600000);
  assert.ok(c.uuidV7(1) < c.uuidV7(2), "v7 IDs sort by time");
  const id = c.nanoid(30, "abc");
  assert.match(id, /^[abc]{30}$/);
  // 30,000 draws from 3 symbols: each count should be close to 10,000.
  const counts = [0, 0, 0];
  for (const value of c.randomBelow(3, 30000)) counts[value]++;
  assert.ok(counts.every((count) => Math.abs(count - 10000) < 600), String(counts));
  assert.equal(c.alphabetFor({ upper: true, lower: false, digits: true, symbols: false, noAmbiguous: true, custom: "" }).includes("O"), false);
  assert.equal(Math.round(c.entropyBits(62, 16)), 95);
  assert.equal(c.collisionSafeLength(64, 1_000_000), 8);
  assert.equal(c.encodeBytes(Uint8Array.of(255, 0, 1), "base64url"), "_wAB");
  assert.equal(c.encodeBytes(text("f"), "base32"), "MY");
});

test("JWTs decode, sign, and verify (HS256, RS256, ES256)", async () => {
  // The well-known example token from jwt.io.
  const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  assert.deepEqual(c.decodeJwt(token).payload, { sub: "1234567890", name: "John Doe", iat: 1516239022 });
  assert.equal(await c.verifyJwt(token, "your-256-bit-secret"), true);
  assert.equal(await c.verifyJwt(token, "wrong"), false);
  assert.equal(await c.signJwt({ sub: "1234567890", name: "John Doe", iat: 1516239022 }, "HS256", "your-256-bit-secret"), token);
  const report = c.jwtReport(token, 1516239022000 + 60_000);
  assert.match(report, /Issued at: 2018-01-18T01:30:22\.000Z \(1 minute ago\)/);
  assert.throws(() => c.decodeJwt("abc"), /three parts/);
  for (const [alg, params] of [["RS256", { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: "SHA-256" }], ["ES256", { name: "ECDSA", namedCurve: "P-256" }]] as const) {
    const pair = await crypto.subtle.generateKey(params, true, ["sign", "verify"]) as CryptoKeyPair;
    const privatePem = c.toPem(await crypto.subtle.exportKey("pkcs8", pair.privateKey), "PRIVATE KEY");
    const publicPem = c.toPem(await crypto.subtle.exportKey("spki", pair.publicKey), "PUBLIC KEY");
    const signed = await c.signJwt({ hello: "world" }, alg, privatePem);
    assert.equal(await c.verifyJwt(signed, publicPem), true, alg);
  }
});

test("SSH keys use the OpenSSH formats", async () => {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const line = c.sshEd25519Public(raw, "ana@laptop");
  assert.match(line, /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43} ana@laptop$/);
  assert.match(await c.sshFingerprint(line), /^SHA256:[A-Za-z0-9+/]{43}$/);
  const seed = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).slice(-32);
  const pem = c.sshEd25519Private(raw, seed, "ana@laptop");
  const body = Uint8Array.from(atob(pem.split("\n").slice(1, -2).join("")), (char) => char.charCodeAt(0));
  assert.equal(new TextDecoder().decode(body.slice(0, 14)), "openssh-key-v1");
  const rsa = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: "SHA-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  assert.match(c.sshRsaPublic(await crypto.subtle.exportKey("jwk", rsa.publicKey)), /^ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQ/);
});

test("IPv4 conversion and subnets", () => {
  assert.equal(net.parseIPv4("3232235786"), net.parseIPv4("192.168.1.10"));
  assert.match(net.ipv4Report("192.168.1.10"), /Hex: {7}0xC0A8010A\n.*\n.*\nIPv6: {6}::ffff:192\.168\.1\.10/);
  const subnet = net.subnetReport("192.168.10.77/26");
  assert.match(subnet, /Network: {6}192\.168\.10\.64\/26/);
  assert.match(subnet, /Broadcast: {4}192\.168\.10\.127/);
  assert.match(subnet, /Usable hosts: 62/);
  assert.match(net.subnetReport("10.0.0.1 255.255.240.0"), /Network: {6}10\.0\.0\.0\/20/);
  assert.match(net.subnetReport("10.0.0.5/31"), /Usable hosts: 2/);
  assert.throws(() => net.parseCidr("10.0.0.0 255.0.255.0"), /contiguous/);
  assert.equal(net.splitCidr("10.0.0.0/24", "count", 3).split("\n").length, 4, "rounds up to a power of two");
  assert.match(net.splitCidr("10.0.0.0/24", "prefix", 26), /^10\.0\.0\.192\/26/m);
  assert.deepEqual(net.rangeToCidrs(net.parseIPv4("192.168.1.10"), net.parseIPv4("192.168.1.40")), ["192.168.1.10/31", "192.168.1.12/30", "192.168.1.16/28", "192.168.1.32/29", "192.168.1.40/32"]);
  assert.deepEqual(net.rangeToCidrs(0, 2 ** 32 - 1), ["0.0.0.0/0"]);
  assert.equal(net.ipv4Type(net.parseIPv4("100.70.1.1")), "Carrier-grade NAT (RFC 6598)");
});

test("IPv6 parsing and RFC 5952 compression", () => {
  assert.equal(net.compressIPv6(net.parseIPv6("2001:0db8:0000:0000:0000:ff00:0042:8329")), "2001:db8::ff00:42:8329");
  assert.equal(net.compressIPv6(net.parseIPv6("2001:db8:0:0:1:0:0:1")), "2001:db8::1:0:0:1", "the first of two equal zero runs is compressed");
  assert.equal(net.compressIPv6(net.parseIPv6("2001:db8:0:1:1:1:1:1")), "2001:db8:0:1:1:1:1:1", "a single zero group isn't compressed");
  assert.equal(net.expandIPv6(net.parseIPv6("::1")), "0000:0000:0000:0000:0000:0000:0000:0001");
  assert.equal(net.compressIPv6(net.parseIPv6("::ffff:192.0.2.128")), "::ffff:c000:280");
  assert.throws(() => net.parseIPv6("1::2::3"), /only once/);
  assert.match(net.ipv6Report("2001:db8::1/64"), /Network: {4}2001:db8::\/64/);
  assert.match(net.ipv6Report("fe80::1"), /Type: {7}Link-local/);
});

test("URLs: parse, clean tracking, build UTM links, GitHub parts", () => {
  assert.match(web.urlReport("shop.example.com/a/b?x=1"), /Host {7}shop\.example\.com/);
  assert.equal(web.cleanUrls("https://x.com/a?id=1&utm_source=t&fbclid=Z&gclid=Q#top", { onlyUtm: false, dropHash: true }), "https://x.com/a?id=1");
  assert.equal(web.cleanUrls("https://x.com/a?utm_source=t&fbclid=Z", { onlyUtm: true, dropHash: false }), "https://x.com/a?fbclid=Z");
  assert.equal(web.cleanUrls("https://www.amazon.de/Long-Name/dp/B08N5WRWNW/ref=x?th=1", { onlyUtm: false, dropHash: false }), "https://www.amazon.de/dp/B08N5WRWNW");
  assert.equal(web.buildUtm("https://ex.com/?a=1", { source: "News Letter", medium: "email", campaign: "", term: "", content: "", id: "" }, true), "https://ex.com/?a=1&utm_source=news_letter&utm_medium=email");
  assert.equal(web.buildQuery([["q", "a b"], ["", "skip"], ["n", "1"]], ""), "?q=a+b&n=1");
  assert.equal(JSON.parse(web.queryToJson("?a=1&t[]=x&t[]=y&a=2")).a.join(), "1,2");
  const gh = web.githubReport("git@github.com:owner/repo.git");
  assert.match(gh, /Owner: {4}owner\nRepo: {5}repo/);
  assert.match(web.githubReport("https://github.com/o/r/pull/12"), /Type: {5}Pull request[\s\S]*Number: {3}#12/);
  assert.throws(() => web.githubReport("https://gitlab.com/o/r"), /isn’t a GitHub URL/);
});

test("cron: parse, describe, and compute next runs", () => {
  const weekdays = web.parseCron("30 9 * * 1-5");
  assert.equal(web.describeCron(weekdays), "At 09:30, Monday through Friday");
  // Friday 2025-01-03 10:00 local → next is Monday 09:30.
  const runs = web.nextRuns(weekdays, new Date(2025, 0, 3, 10, 0), 2);
  assert.deepEqual(runs.map((run) => [run.getDate(), run.getHours(), run.getMinutes()]), [[6, 9, 30], [7, 9, 30]]);
  assert.equal(web.describeCron(web.parseCron("*/15 * * * *")), "Every 15 minutes");
  assert.equal(web.describeCron(web.parseCron("@daily")), "At 00:00");
  assert.match(web.describeCron(web.parseCron("0 12 1 jan,jul *")), /on the 1st of the month, in January and July/);
  // Both day fields set: either matches (cron's OR rule). 13th or any Friday in Jan 2025.
  const either = web.nextRuns(web.parseCron("0 0 13 * 5"), new Date(2025, 0, 1), 3).map((run) => run.getDate());
  assert.deepEqual(either, [3, 10, 13]);
  assert.equal(web.parseCron("0 0 * * 7").fields[4].join(), "0", "7 is Sunday too");
  assert.throws(() => web.parseCron("61 * * * *"), /out of range/);
  assert.throws(() => web.parseCron("* * *"), /five fields/);
});

test("regex helpers extract and split, with readable errors", () => {
  assert.equal(web.extractMatches("a1 b22 a1", { pattern: "[a-z](\\d+)", flags: "g", group: 1, unique: true, separator: "comma" }), "1, 22");
  assert.equal(web.splitByRegex("a, b;;c", { pattern: "[,;]", flags: "", trim: true, dropEmpty: true }), "a\nb\nc");
  assert.throws(() => web.makeRegex("(", ""), /Unterminated group|missing \)/i);
});

test("every library pattern matches its examples and rejects its counter-examples", () => {
  for (const pattern of patterns) {
    const anchored = new RegExp(pattern.pattern, pattern.flags.replace("g", ""));
    for (const sample of pattern.matches) assert.ok(anchored.test(sample), `${pattern.id} should match ${sample}`);
    for (const sample of pattern.rejects) assert.ok(!anchored.test(sample), `${pattern.id} should reject ${sample}`);
  }
  assert.equal(new Set(patterns.map((pattern) => pattern.id)).size, patterns.length);
});

test("SemVer tools parse, sort, and check ranges", async () => {
  const parsed = await transforms["semver-parser"].run("2.14.0-beta.3+build.789\nnope", {});
  assert.match(parsed, /Pre-release: beta\.3/);
  assert.match(parsed, /✗ Not a valid version/);
  const calc = await transforms["semver-calculator"].run("1.4.0 1.10.2 2.0.0 1.4.9", { range: "^1.4.0" });
  assert.match(calc, /Matches 3 of 4: 1\.4\.0, 1\.4\.9, 1\.10\.2/);
  assert.match(calc, /minor {6}2\.1\.0/);
});

test("timestamps parse by digit count, and calendar facts follow the time zone", async () => {
  const { parseMoment, zoned, dayOfYear, isoWeek, ymd } = await import("../lib/dev/time.ts");
  assert.equal(parseMoment("1700000000")!.getTime(), 1700000000000);
  assert.equal(parseMoment("1700000000123")!.getTime(), 1700000000123);
  assert.equal(parseMoment("1700000000123456")!.getTime(), 1700000000123, "microseconds; dates keep whole milliseconds");
  assert.equal(parseMoment("2025-03-01T10:00:00Z")!.toISOString(), "2025-03-01T10:00:00.000Z");
  assert.equal(parseMoment("not a date"), null);
  const moment = new Date("2023-11-14T22:13:20Z");
  assert.equal(ymd(zoned(moment, "UTC")), "2023-11-14");
  assert.equal(ymd(zoned(moment, "Asia/Kolkata")), "2023-11-15");
  assert.equal(dayOfYear(zoned(moment, "UTC")), 318);
  assert.equal(dayOfYear(zoned(moment, "Asia/Kolkata")), 319);
  assert.equal(isoWeek({ year: 2021, month: 1, day: 3 }), "2020-W53");
  assert.equal(isoWeek({ year: 2024, month: 12, day: 30 }), "2025-W01");
  assert.equal(isoWeek({ year: 2023, month: 11, day: 15 }), "2023-W46");
});
