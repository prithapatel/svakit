// Text statistics: counts, readability, word frequency, and repeated phrases.
// Words and sentences come from Intl.Segmenter, so CJK and other scripts count properly.

const segmenter = (granularity: "grapheme" | "word" | "sentence") => new Intl.Segmenter(undefined, { granularity });

// Links and email addresses count as one word each; the word segmenter would split them at every dot and slash.
const linkPattern = /\b(?:https?:\/\/|www\.)[^\s<>"]+[^\s<>".,;:!?)\]'’]|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

function wordList(text: string) {
  const out: { word: string; index: number; link?: boolean }[] = [];
  let at = 0;
  const words = (part: string, offset: number) => {
    for (const piece of segmenter("word").segment(part)) if (piece.isWordLike) out.push({ word: piece.segment, index: offset + piece.index });
  };
  for (const match of text.matchAll(linkPattern)) {
    words(text.slice(at, match.index), at);
    out.push({ word: match[0], index: match.index, link: true });
    at = match.index + match[0].length;
  }
  words(text.slice(at), at);
  return out;
}

function sentenceList(text: string) {
  return Array.from(segmenter("sentence").segment(text), (part) => part.segment.trim()).filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
}

/** English syllable estimate; good enough for readability scores. */
export function syllables(word: string) {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  return Math.max(1, (trimmed.match(/[aeiouy]{1,2}/g) ?? []).length);
}

/** GSM-7 basic set and extension table (extension characters count twice). */
const gsm = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const gsmExtended = "^{}\\[~]|€\f";

export function smsSegments(text: string) {
  const chars = Array.from(text);
  const isGsm = chars.every((char) => gsm.includes(char) || gsmExtended.includes(char));
  if (isGsm) {
    const units = chars.reduce((sum, char) => sum + (gsmExtended.includes(char) ? 2 : 1), 0);
    return { encoding: "GSM-7" as const, units, segments: units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153), perSegment: units <= 160 ? 160 : 153 };
  }
  const units = text.length; // UCS-2 code units
  return { encoding: "Unicode" as const, units, segments: units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67), perSegment: units <= 70 ? 70 : 67 };
}

export type TextStats = ReturnType<typeof textStats>;

export function textStats(text: string, wordsPerMinute = 238) {
  const words = wordList(text);
  const sentences = sentenceList(text);
  const lines = text ? text.split(/\r\n|\r|\n/) : [];
  const paragraphs = text.split(/(?:\r?\n|\r)\s*(?:\r?\n|\r)/).filter((block) => block.trim());
  const characters = Array.from(segmenter("grapheme").segment(text)).length;
  const charactersNoSpaces = Array.from(segmenter("grapheme").segment(text.replace(/\s+/g, ""))).length;
  const latinWords = words.filter(({ word }) => /^[a-z'’-]+$/i.test(word));
  const syllableTotal = latinWords.reduce((sum, { word }) => sum + syllables(word), 0);
  const unique = new Set(words.map(({ word }) => word.toLocaleLowerCase()));
  const longest = words.reduce((best, { word }) => Array.from(word).length > Array.from(best).length ? word : best, "");
  const lengths = lines.map((line) => Array.from(line).length);
  // Readability needs enough English text to mean anything.
  const readable = latinWords.length >= 30 && latinWords.length >= words.length * 0.8 && sentences.length > 0;
  const wps = words.length / Math.max(1, sentences.length), spw = syllableTotal / Math.max(1, latinWords.length);
  return {
    characters,
    charactersNoSpaces,
    bytes: new TextEncoder().encode(text).length,
    words: words.length,
    uniqueWords: unique.size,
    sentences: sentences.length,
    paragraphs: paragraphs.length,
    lines: lines.length,
    nonEmptyLines: lines.filter((line) => line.trim()).length,
    blankLines: lines.filter((line) => !line.trim()).length,
    longestLine: lengths.length ? Math.max(...lengths) : 0,
    averageLine: lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0,
    longestWord: longest,
    averageWordLength: words.length ? words.reduce((sum, { word }) => sum + Array.from(word).length, 0) / words.length : 0,
    averageSentenceWords: sentences.length ? words.length / sentences.length : 0,
    longestSentence: sentences.reduce((best, sentence) => wordList(sentence).length > wordList(best).length ? sentence : best, ""),
    readingSeconds: words.length / wordsPerMinute * 60,
    speakingSeconds: words.length / 150 * 60,
    syllables: syllableTotal,
    fleschEase: readable ? 206.835 - 1.015 * wps - 84.6 * spw : null,
    fleschGrade: readable ? 0.39 * wps + 11.8 * spw - 15.59 : null,
  };
}

export function readingEase(score: number) {
  if (score >= 90) return "Very easy (age 11)";
  if (score >= 80) return "Easy";
  if (score >= 70) return "Fairly easy";
  if (score >= 60) return "Plain English (ages 13–15)";
  if (score >= 50) return "Fairly difficult";
  if (score >= 30) return "Difficult (college)";
  return "Very difficult (graduate)";
}

export function formatDuration(seconds: number) {
  if (seconds < 1) return "0 s";
  if (seconds < 60) return Math.round(seconds) + " s";
  const minutes = Math.floor(seconds / 60), rest = Math.round(seconds % 60);
  if (minutes < 60) return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const stopWords = new Set(("a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves " +
  "it's don't i'm you're that's isn't aren't wasn't can't won't").split(" "));

export function wordFrequency(text: string, options: { ignoreStopWords: boolean; minLength?: number }) {
  const counts = new Map<string, number>();
  for (const { word, link } of wordList(text)) {
    if (link) continue;
    const key = word.toLocaleLowerCase().replace(/’/g, "'");
    if (/^\d+$/.test(key) || Array.from(key).length < (options.minLength ?? 1)) continue;
    if (options.ignoreStopWords && stopWords.has(key)) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** The same word written twice in a row ("the the"), with its position in the text. */
export function doubledWords(text: string) {
  const words = wordList(text);
  const out: { word: string; index: number; end: number }[] = [];
  for (let i = 1; i < words.length; i++) {
    const before = words[i - 1], current = words[i];
    const between = text.slice(before.index + before.word.length, current.index);
    if (current.word.toLocaleLowerCase() === before.word.toLocaleLowerCase() && /^[\s]+$/.test(between) && !/^\d+$/.test(current.word))
      out.push({ word: current.word, index: before.index, end: current.index + current.word.length });
  }
  return out;
}

/** Phrases of 2–8 words that occur more than once. Phrases never cross sentence ends. */
export function repeatedPhrases(text: string, options: { minWords: number; maxWords: number; minCount: number; ignoreStopWordOnly?: boolean }) {
  const counts = new Map<string, number>();
  for (const sentence of sentenceList(text)) {
    const words = wordList(sentence).map(({ word }) => word.toLocaleLowerCase().replace(/’/g, "'"));
    for (let size = options.minWords; size <= options.maxWords; size++)
      for (let start = 0; start + size <= words.length; start++) {
        const phrase = words.slice(start, start + size);
        if (options.ignoreStopWordOnly !== false && phrase.every((word) => stopWords.has(word))) continue;
        const key = phrase.join(" ");
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
  }
  const repeated = [...counts].filter(([, count]) => count >= options.minCount);
  // Drop a phrase when a longer phrase containing it repeats just as often: it adds nothing.
  const kept = repeated.filter(([phrase, count]) => !repeated.some(([other, otherCount]) => other !== phrase && otherCount === count && (" " + other + " ").includes(" " + phrase + " ")));
  return kept.map(([phrase, count]) => ({ phrase, count, words: phrase.split(" ").length }))
    .sort((a, b) => b.count * b.words - a.count * a.words || b.count - a.count || a.phrase.localeCompare(b.phrase));
}
