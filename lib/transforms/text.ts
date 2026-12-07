import * as cases from "./case.ts";
import * as clean from "../text/clean.ts";
import * as md from "../text/markdown.ts";
import { toPlainText } from "../text/unicode-styles.ts";
import type { Option, OptionValue, TransformSpec } from "./index.ts";

const s = (value: OptionValue) => String(value);
const n = (value: OptionValue) => Number(value);
const b = (value: OptionValue) => value === true || value === "true";
const toggle = (id: string, label: string, value = true): Option => ({ id, label, type: "toggle", default: value });
const select = (id: string, label: string, choices: [string, string][], value = choices[0][0]): Option => ({ id, label, type: "select", choices, default: value });

const listOptions = (sortLabel = "Order"): Option[] => [
  toggle("unique", "Remove duplicates"),
  select("sort", sortLabel, [["found", "As found"], ["az", "A → Z"], ["count", "Most frequent first"]]),
  select("separator", "Put each on", [["newline", "Its own line"], ["comma", "One line, commas"], ["space", "One line, spaces"]]),
  toggle("counts", "Show how many times", false),
];
const list = (items: string[], v: Record<string, OptionValue>, caseInsensitive = true) => clean.listOutput(items, { unique: b(v.unique), sort: s(v.sort) as clean.ListOptions["sort"], separator: s(v.separator) as "newline", counts: b(v.counts), caseInsensitive });

const capitalizeWords = (text: string) => text.toLocaleLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase());
const alternating = (text: string) => { let i = 0; return Array.from(text, (char) => /\p{L}/u.test(char) ? (i++ % 2 ? char.toLocaleUpperCase() : char.toLocaleLowerCase()) : char).join(""); };
const inverse = (text: string) => Array.from(text, (char) => char === char.toLocaleUpperCase() ? char.toLocaleLowerCase() : char.toLocaleUpperCase()).join("");
const caseModes: Record<string, (text: string) => string> = {
  sentence: cases.sentenceCase, lower: (t) => t.toLocaleLowerCase(), upper: (t) => t.toLocaleUpperCase(), title: cases.titleCase,
  capitalized: capitalizeWords, alternating, inverse, camel: cases.camelCase, pascal: cases.pascalCase, snake: cases.snakeCase,
  kebab: cases.kebabCase, constant: cases.constantCase, dot: cases.dotCase,
};

const quoteOptions: Option[] = [toggle("quotes", "Quotes and apostrophes"), toggle("dashes", "Dashes"), toggle("ellipsis", "Ellipsis (…)")];
const htmlSample = `<article>
  <h1>Weekly update</h1>
  <p>We shipped <strong>three</strong> fixes &amp; one <em>new</em> feature. Read the <a href="https://example.com/notes">release notes</a>.</p>
  <ul><li>Faster search</li><li>Dark mode</li></ul>
  <script>console.log("not shown")</script>
</article>`;
const markdownSample = `# Project Atlas

A short guide to **getting started**, with [docs](https://example.com/docs) and an ![logo](https://example.com/logo.png).

## Install

Run \`npm install atlas\`, then read the [FAQ](#faq).

## Usage

### Command line

- Build: \`atlas build\`
- Serve: \`atlas serve\`

### API

| Method | Returns |
| --- | --- |
| \`load()\` | Promise |

## FAQ

> Is it free? Yes. See https://example.com/pricing.
`;
const contactSample = `Hi team — reach Ana at ana.lopez@example.com or +1 (415) 555-0132.
Support: support@help.example.org, phone 020 7946 0958. Order #4521 shipped 2025-03-14.
Docs at https://example.com/guide?ref=mail (see section 2), mirror www.example.net/docs.
Server 192.168.1.20 logged card 4111 1111 1111 1111 for @ana_lopez. Total: 1,249.50 USD, refund -20. #launch #Q3`;

export const textTransforms: Record<string, TransformSpec> = {
  "case-converter": {
    run: (input, v) => caseModes[s(v.mode)](input),
    options: [select("mode", "Convert to", [["sentence", "Sentence case"], ["lower", "lowercase"], ["upper", "UPPERCASE"], ["title", "Title Case"], ["capitalized", "Capitalize Each Word"], ["alternating", "aLtErNaTiNg"], ["inverse", "iNVERSE"], ["camel", "camelCase"], ["pascal", "PascalCase"], ["snake", "snake_case"], ["kebab", "kebab-case"], ["constant", "CONSTANT_CASE"], ["dot", "dot.case"]])],
    sample: "the QUICK brown fox. it jumped over the lazy dog!\nnew line, same story",
  },
  "fancy-to-plain-text": {
    run: (input, v) => toPlainText(input, { upsideDown: b(v.upsideDown) }),
    options: [toggle("upsideDown", "Text is upside down", false)],
    sample: "𝐁𝐨𝐥𝐝 𝘪𝘵𝘢𝘭𝘪𝘤 𝓈𝒸𝓇𝒾𝓅𝓉 ⓑⓤⓑⓑⓛⓔ ꜱᴍᴀʟʟ ᴄᴀᴘꜱ Ｗｉｄｅ 𝔤𝔬𝔱𝔥𝔦𝔠 s\u0336t\u0336r\u0336i\u0336k\u0336e\u0336",
  },
  "extract-emails": { run: (input, v) => list(clean.extractEmails(input).map((email) => b(v.lower) ? email.toLowerCase() : email), v), options: [...listOptions(), toggle("lower", "Lowercase", false)], sample: contactSample, output: "Email addresses" },
  "extract-urls": {
    run: (input, v) => list(clean.extractUrls(input, { www: b(v.www), domainsOnly: b(v.domains) }), v, false),
    options: [...listOptions(), toggle("www", "Include www. links without https://"), toggle("domains", "Domains only", false)], sample: contactSample, output: "URLs",
  },
  "extract-phone-numbers": {
    run: (input, v) => list(clean.extractPhones(input, s(v.format) as "digits"), v),
    options: [...listOptions(), select("format", "Format", [["as-written", "As written"], ["digits", "Digits only"], ["e164", "International (+ and digits)"]])], sample: contactSample, output: "Phone numbers",
  },
  "extract-numbers": {
    run: (input, v) => { const numbers = clean.extractNumbers(input, { decimals: b(v.decimals), negatives: b(v.negatives), separators: b(v.separators) }); return list(numbers, v, false) + (b(v.summary) ? clean.numberSummary(numbers) : ""); },
    options: [toggle("unique", "Remove duplicates", false), select("sort", "Order", [["found", "As found"], ["az", "Smallest first"], ["count", "Most frequent first"]]), select("separator", "Put each on", [["newline", "Its own line"], ["comma", "One line, commas"], ["space", "One line, spaces"]]),
      toggle("decimals", "Keep decimals"), toggle("negatives", "Keep minus signs"), toggle("separators", "Read 1,000 as one number"), toggle("summary", "Add count, sum, average, min, max", false)],
    sample: contactSample, output: "Numbers",
  },
  "extract-hashtags": {
    run: (input, v) => list(clean.extractHashtags(input).map((tag) => b(v.hash) ? tag : tag.slice(1)), v),
    options: [...listOptions(), toggle("hash", "Keep the # sign")], sample: "Loving the new release! #launch #DesignSystems #launch\nBig thanks to the team #teamwork #Q3 — more soon #launch", output: "Hashtags",
  },
  "extract-mentions": {
    run: (input, v) => list(clean.extractMentions(input).map((tag) => b(v.at) ? tag : tag.slice(1)), v),
    options: [...listOptions(), toggle("at", "Keep the @ sign")], sample: "Thanks @ana_lopez and @dev.team for the review! cc @ana_lopez\nEmail me at someone@example.com (not a mention).", output: "Mentions",
  },
  "markdown-link-extractor": {
    run: (input, v) => md.formatLinks(md.markdownLinks(input), { format: s(v.format) as "urls", images: b(v.images), unique: b(v.unique), externalOnly: b(v.external) }),
    options: [select("format", "Output", [["urls", "URLs only"], ["text-url", "Text — URL"], ["markdown", "Markdown list"], ["csv", "CSV"]]), toggle("images", "Include images"), toggle("unique", "Remove duplicates"), toggle("external", "External links only", false)],
    sample: markdownSample, output: "Links",
  },
  "find-replace": {
    run: (input, v) => clean.findReplace(input, { find: s(v.find), replace: s(v.replace), regex: b(v.regex), caseSensitive: b(v.caseSensitive), wholeWord: b(v.wholeWord) }).text,
    options: [{ id: "find", label: "Find", type: "text", default: "colour", placeholder: "Text to find" }, { id: "replace", label: "Replace with", type: "text", default: "color", placeholder: "Leave empty to delete" },
      toggle("caseSensitive", "Match case", false), toggle("wholeWord", "Whole words only", false), toggle("regex", "Regular expression", false)],
    sample: "The colour of the sky changes. Colour theory explains why\nthe colours we see at sunset are warmer.",
  },
  "html-to-markdown": {
    run: (input, v) => md.htmlToMarkdown(input, { headingStyle: s(v.headings) as "atx", bulletListMarker: s(v.bullet) as "-", codeBlockStyle: s(v.code) as "fenced", linkStyle: s(v.links) as "inlined" }),
    options: [select("headings", "Headings", [["atx", "# Hash"], ["setext", "Underlined"]]), select("bullet", "Bullets", [["-", "- Dash"], ["*", "* Asterisk"], ["+", "+ Plus"]]), select("code", "Code blocks", [["fenced", "Fenced ```"], ["indented", "Indented"]]), select("links", "Links", [["inlined", "Inline"], ["referenced", "References at the end"]])],
    sample: htmlSample + `\n<table><tr><th>Plan</th><th>Price</th></tr><tr><td>Free</td><td>$0</td></tr></table>\n<pre><code class="language-js">const x = 1;</code></pre>`, input: "HTML", output: "Markdown", extension: "md",
  },
  "line-numbers": {
    run: (input, v) => clean.lineNumbers(input, { mode: s(v.mode) as "add", start: n(v.start), separator: { dot: ". ", paren: ") ", colon: ": ", tab: "\t", pipe: " | ", space: " " }[s(v.separator)] ?? ". ", pad: b(v.pad), skipBlank: b(v.skipBlank) }),
    options: [select("mode", "Action", [["add", "Add numbers"], ["remove", "Remove numbers"]]), { id: "start", label: "Start at", type: "number", min: 0, max: 1_000_000, default: 1 },
      select("separator", "After the number", [["dot", "1. Dot"], ["paren", "1) Parenthesis"], ["colon", "1: Colon"], ["pipe", "1 | Bar"], ["tab", "Tab"], ["space", "Space"]]), toggle("pad", "Align numbers"), toggle("skipBlank", "Skip blank lines", false)],
    sample: "First line\nSecond line\n\nFourth line after a blank\nFifth\nSixth\nSeventh\nEighth\nNinth\nTenth",
  },
  "markdown-formatter": {
    run: (input, v) => md.formatMarkdown(input, { proseWrap: s(v.wrap) as "preserve", printWidth: n(v.width) }),
    options: [select("wrap", "Line wrapping", [["preserve", "Keep my line breaks"], ["always", "Wrap at the width"], ["never", "One line per paragraph"]]), { id: "width", label: "Width (when wrapping)", type: "number", min: 20, max: 200, default: 80 }],
    sample: "Project   Atlas\n===\n\n*   item one\n*   item two\n    +  nested\n\n|a|b|\n|-|-|\n|long cell|x|\n\nSome *emphasis* and __bold__ text.\n```\ncode\n```\n", extension: "md",
  },
  "markdown-to-html": {
    run: (input, v) => md.markdownToHtml(input, { gfm: true, breaks: b(v.breaks), headingIds: b(v.ids), document: b(v.document) }),
    options: [toggle("ids", "Add heading IDs (for links)"), toggle("breaks", "Line breaks become <br>", false), toggle("document", "Full HTML page with styles", false)],
    sample: markdownSample, input: "Markdown", output: "HTML", extension: "html",
  },
  "markdown-toc": {
    run: (input, v) => md.markdownToc(input, { min: n(v.min), max: n(v.max), ordered: s(v.style) === "ordered", marker: s(v.style) === "ordered" ? "-" : s(v.style), links: b(v.links), skipFirst: b(v.skipFirst) }) || "No headings found in this range.",
    options: [{ id: "min", label: "From level", type: "number", min: 1, max: 6, default: 2 }, { id: "max", label: "To level", type: "number", min: 1, max: 6, default: 3 },
      select("style", "List style", [["-", "- Bullets"], ["*", "* Bullets"], ["ordered", "1. Numbered"]]), toggle("links", "Link to headings"), toggle("skipFirst", "Skip the document title", false)],
    sample: markdownSample, input: "Markdown", output: "Table of contents", extension: "md",
  },
  "remove-duplicate-lines": {
    run: (input, v) => clean.removeDuplicateLines(input, { ignoreCase: b(v.ignoreCase), trim: b(v.trim), keepBlank: b(v.keepBlank), keep: s(v.keep) as "first" }),
    options: [toggle("ignoreCase", "Ignore case", false), toggle("trim", "Ignore spaces at line ends"), toggle("keepBlank", "Keep blank lines", false), select("keep", "Keep", [["first", "First occurrence"], ["last", "Last occurrence"]])],
    sample: "apple\nbanana\nApple\napple\ncherry  \ncherry\nbanana",
  },
  "remove-empty-lines": {
    run: (input, v) => clean.removeEmptyLines(input, { whitespaceIsEmpty: b(v.whitespace), collapse: b(v.collapse) }),
    options: [toggle("whitespace", "Lines with only spaces count as empty"), toggle("collapse", "Keep one blank line between paragraphs", false)],
    sample: "First paragraph line\n\n\nSecond paragraph\n   \nThird\n\n\n\nEnd",
  },
  "remove-extra-spaces": {
    run: (input, v) => clean.removeExtraSpaces(input, { keepIndent: b(v.indent), trimLines: b(v.trim), tabs: b(v.tabs) }),
    options: [toggle("trim", "Trim line ends"), toggle("tabs", "Turn tabs into spaces"), toggle("indent", "Keep indentation", false)],
    sample: "This   text  has    too many     spaces.\n  And\tsome\t\ttabs   too.   ",
  },
  "reverse-lines": {
    run: (input, v) => clean.reverseText(input, s(v.mode) as "lines"),
    options: [select("mode", "Reverse", [["lines", "Line order"], ["words", "Words in each line"], ["characters", "Letters in each line"], ["all", "Whole text, backwards"]])],
    sample: "1. First\n2. Second\n3. Third\n4. Fourth",
  },
  "shuffle-lines": {
    run: (input, v) => clean.shuffleLines(input, { keepHeader: b(v.header) }),
    options: [toggle("header", "Keep the first line in place", false)],
    sample: "Ana\nBen\nChloé\nDiego\nEmma\nFarid\nGrace\nHiro",
  },
  "smart-quotes": {
    run: (input, v) => (s(v.direction) === "straight" ? clean.curlyToStraight : clean.straightToCurly)(input, { quotes: b(v.quotes), dashes: b(v.dashes), ellipsis: b(v.ellipsis) }),
    options: [select("direction", "Convert", [["straight", "Curly → straight (\" ')"], ["curly", "Straight → curly (“ ’)"]]), ...quoteOptions],
    sample: "“It’s ready,” she said — ‘finally’… Use 5′ 11″ for height.",
  },
  "sort-lines": {
    run: (input, v) => clean.sortLines(input, { order: s(v.order) as clean.SortOrder, ignoreCase: b(v.ignoreCase), unique: b(v.unique), dropBlank: b(v.dropBlank) }),
    options: [select("order", "Sort", [["natural", "A → Z (file2 before file10)"], ["az", "A → Z (strict)"], ["za", "Z → A"], ["numeric", "By number"], ["length", "Shortest first"], ["length-desc", "Longest first"]]),
      toggle("ignoreCase", "Ignore case"), toggle("unique", "Remove duplicates", false), toggle("dropBlank", "Remove blank lines")],
    sample: "file10.txt\nbanana\nFile2.txt\napple\nÉclair\nfile1.txt\nCherry",
  },
  "strip-html-tags": {
    run: (input, v) => clean.stripHtml(input, { lineBreaks: b(v.lineBreaks), links: b(v.links) }),
    options: [toggle("lineBreaks", "Keep paragraphs and line breaks"), toggle("links", "Keep link addresses", false)],
    sample: htmlSample, input: "HTML", output: "Plain text",
  },
  "text-cleaner": {
    run: (input, v) => clean.cleanText(input, { lineEndings: true, invisible: b(v.invisible), nbsp: b(v.nbsp), quotes: b(v.quotes), spaces: b(v.spaces), trimLines: b(v.trim), blankLines: b(v.blank), emoji: b(v.emoji), nonAscii: b(v.ascii) }),
    options: [toggle("invisible", "Remove invisible characters"), toggle("nbsp", "Normal spaces only"), toggle("spaces", "Collapse repeated spaces"), toggle("trim", "Trim each line"), toggle("blank", "Collapse blank lines"),
      toggle("quotes", "Straight quotes and dashes", false), toggle("emoji", "Remove emoji", false), toggle("ascii", "Remove accents and non-ASCII", false)],
    sample: "  Copied\u200b from a PDF\u00a0with   odd spacing.  \r\n\r\n\r\n\r\n“Smart quotes” — and emoji 🎉 too.\u00a0\u00a0 ",
  },
  "text-redactor": {
    run: (input, v) => clean.redactText(input, { emails: b(v.emails), phones: b(v.phones), urls: b(v.urls), cards: b(v.cards), ips: b(v.ips), numbers: b(v.numbers), words: s(v.words), style: s(v.style) as "block", ignoreCase: true }).text,
    options: [{ id: "words", label: "Also hide these words or names", type: "text", default: "Ana", placeholder: "Comma-separated" }, select("style", "Replace with", [["block", "████ Blocks"], ["label", "[EMAIL] Labels"], ["stars", "**** Stars"]]),
      toggle("emails", "Emails"), toggle("phones", "Phone numbers"), toggle("cards", "Card and account numbers"), toggle("ips", "IP addresses"), toggle("urls", "Links", false), toggle("numbers", "All numbers", false)],
    sample: contactSample,
  },
  "trim-whitespace": {
    run: (input, v) => clean.trimWhitespace(input, { where: s(v.where) as "both", outer: b(v.outer) }),
    options: [select("where", "Trim", [["both", "Both ends of each line"], ["start", "Start of each line"], ["end", "End of each line"]]), toggle("outer", "Remove blank lines at the start and end")],
    sample: "\n\n   Indented line   \n\tTabbed line\t\n  Trailing spaces    \n\n",
  },
};
