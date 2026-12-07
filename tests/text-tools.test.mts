import assert from "node:assert/strict";
import test from "node:test";
import { applyStyle, fancyStyles, stylePresets, toPlainText } from "../lib/text/unicode-styles.ts";
import { doubledWords, repeatedPhrases, smsSegments, syllables, textStats, wordFrequency } from "../lib/text/stats.ts";
import * as clean from "../lib/text/clean.ts";
import * as md from "../lib/text/markdown.ts";
import { decryptText, encryptText } from "../lib/text/cipher.ts";
import { lorem } from "../lib/text/lorem.ts";
import { TransformError } from "../lib/transforms/index.ts";

test("every fancy style turns back into plain text", () => {
  const text = "Hello World 2025, ok?";
  for (const style of fancyStyles) {
    if (style.id === "mirrored") continue;
    const styled = applyStyle(text, style.id);
    assert.notEqual(styled, text, style.id + " changed nothing");
    const plain = toPlainText(styled, { upsideDown: style.id === "upside-down" });
    // Some styles only have capitals (or only small letters), so compare without case.
    assert.equal(plain.toLowerCase(), text.toLowerCase(), style.id);
  }
  assert.equal(applyStyle("h", "italic"), "ℎ", "italic h lives in Letterlike Symbols");
  assert.equal(applyStyle("BEH", "script"), "ℬℰℋ");
  assert.equal(applyStyle("ab\ncd", "upside-down"), "qɐ\npɔ", "lines keep their order");
  for (const ids of Object.values(stylePresets)) for (const id of ids) assert.ok(fancyStyles.some((style) => style.id === id), id);
  assert.equal(toPlainText("ﬁne ²", { upsideDown: false }), "fine 2", "compatibility forms fold too");
});

test("text statistics", () => {
  const stats = textStats("Hello world. This is a test!\n\nSecond paragraph here.");
  assert.equal(stats.words, 9);
  assert.equal(stats.sentences, 3);
  assert.equal(stats.paragraphs, 2);
  assert.equal(stats.lines, 3);
  assert.equal(stats.blankLines, 1);
  assert.equal(textStats("").lines, 0);
  assert.equal(textStats("👍🏽 ok").characters, 4, "an emoji with a skin tone is one character");
  assert.ok(textStats("我爱北京天安门").words >= 3, "Chinese splits into words without spaces");
  assert.equal(textStats("short text").fleschEase, null, "no readability score for tiny texts");
  assert.equal(syllables("readability"), 5);
  assert.equal(syllables("the"), 1);
});

test("links and email addresses count as one word and stay out of word frequency", () => {
  const text = "Write to jane@example.com or see https://example.com/page?x=1 today.";
  assert.equal(textStats(text).words, 7);
  assert.deepEqual(wordFrequency(text, { ignoreStopWords: false }).map(([word]) => word).sort(), ["or", "see", "to", "today", "write"]);
});

test("SMS segments follow GSM-7 and Unicode limits", () => {
  assert.deepEqual([smsSegments("a".repeat(160)).segments, smsSegments("a".repeat(161)).segments], [1, 2]);
  assert.equal(smsSegments("a".repeat(306)).segments, 2);
  assert.equal(smsSegments("€".repeat(80)).segments, 1, "€ takes two units of 160");
  assert.equal(smsSegments("€".repeat(81)).segments, 2);
  const emoji = smsSegments("Hi 👋");
  assert.equal(emoji.encoding, "Unicode");
  assert.equal(smsSegments("x".repeat(70) + "ł").segments, 2);
});

test("doubled words, frequency, and repeated phrases", () => {
  const text = "I think the the plan works. The plan works because the team agrees. The plan works.";
  assert.deepEqual(doubledWords(text).map((repeat) => text.slice(repeat.index, repeat.end)), ["the the"]);
  assert.deepEqual(doubledWords("Bye bye. Fine.").length, 1, "case doesn't matter");
  assert.equal(doubledWords("that that.\nThat").length, 1);
  assert.equal(wordFrequency(text, { ignoreStopWords: true })[0][0], "plan");
  const phrases = repeatedPhrases(text, { minWords: 2, maxWords: 6, minCount: 2 });
  assert.equal(phrases[0].phrase, "the plan works");
  assert.equal(phrases[0].count, 3);
  assert.ok(!phrases.some((item) => item.phrase === "plan works"), "a shorter phrase that only repeats inside a longer one is dropped");
});

test("line tools", () => {
  assert.equal(clean.removeDuplicateLines("a\nb\nA\na", { ignoreCase: true, trim: true, keepBlank: false, keep: "first" }), "a\nb");
  assert.equal(clean.removeDuplicateLines("a\nb\na", { ignoreCase: false, trim: true, keepBlank: false, keep: "last" }), "b\na");
  assert.equal(clean.removeEmptyLines("a\n\n \nb\n\n\nc", { whitespaceIsEmpty: true, collapse: true }), "a\n\nb\n\nc");
  assert.equal(clean.sortLines("file10\nfile2\nFile1", { order: "natural", ignoreCase: true, unique: false, dropBlank: true }), "File1\nfile2\nfile10");
  assert.equal(clean.sortLines("b\na\nb", { order: "az", ignoreCase: false, unique: true, dropBlank: true }), "a\nb");
  assert.equal(clean.sortLines("x 10\ny 9\nz -1", { order: "numeric", ignoreCase: true, unique: false, dropBlank: true }), "z -1\ny 9\nx 10");
  assert.equal(clean.reverseText("ab 👍🏽\ncd", "characters"), "👍🏽 ba\ndc");
  let calls = 0;
  const shuffled = clean.shuffleLines("h\n1\n2\n3", { keepHeader: true, random: () => (calls++ % 2) * 0.5 });
  assert.equal(shuffled.split("\n")[0], "h");
  assert.deepEqual(shuffled.split("\n").slice(1).sort(), ["1", "2", "3"]);
  const numbered = clean.lineNumbers("a\nb\n\nc", { mode: "add", start: 9, separator: ". ", pad: true, skipBlank: true });
  assert.equal(numbered, " 9. a\n10. b\n\n11. c");
  assert.equal(clean.lineNumbers(numbered, { mode: "remove", start: 1, separator: "", pad: false, skipBlank: false }), "a\nb\n\nc");
  assert.equal(clean.trimWhitespace("\n  a  \n\tb\n", { where: "both", outer: true }), "a\nb");
  assert.equal(clean.removeExtraSpaces("  a   b\t\tc  ", { keepIndent: true, trimLines: true, tabs: true }), "  a b c");
});

test("cleanup, quotes, and HTML stripping", () => {
  assert.equal(clean.cleanText("a\u200b b\u00a0c\r\n\r\n\r\n\r\nd ", { lineEndings: true, invisible: true, nbsp: true, quotes: false, spaces: true, trimLines: true, blankLines: true, emoji: false, nonAscii: false }), "a b c\n\nd");
  assert.equal(clean.cleanText("Party 🎉👍🏽 time", { lineEndings: true, invisible: false, nbsp: false, quotes: false, spaces: true, trimLines: false, blankLines: false, emoji: true, nonAscii: false }), "Party time");
  assert.equal(clean.curlyToStraight("“It’s” — ok…", { quotes: true, dashes: true, ellipsis: true }), "\"It's\" - ok...");
  assert.equal(clean.straightToCurly("\"It's 'fine'\" -- ok...", { quotes: true, dashes: true, ellipsis: true }), "“It’s ‘fine’” — ok…");
  assert.equal(clean.stripHtml("<p>A &amp; B</p><ul><li>one</li><li>two</li></ul><script>x()</script>", { lineBreaks: true, links: false }), "A & B\n\n• one\n• two");
  assert.equal(clean.stripHtml("<a href=\"https://x.org\">site</a> and <b>bold</b>", { lineBreaks: false, links: true }), "site (https://x.org) and bold");
});

test("extraction", () => {
  const text = "Mail ana@example.com, Ana@Example.com; see https://en.wikipedia.org/wiki/Bracket_(disambiguation). Or (https://x.org/a).";
  assert.deepEqual(clean.extractEmails(text), ["ana@example.com", "Ana@Example.com"]);
  assert.equal(clean.listOutput(clean.extractEmails(text), { unique: true, sort: "found", caseInsensitive: true }), "ana@example.com");
  assert.deepEqual(clean.extractUrls(text, { www: true, domainsOnly: false }), ["https://en.wikipedia.org/wiki/Bracket_(disambiguation)", "https://x.org/a"]);
  assert.deepEqual(clean.extractUrls("www.example.com/x and https://a.b.example.org", { www: true, domainsOnly: true }), ["example.com", "a.b.example.org"]);
  assert.deepEqual(clean.extractPhones("Call +44 20 7946 0958 or (415) 555-0132. Date 2024-01-31, IP 10.0.0.1, price 1234.56", "as-written"), ["+44 20 7946 0958", "(415) 555-0132"]);
  assert.deepEqual(clean.extractPhones("+44 20 7946 0958 and 0044 20 7946 0958", "e164"), ["+442079460958", "+442079460958"]);
  assert.deepEqual(clean.extractNumbers("Paid 1,250.50 then -20 on 10.0.0.1 v2", { decimals: true, negatives: true, separators: true }), ["1250.50", "-20"]);
  assert.equal(clean.numberSummary(["1", "2", "3.5"]).includes("Sum: 6.5"), true);
  assert.deepEqual(clean.extractHashtags("#one #Two_2 #1 a#b https://x.org/#frag #café"), ["#one", "#Two_2", "#café"]);
  assert.deepEqual(clean.extractMentions("@ana, mail ana@x.com and @dev.team."), ["@ana", "@dev.team"]);
  assert.equal(clean.listOutput(["#a", "#b", "#a"], { unique: true, sort: "count", counts: true }), "#a (2)\n#b (1)");
});

test("redaction keeps layout and skips dates", () => {
  const { text, count } = clean.redactText("Email ana@x.com, call +1 415 555 0132 on 2025-03-14. Card 4111 1111 1111 1111. Ana says hi.",
    { emails: true, phones: true, urls: false, cards: true, ips: true, numbers: false, words: "ana", style: "block", ignoreCase: true });
  assert.equal(text, "Email █████████, call ██ ███ ███ ████ on 2025-03-14. Card ████ ████ ████ ████. ███ says hi.");
  assert.equal(count, 4);
  assert.equal(clean.redactText("ip 192.168.0.1", { emails: false, phones: true, urls: false, cards: false, ips: true, numbers: false, words: "", style: "label", ignoreCase: true }).text, "ip [IP]");
});

test("find and replace", () => {
  const plain = { regex: false, caseSensitive: false, wholeWord: false };
  assert.deepEqual(clean.findReplace("Colour colour COLOUR", { ...plain, find: "colour", replace: "color" }), { text: "Color color COLOR", count: 3 });
  assert.equal(clean.findReplace("cost $5", { ...plain, find: "$5", replace: "$1 and $&" }).text, "cost $1 and $&", "plain mode inserts $ literally");
  assert.equal(clean.findReplace("cat category", { ...plain, wholeWord: true, find: "cat", replace: "dog" }).text, "dog category");
  assert.equal(clean.findReplace("2025-03-14", { regex: true, caseSensitive: true, wholeWord: false, find: "(\\d+)-(\\d+)-(?<d>\\d+)", replace: "$<d>/$2/$1" }).text, "14/03/2025");
  assert.equal(clean.findReplace("a,b", { regex: true, caseSensitive: true, wholeWord: false, find: ",", replace: "\\n" }).text, "a\nb");
  assert.throws(() => clean.findReplace("x", { regex: true, caseSensitive: true, wholeWord: false, find: "(", replace: "" }), TransformError);
});

test("Markdown table of contents, links, and HTML", async () => {
  const doc = "# Title\n\n## Intro\n\n```\n## not a heading\n```\n\n## Intro\n\nSetext\n---\n\n### Use `code` & [links](x)\n\n[ref]: https://ref.example\n\nSee [ref] and ![img](i.png) and <a href=\"https://raw.example\">raw</a>.";
  assert.deepEqual(md.headings(doc).map((h) => h.slug), ["title", "intro", "intro-1", "setext", "use-code--links"]);
  assert.equal(md.markdownToc(doc, { min: 2, max: 3, ordered: false, links: true, skipFirst: false, marker: "-" }), "- [Intro](#intro)\n- [Intro](#intro-1)\n- [Setext](#setext)\n  - [Use code & links](#use-code--links)");
  assert.equal(md.markdownToc(doc, { min: 1, max: 2, ordered: true, links: false, skipFirst: true, marker: "-" }), "1. Intro\n2. Intro\n3. Setext");
  const links = md.markdownLinks(doc);
  assert.deepEqual(links.map((link) => link.url), ["x", "https://ref.example", "i.png", "https://raw.example"]);
  assert.equal(md.formatLinks(links, { format: "urls", images: false, unique: true, externalOnly: true }), "https://ref.example\nhttps://raw.example");
  assert.match(md.markdownToHtml("## Hi there\n## Hi there", { gfm: true, breaks: false, headingIds: true, document: false }), /id="hi-there".*\n.*id="hi-there-1"/);
  assert.match(md.markdownToHtml("# T", { gfm: true, breaks: false, headingIds: false, document: true }), /<title>T<\/title>/);
  assert.equal(md.markdownToPlain("**Bold** and [link](x)"), "Bold and link");
});

test("HTML to Markdown and formatting", async () => {
  const markdown = await md.htmlToMarkdown("<h2>Hi</h2><p>A <del>b</del> <a href=\"/x\">c</a></p><ol start=\"3\"><li>three</li><li>four</li></ol><table><tr><th>A</th></tr><tr><td>1</td></tr></table>",
    { headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced", linkStyle: "inlined" });
  assert.equal(markdown, "## Hi\n\nA ~~b~~ [c](/x)\n\n3. three\n4. four\n\n| A |\n| --- |\n| 1 |\n");
  const formatted = await md.formatMarkdown("*  a\n*  b\n\n|x|y|\n|-|-|\n|1|22|", { proseWrap: "preserve", printWidth: 80 });
  assert.equal(formatted, "- a\n- b\n\n| x   | y   |\n| --- | --- |\n| 1   | 22  |\n");
  assert.equal(await md.formatMarkdown(formatted, { proseWrap: "preserve", printWidth: 80 }), formatted, "formatting is stable");
});

test("text encryption round-trips and rejects wrong passwords", async () => {
  const sealed = await encryptText("Meet at 6 ✓", "correct horse");
  assert.notEqual(sealed, await encryptText("Meet at 6 ✓", "correct horse"), "each encryption uses a new salt and IV");
  assert.equal(await decryptText(sealed, "correct horse"), "Meet at 6 ✓");
  assert.equal(await decryptText(await encryptText("wrapped", "pw", 20), "pw"), "wrapped", "line breaks in the Base64 are ignored");
  await assert.rejects(decryptText(sealed, "wrong"), /Wrong password/);
  const bytes = Buffer.from(sealed, "base64"); bytes[bytes.length - 1] ^= 1;
  await assert.rejects(decryptText(bytes.toString("base64"), "correct horse"), /changed/);
  await assert.rejects(decryptText("hello", "pw"), TransformError);
  await assert.rejects(encryptText("x", ""), /password/);
});

test("lorem ipsum is reproducible and exact", () => {
  const options = { unit: "words" as const, count: 25, startWithLorem: true, format: "plain" as const, seed: 3 };
  assert.equal(lorem(options), lorem(options));
  assert.equal(lorem(options).split(" ").length, 25);
  assert.match(lorem(options), /^Lorem ipsum dolor sit amet consectetur/);
  assert.equal(lorem({ ...options, unit: "paragraphs", count: 4, format: "html" }).match(/<p>/g)!.length, 4);
  assert.equal(lorem({ ...options, unit: "list", count: 5, format: "markdown" }).split("\n").length, 5);
  assert.notEqual(lorem(options), lorem({ ...options, seed: 4 }));
});
