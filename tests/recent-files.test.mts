import assert from "node:assert/strict";
import test from "node:test";
import { addRecentFile, copiesOverLimit, parseRecentFiles, recentFileLimit, thumbSize, type RecentFile } from "../lib/recent-files.ts";

const entry = (id: string, extra: Partial<RecentFile> = {}): RecentFile =>
  ({ id, slug: "image-compress", name: id + ".png", size: 100, type: "image/png", count: 1, totalSize: 100, time: 1, ...extra });

test("recent files: newest first, the same files in the same tool move up, and the list is capped", () => {
  let list: RecentFile[] = [];
  list = addRecentFile(list, entry("a"));
  list = addRecentFile(list, entry("b"));
  assert.deepEqual(list.map((item) => item.id), ["b", "a"]);
  // Opening a.png again in the same tool replaces the old entry; in another tool it's a separate entry.
  list = addRecentFile(list, { ...entry("a2"), name: "a.png" });
  assert.deepEqual(list.map((item) => item.id), ["a2", "b"]);
  list = addRecentFile(list, { ...entry("a3"), name: "a.png", slug: "image-resize" });
  assert.equal(list.length, 3);
  for (let i = 0; i < 20; i++) list = addRecentFile(list, entry("n" + i));
  assert.equal(list.length, recentFileLimit);
  assert.equal(list[0].id, "n19");
});

test("recent files: older copies are dropped once the total passes the limit", () => {
  const list = [entry("new", { saved: true, totalSize: 60 }), entry("none", { totalSize: 500 }), entry("mid", { saved: true, totalSize: 30 }), entry("old", { saved: true, totalSize: 20 })];
  assert.deepEqual(copiesOverLimit(list, 100), ["old"]);
  assert.deepEqual(copiesOverLimit(list, 1000), []);
});

test("recent files: stored data is checked before use", () => {
  const isTool = (slug: string) => slug === "image-compress";
  assert.deepEqual(parseRecentFiles(null, isTool), []);
  assert.deepEqual(parseRecentFiles("not json", isTool), []);
  assert.deepEqual(parseRecentFiles("{}", isTool), []);
  const good = entry("ok", { thumb: "data:image/webp;base64,AAAA" });
  const stored = JSON.stringify([good, entry("gone", { slug: "removed-tool" }), { ...entry("bad"), size: "big" }, entry("js", { thumb: "javascript:alert(1)" })]);
  assert.deepEqual(parseRecentFiles(stored, isTool), [good]);
});

test("recent files: previews fit a 96 px box and keep their shape", () => {
  assert.deepEqual(thumbSize(4000, 3000), { width: 96, height: 72 });
  assert.deepEqual(thumbSize(300, 1200), { width: 24, height: 96 });
  assert.deepEqual(thumbSize(40, 20), { width: 40, height: 20 }, "small images aren't enlarged");
  assert.deepEqual(thumbSize(0, 10), { width: 0, height: 0 });
});
