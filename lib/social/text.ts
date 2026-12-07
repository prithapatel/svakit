import { smsSegments } from "../text/stats.ts";

// Text tools for social posts: platform character counting (X's weighted rules), thread splitting,
// caption line breaks, and hashtag formatting.

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (text: string) => [...segmenter.segment(text)].map((s) => s.segment);

const urlPattern = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'”’]|\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|co|dev|app|ai|me|ly|gg|tv|xyz|uk|de|in|fr|ca|au|edu|gov)(?:\/[^\s<>"]*[^\s<>".,;:!?)\]'”’])?/gi;
const pictographic = /\p{Extended_Pictographic}/u;

/**
 * X (Twitter) counting, per twitter-text v3: characters in a few Latin and punctuation ranges count 1,
 * everything else (CJK, most other scripts) counts 2, an emoji sequence counts 2, and every URL counts 23.
 */
export function weightedLength(text: string, urlWeight = 23) {
  let total = 0, last = 0;
  const normalized = text.normalize("NFC");
  for (const m of normalized.matchAll(urlPattern)) {
    total += weighChars(normalized.slice(last, m.index)) + urlWeight;
    last = m.index! + m[0].length;
  }
  return total + weighChars(normalized.slice(last));
}
function weighChars(text: string) {
  let total = 0;
  for (const g of graphemes(text)) {
    if (pictographic.test(g)) { total += 2; continue; }
    for (const ch of g) {
      const c = ch.codePointAt(0)!;
      total += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2;
    }
  }
  return total;
}
/** Mastodon counts every URL as 23 and everything else as graphemes. */
function mastodonLength(text: string) {
  let total = 0, last = 0;
  for (const m of text.matchAll(urlPattern)) { total += graphemes(text.slice(last, m.index)).length + 23; last = m.index! + m[0].length; }
  return total + graphemes(text.slice(last)).length;
}

export type Counter = "weighted" | "graphemes" | "utf16" | "mastodon" | "sms";
export type Platform = { id: string; name: string; limit: number; counter: Counter; fold?: number; note?: string };
export const platforms: Platform[] = [
  { id: "x", name: "X (Twitter) post", limit: 280, counter: "weighted", note: "Links count as 23; emoji and CJK characters count as 2. Premium accounts can post up to 25,000." },
  { id: "threads", name: "Threads", limit: 500, counter: "graphemes" },
  { id: "bluesky", name: "Bluesky", limit: 300, counter: "graphemes" },
  { id: "mastodon", name: "Mastodon", limit: 500, counter: "mastodon", note: "Links count as 23. Some servers allow more." },
  { id: "instagram", name: "Instagram caption", limit: 2200, counter: "utf16", fold: 125, note: "About 125 characters show before “more”. Up to 30 hashtags." },
  { id: "instagram-bio", name: "Instagram bio", limit: 150, counter: "utf16" },
  { id: "linkedin", name: "LinkedIn post", limit: 3000, counter: "utf16", fold: 210, note: "About 210 characters show before “see more”." },
  { id: "linkedin-headline", name: "LinkedIn headline", limit: 220, counter: "utf16" },
  { id: "facebook", name: "Facebook post", limit: 63206, counter: "utf16", fold: 480 },
  { id: "tiktok", name: "TikTok caption", limit: 4000, counter: "utf16" },
  { id: "youtube-title", name: "YouTube title", limit: 100, counter: "utf16", fold: 70, note: "Titles over about 70 characters get cut off in search." },
  { id: "youtube-desc", name: "YouTube description", limit: 5000, counter: "utf16", fold: 157 },
  { id: "pinterest", name: "Pinterest description", limit: 500, counter: "utf16" },
  { id: "reddit", name: "Reddit title", limit: 300, counter: "utf16" },
  { id: "seo-title", name: "SEO title tag", limit: 60, counter: "utf16", note: "Search results show about 50–60 characters." },
  { id: "meta", name: "SEO meta description", limit: 160, counter: "utf16", note: "Search engines show roughly 150–160 characters." },
  { id: "sms", name: "SMS (one message)", limit: 160, counter: "sms", note: "160 characters in plain GSM text; any emoji or other character switches the whole message to 70." },
];

/** The limit for this text: SMS drops from 160 to 70 when the text needs Unicode. */
export const limitFor = (p: Platform, text: string) => p.counter === "sms" && smsSegments(text).encoding === "Unicode" ? 70 : p.limit;

export function countFor(text: string, counter: Counter) {
  if (counter === "sms") return smsSegments(text).units;
  if (counter === "weighted") return weightedLength(text);
  if (counter === "mastodon") return mastodonLength(text);
  if (counter === "graphemes") return graphemes(text).length;
  return text.length;
}

export type TextStats = { characters: number; graphemes: number; words: number; lines: number; hashtags: string[]; mentions: string[]; links: string[]; emoji: number };
export function socialStats(text: string): TextStats {
  const g = graphemes(text);
  return {
    characters: text.length, graphemes: g.length,
    words: [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)].filter((s) => s.isWordLike).length,
    lines: text ? text.split(/\r\n?|\n/).length : 0,
    hashtags: [...text.matchAll(/(?:^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)].map((m) => "#" + m[1]),
    mentions: [...text.matchAll(/(?:^|[^\p{L}\p{N}_])@([A-Za-z0-9_.]{1,30})/gu)].map((m) => "@" + m[1]),
    links: [...text.matchAll(urlPattern)].map((m) => m[0]),
    emoji: g.filter((x) => pictographic.test(x)).length,
  };
}

/** Removes case-insensitive duplicates, keeping the first spelling. */
const firstOfEach = (tags: string[]) => { const seen = new Set<string>(); return tags.filter((t) => { const k = t.toLocaleLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };

// ---- Thread splitting ----
export type ThreadOptions = { limit: number; counter: Counter; numbering: "suffix" | "paren" | "prefix" | "none"; breaks: "auto" | "paragraphs" | "markers" };

const numberText = (style: ThreadOptions["numbering"], i: number, n: number) => style === "suffix" ? ` ${i}/${n}` : style === "paren" ? ` (${i}/${n})` : style === "prefix" ? `${i}/${n} ` : "";

/**
 * Splits text into posts that fit the limit, breaking at paragraphs, then sentences, then words, and
 * reserving room for the "1/5" numbering. A line containing only "---" forces a break.
 */
export function splitThread(text: string, o: ThreadOptions): string[] {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  if (!clean) return [];
  const blocks = o.breaks === "markers" ? clean.split(/\n\s*-{3,}\s*\n/) : clean.split(/\n\s*-{3,}\s*\n|\n{2,}/);
  const forced = o.breaks !== "auto"; // each block starts a new post
  // Try with numbering sized for a guess, and grow the reserve if the count gets longer.
  let estimate = 9;
  for (let attempt = 0; attempt < 4; attempt++) {
    const reserve = o.numbering === "none" ? 0 : countFor(numberText(o.numbering, estimate, estimate), o.counter);
    const room = o.limit - reserve;
    if (room < 20) throw new Error("The limit is too small to split into readable posts.");
    const posts = pack(blocks, room, o.counter, forced);
    if (o.numbering === "none" || String(posts.length).length <= String(estimate).length) {
      return posts.map((p, i) => o.numbering === "prefix" ? numberText("prefix", i + 1, posts.length) + p : p + numberText(o.numbering, i + 1, posts.length));
    }
    estimate = 10 ** String(posts.length).length - 1;
  }
  throw new Error("Couldn’t split this text.");
}

function pack(blocks: string[], room: number, counter: Counter, forced: boolean) {
  const fits = (s: string) => countFor(s, counter) <= room;
  const posts: string[] = [];
  let current = "";
  const push = () => { if (current.trim()) posts.push(current.trim()); current = ""; };
  for (const block of blocks.map((b) => b.trim()).filter(Boolean)) {
    if (forced) push();
    const joiner = current ? "\n\n" : "";
    if (fits(current + joiner + block)) { current += joiner + block; continue; }
    push();
    if (fits(block)) { current = block; continue; }
    // Too long for one post: sentences, then words, then hard breaks for very long words or links.
    const sentences = block.match(/[^.!?…。！？]+(?:[.!?…。！？]+["'”’)\]]*|$)\s*/gu) ?? [block];
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      const sep = current ? " " : "";
      if (fits(current + sep + s)) { current += sep + s; continue; }
      push();
      if (fits(s)) { current = s; continue; }
      for (const word of s.split(/\s+/)) {
        const sp = current ? " " : "";
        if (fits(current + sp + word)) { current += sp + word; continue; }
        push();
        if (fits(word)) { current = word; continue; }
        let piece = "";
        for (const g of graphemes(word)) { if (!fits(piece + g)) { posts.push(piece); piece = ""; } piece += g; }
        current = piece;
      }
    }
  }
  push();
  return posts;
}

// ---- Line breaks and captions ----
/** U+2800 BRAILLE PATTERN BLANK looks empty but isn't whitespace, so Instagram keeps the line. */
const invisible = { braille: "⠀", dot: ".", hangul: "ㅤ" } as const;
export type BreakOptions = { blank: keyof typeof invisible | "remove"; collapse: boolean; trimLines: boolean };

export function keepLineBreaks(text: string, o: BreakOptions) {
  let lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (o.trimLines) lines = lines.map((l) => l.replace(/[ \t ]+$/g, "").replace(/^[ \t ]+/g, ""));
  if (o.collapse) lines = lines.filter((l, i) => l.trim() || (i > 0 && lines[i - 1].trim()));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (o.blank === "remove") return lines.filter((l) => l.trim()).join("\n");
  const mark = invisible[o.blank];
  return lines.map((l) => l.trim() ? l : mark).join("\n");
}
/** Joins lines into flowing paragraphs (for pasting PDF or email text), keeping blank-line paragraph breaks. */
export function joinLines(text: string, keepParagraphs: boolean) {
  const paragraphs = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  const joined = paragraphs.map((p) => p.replace(/-\n(?=\p{Ll})/gu, "").replace(/\s*\n\s*/g, " ").replace(/[ \t]{2,}/g, " ").trim()).filter(Boolean);
  return joined.join(keepParagraphs ? "\n\n" : " ");
}
/** Makes invisible blank-line placeholders visible again, so a formatted caption can be edited. */
export const restoreBlankLines = (text: string) => text.split("\n").map((l) => /^[⠀ㅤ.]$/.test(l.trim()) ? "" : l).join("\n");

export type CaptionOptions = BreakOptions & { hashtags: "keep" | "end" | "comment" | "remove"; dots: number };
/** Formats an Instagram-style caption: blank lines that survive, and hashtags gathered at the end or for the first comment. */
export function formatCaption(text: string, o: CaptionOptions): { caption: string; comment: string; hashtags: string[] } {
  const tags = socialStats(text).hashtags;
  const unique = firstOfEach(tags);
  let body = text;
  if (o.hashtags !== "keep") body = body.replace(/(^|[^\p{L}\p{N}_&/])#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*/gu, "$1").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/gm, "");
  let caption = keepLineBreaks(body, o);
  // A few spacer lines push the hashtags below the "more" fold.
  const spacer = o.blank === "remove" ? "." : invisible[o.blank];
  if (o.hashtags === "end" && unique.length) caption += "\n" + Array.from({ length: o.dots }, () => spacer + "\n").join("") + unique.join(" ");
  return { caption, comment: o.hashtags === "comment" ? unique.join(" ") : "", hashtags: unique };
}

// ---- Hashtags ----
export type HashtagOptions = { style: "keep" | "lower" | "camel" | "pascal"; dedupe: boolean; separator: "space" | "line" | "comma"; max: number; sort: boolean };
/** Turns words, phrases, or existing hashtags into clean hashtags. Phrases become one tag ("New York" → #NewYork). */
export function formatHashtags(text: string, o: HashtagOptions) {
  const raw = text.split(/[\n,;]+|(?=#)/).map((p) => p.trim()).filter(Boolean);
  const phrases = raw.flatMap((p) => p.startsWith("#") ? p.split(/\s+/).filter(Boolean) : [p]);
  const tags: string[] = [];
  const skipped: string[] = [];
  for (const phrase of phrases) {
    const words = phrase.replace(/^#+/, "").split(/[\s_-]+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
    if (!words.length) { skipped.push(phrase); continue; }
    const cap = (w: string) => w[0].toLocaleUpperCase() + w.slice(1);
    const body = o.style === "lower" ? words.join("").toLocaleLowerCase()
      : o.style === "camel" ? words.map((w, i) => i ? cap(w.toLocaleLowerCase()) : w.toLocaleLowerCase()).join("")
      : o.style === "pascal" ? words.map((w) => cap(w.toLocaleLowerCase())).join("")
      : words.length > 1 ? words.map(cap).join("") : words[0];
    if (/^\p{N}+$/u.test(body)) { skipped.push(phrase); continue; } // tags made only of digits don't link
    tags.push("#" + body);
  }
  let result = o.dedupe ? firstOfEach(tags) : tags;
  if (o.sort) result = [...result].sort((a, b) => a.localeCompare(b));
  const over = o.max > 0 ? result.slice(o.max) : [];
  if (o.max > 0) result = result.slice(0, o.max);
  const sep = o.separator === "line" ? "\n" : o.separator === "comma" ? ", " : " ";
  return { text: result.join(sep), tags: result, removedDuplicates: tags.length - (o.dedupe ? new Set(tags.map((t) => t.toLocaleLowerCase())).size : tags.length), skipped, over };
}
