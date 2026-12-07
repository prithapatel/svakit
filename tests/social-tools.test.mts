import assert from "node:assert/strict";
import test from "node:test";
import * as T from "../lib/social/text.ts";
import * as I from "../lib/social/image.ts";

test("X counts characters with twitter-text weights", () => {
  assert.equal(T.weightedLength("Hello world"), 11);
  assert.equal(T.weightedLength("こんにちは"), 10, "CJK counts 2");
  assert.equal(T.weightedLength("👍🏽"), 2, "an emoji with a skin tone is one emoji");
  assert.equal(T.weightedLength("👨‍👩‍👧"), 2, "a family sequence is one emoji");
  assert.equal(T.weightedLength("see https://example.com/a/very/long/path?x=1 ok"), 4 + 23 + 3);
  assert.equal(T.weightedLength("visit example.com."), 6 + 23 + 1, "bare domains are links too");
  assert.equal(T.weightedLength("cafe\u0301"), 4, "combining accents are normalized");
  assert.equal(T.weightedLength("“quotes” — dash…"), 17, "the ellipsis is outside the weight-1 ranges");
});

test("platform limits and stats", () => {
  const sms = T.platforms.find((p) => p.id === "sms")!;
  assert.equal(T.limitFor(sms, "plain text"), 160);
  assert.equal(T.limitFor(sms, "with emoji ✨"), 70);
  assert.equal(T.countFor("ab€", "sms"), 4, "€ takes two GSM units");
  assert.equal(T.countFor("hi 👋", "graphemes"), 4);
  assert.equal(T.countFor("see https://a.example/x", "mastodon"), 4 + 23);
  const s = T.socialStats("Hi @bob_1 check #Rust2024 #2024 and example.com 🎉\nline two");
  assert.deepEqual([s.hashtags, s.mentions, s.links, s.emoji, s.lines], [["#Rust2024"], ["@bob_1"], ["example.com"], 1, 2]);
});

test("thread splitting fits every post and numbers them", () => {
  const text = Array.from({ length: 14 }, (_, i) => `Sentence ${i + 1} explains one more idea in this thread clearly.`).join(" ") + "\n\nA short closing paragraph.";
  for (const numbering of ["suffix", "paren", "prefix", "none"] as const) {
    const posts = T.splitThread(text, { limit: 280, counter: "weighted", numbering, breaks: "auto" });
    assert.ok(posts.length >= 3);
    for (const p of posts) assert.ok(T.weightedLength(p) <= 280, `${numbering}: ${T.weightedLength(p)}`);
    if (numbering === "suffix") assert.match(posts[0], / 1\/\d+$/);
    if (numbering === "paren") assert.match(posts.at(-1)!, /\(\d+\/\d+\)$/);
    if (numbering === "prefix") assert.match(posts[0], /^1\/\d+ /);
  }
  // Sentences aren't cut in the middle when they fit.
  const posts = T.splitThread(text, { limit: 280, counter: "weighted", numbering: "none", breaks: "auto" });
  for (const p of posts) assert.match(p, /[.!?]$/);
  assert.deepEqual(T.splitThread("One.\n---\nTwo.", { limit: 280, counter: "weighted", numbering: "none", breaks: "markers" }), ["One.", "Two."]);
  assert.deepEqual(T.splitThread("A.\n\nB.", { limit: 280, counter: "weighted", numbering: "none", breaks: "paragraphs" }), ["A.", "B."]);
  const longWord = "x".repeat(700);
  assert.ok(T.splitThread(longWord, { limit: 300, counter: "graphemes", numbering: "suffix", breaks: "auto" }).every((p) => T.graphemes(p).length <= 300));
  // Ten or more posts reserve room for two-digit numbering.
  const many = T.splitThread("word ".repeat(1200), { limit: 280, counter: "weighted", numbering: "suffix", breaks: "auto" });
  assert.ok(many.length >= 10 && many.every((p) => T.weightedLength(p) <= 280));
  assert.equal(T.splitThread("   ", { limit: 280, counter: "weighted", numbering: "suffix", breaks: "auto" }).length, 0);
});

test("captions keep blank lines and gather hashtags", () => {
  const r = T.formatCaption("Golden hour 🌅 #sunset\n\n\nShot on my phone.   \n\n#photography #Sunset #travel", { blank: "braille", collapse: true, trimLines: true, hashtags: "end", dots: 3 });
  assert.equal(r.caption, "Golden hour 🌅\n\u2800\nShot on my phone.\n\u2800\n\u2800\n\u2800\n#sunset #photography #travel");
  assert.deepEqual(r.hashtags, ["#sunset", "#photography", "#travel"], "first spelling wins");
  const c = T.formatCaption("Hi #a", { blank: "dot", collapse: true, trimLines: true, hashtags: "comment", dots: 0 });
  assert.deepEqual([c.caption, c.comment], ["Hi", "#a"]);
  assert.equal(T.keepLineBreaks("a\n\nb", { blank: "remove", collapse: false, trimLines: true }), "a\nb");
  assert.equal(T.restoreBlankLines("a\n\u2800\nb"), "a\n\nb");
  assert.equal(T.joinLines("This is a hyphen-\nated line\nthat wraps.\n\nNew para.", true), "This is a hyphenated line that wraps.\n\nNew para.");
  assert.equal(T.joinLines("a\nb\n\nc", false), "a b c");
});

test("hashtags from words and phrases", () => {
  const r = T.formatHashtags("summer vibes\ntravel photography\n#Travel\nnew york city, street food, 2024, #travel", { style: "pascal", dedupe: true, separator: "space", max: 30, sort: false });
  assert.equal(r.text, "#SummerVibes #TravelPhotography #Travel #NewYorkCity #StreetFood");
  assert.deepEqual([r.removedDuplicates, r.skipped], [1, ["2024"]]);
  assert.equal(T.formatHashtags("Café Society", { style: "lower", dedupe: true, separator: "line", max: 0, sort: false }).text, "#cafésociety");
  assert.equal(T.formatHashtags("big data, ai tools", { style: "camel", dedupe: true, separator: "comma", max: 0, sort: true }).text, "#aiTools, #bigData");
  const capped = T.formatHashtags("a1, b1, c1, d1", { style: "keep", dedupe: true, separator: "space", max: 3, sort: false });
  assert.deepEqual([capped.tags.length, capped.over], [3, ["#d1"]]);
});

test("social image layout math", () => {
  assert.deepEqual(I.coverCrop(2000, 1000, 1000, 1000), { x: 500, y: 0, width: 1000, height: 1000 });
  assert.deepEqual(I.coverCrop(2000, 1000, 1000, 1000, 0, 0.5), { x: 0, y: 0, width: 1000, height: 1000 }, "focal point at the left edge");
  assert.deepEqual(I.coverCrop(2000, 1000, 1000, 1000, 1, 0.5), { x: 1000, y: 0, width: 1000, height: 1000 });
  assert.deepEqual(I.coverCrop(1000, 1000, 1000, 1000, 0.5, 0.5, 2), { x: 250, y: 250, width: 500, height: 500 });
  assert.deepEqual(I.containRect(2000, 1000, 1000, 1000), { x: 0, y: 250, width: 1000, height: 500 });
  const story = I.textBox("instagram-story", 1080, 1920, 80);
  assert.ok(story.y >= 250 && story.y + story.height <= 1920 - 340, "story text clears Instagram's UI");
  const banner = I.textBox("youtube-banner", 2560, 1440, 80);
  assert.ok(banner.x >= (2560 - 1546) / 2 && banner.x + banner.width <= (2560 + 1546) / 2 && banner.y >= (1440 - 423) / 2, "banner text stays in the all-devices area");
  const measure = (s: string) => s.length * 10;
  assert.deepEqual(I.wrapText("one two three four", 100, measure), ["one two", "three four"]);
  assert.deepEqual(I.wrapText("abcdefghijkl", 50, measure), ["abcde", "fghij", "kl"]);
  const fit = I.fitText("a fairly long headline that needs a few lines", { width: 400, height: 200 }, 120, 12, 1.1, (px) => (s) => s.length * px * 0.5);
  assert.ok(fit.lines.length * fit.size * 1.1 <= 200 && fit.size < 120);
  for (const s of I.sizes) assert.ok(s.width > 0 && s.height > 0 && I.sizeById(s.id) === s);
});
