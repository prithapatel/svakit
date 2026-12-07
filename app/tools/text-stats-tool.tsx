"use client";

import { useDeferredValue, useMemo, useRef, useState } from "react";
import { FileUp, Wand2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { doubledWords, formatDuration, readingEase, repeatedPhrases, smsSegments, textStats, wordFrequency } from "@/lib/text/stats";
import type { TextStats } from "@/lib/text/stats";
import { button, cx, Field, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { editorClasses } from "./common";
import { useFileIntake } from "./file-intake";
import { WorkspacePanels } from "./workspace-panels";

const sample = `Writing clearly is a skill anyone can learn. Short sentences help readers. Long sentences that wander through several ideas, adding clause after clause without a pause, make readers work harder than they need to, and many of them simply stop reading before the end.

Use plain words. Say "use" instead of "utilize" and "help" instead of "facilitate". Plain words are not a sign of a simple mind; they are a sign of respect for the reader.

Read your draft out loud. If you run out of breath, the the sentence is too long. If you stumble, a word is in the wrong place. Short sentences help readers.`;

const isText = (file: File) => file.type.startsWith("text/") || /\.(txt|md|markdown|csv|html?|rtf|log)$/i.test(file.name);
const one = (value: number, digits = 1) => value.toLocaleString(undefined, { maximumFractionDigits: digits });

type Stat = [label: string, value: string, hint?: string];
function statsFor(slug: string, s: TextStats, wpm: number): Stat[] {
  const all: Record<string, Stat> = {
    words: ["Words", one(s.words)], characters: ["Characters", one(s.characters)], noSpaces: ["Without spaces", one(s.charactersNoSpaces)],
    sentences: ["Sentences", one(s.sentences)], paragraphs: ["Paragraphs", one(s.paragraphs)], lines: ["Lines", one(s.lines)],
    nonEmpty: ["Non-empty lines", one(s.nonEmptyLines)], blank: ["Blank lines", one(s.blankLines)], longestLine: ["Longest line", one(s.longestLine) + " chars"],
    averageLine: ["Average line", one(s.averageLine) + " chars"], reading: ["Reading time", formatDuration(s.readingSeconds), `at ${wpm} words per minute`],
    speaking: ["Speaking time", formatDuration(s.speakingSeconds), "at 150 words per minute"], unique: ["Unique words", one(s.uniqueWords)],
    perSentence: ["Words per sentence", one(s.averageSentenceWords)], wordLength: ["Average word", one(s.averageWordLength) + " letters"],
    perParagraph: ["Words per paragraph", one(s.paragraphs ? s.words / s.paragraphs : 0)], bytes: ["Size (UTF-8)", one(s.bytes) + " bytes"],
  };
  const order: Record<string, string[]> = {
    "word-counter": ["words", "characters", "sentences", "paragraphs", "reading", "speaking"],
    "character-counter": ["characters", "noSpaces", "words", "lines", "bytes", "sentences"],
    "line-counter": ["lines", "nonEmpty", "blank", "longestLine", "averageLine", "words"],
    "paragraph-counter": ["paragraphs", "sentences", "words", "perParagraph", "lines", "characters"],
    "sentence-counter": ["sentences", "perSentence", "words", "paragraphs", "characters", "reading"],
    "reading-time": ["reading", "speaking", "words", "sentences", "paragraphs", "characters"],
    "text-analyzer": ["words", "characters", "noSpaces", "sentences", "paragraphs", "lines", "unique", "perSentence", "wordLength", "reading", "speaking", "bytes"],
    "duplicate-word-finder": ["words", "unique", "sentences", "characters"],
    "repeated-phrase-finder": ["words", "sentences", "unique", "characters"],
  };
  return (order[slug] ?? order["word-counter"]).map((key) => all[key]);
}

const limits: [string, number][] = [["X (Twitter) post", 280], ["Page title (SEO)", 60], ["Meta description", 160], ["Instagram caption", 2200], ["LinkedIn post", 3000]];

function Meter({ label, used, max, detail }: { label: string; used: number; max: number; detail?: string }) {
  const over = used > max;
  return <li className="grid gap-1">
    <div className="flex justify-between gap-2 text-sm"><span className="font-semibold">{label}</span><span className={cx("tabular-nums", over ? "font-semibold text-danger" : "text-muted")}>{over ? `${one(used - max)} over` : `${one(max - used)} left`}{detail && " · " + detail}</span></div>
    <div className="h-2 overflow-clip rounded-full bg-surface-2" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(used, max)}>
      <div className={cx("h-full rounded-full", over ? "bg-danger" : used / max > 0.9 ? "bg-accent" : "bg-brand")} style={{ width: Math.min(100, used / max * 100) + "%" }} />
    </div>
  </li>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="grid gap-3 border-t border-line p-4"><h3 className="text-sm font-bold">{title}</h3>{children}</section>;
}

export function TextStatsTool({ tool }: { tool: Tool }) {
  const slug = tool.slug;
  const [input, setInput] = useState("");
  const [wpm, setWpm] = useState(238);
  const [ignoreCommon, setIgnoreCommon] = useState(true);
  const [phraseLength, setPhraseLength] = useState<[number, number]>([3, 8]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const intake = useFileIntake({ slug, accept: ".txt,.md,.csv,.html,text/*", allows: isText, onFiles: ([file]) => { void file.text().then(setInput); } });
  // Long texts update a moment later instead of slowing down typing.
  const text = useDeferredValue(input);
  const stats = useMemo(() => textStats(text, wpm), [text, wpm]);
  const wantsWords = slug === "text-analyzer" || slug === "word-counter" || slug === "duplicate-word-finder";
  const frequency = useMemo(() => wantsWords ? wordFrequency(text, { ignoreStopWords: ignoreCommon, minLength: 2 }) : [], [text, ignoreCommon, wantsWords]);
  const doubled = useMemo(() => slug === "duplicate-word-finder" || slug === "text-analyzer" ? doubledWords(text) : [], [text, slug]);
  const phrases = useMemo(() => slug === "repeated-phrase-finder" ? repeatedPhrases(text, { minWords: phraseLength[0], maxWords: phraseLength[1], minCount: 2 }) : [], [text, slug, phraseLength]);
  const sms = smsSegments(text);
  const cards = statsFor(slug, stats, wpm);
  const featured = slug === "text-analyzer" ? 0 : 2;

  const removeDoubles = () => {
    let out = input;
    for (const repeat of [...doubledWords(input)].reverse()) {
      const firstEnd = repeat.index + repeat.word.length;
      out = out.slice(0, firstEnd) + out.slice(repeat.end);
    }
    setInput(out);
  };
  const select = (start: number, end: number) => { const area = inputRef.current; if (!area) return; area.focus(); area.setSelectionRange(start, end); };
  const longSentences = slug === "sentence-counter" ? text.length ? (text.match(/[^.!?]+[.!?]*/g) ?? []).filter((sentence) => sentence.trim().split(/\s+/).length > 25).length : 0 : 0;
  const top = frequency.slice(0, slug === "duplicate-word-finder" ? 40 : 12);
  const repeatedWords = top.filter(([, count]) => count > 1);

  return <div {...intake.dropTarget}>
    {intake.input}
    <WorkspacePanels resultLabel={slug === "duplicate-word-finder" || slug === "repeated-phrase-finder" ? "Results" : "Counts"} ready={input.length > 0}>
      <Panel>
        <PanelHeader as="div" title={<label htmlFor={slug + "-input"}>Your text</label>}>
          <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open file</button>
          <button type="button" className={linkButton} onClick={() => { setInput(sample); inputRef.current?.focus(); }}>Sample</button>
          <button type="button" className={linkButton} disabled={!input} onClick={() => { setInput(""); inputRef.current?.focus(); }}>Clear</button>
        </PanelHeader>
        <textarea ref={inputRef} id={slug + "-input"} className={editorClasses({ font: "font-sans text-base" })} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Type or paste your text here, or open a file." />
        <p className={cx(subtle, "border-t border-line px-4 py-2")}>Everything is counted on this device as you type.</p>
      </Panel>
      <Panel>
        <PanelHeader title={slug === "duplicate-word-finder" ? "Repeated words" : slug === "repeated-phrase-finder" ? "Repeated phrases" : "Counts"} />
        <dl aria-live="polite" className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-3">
          {cards.map(([label, value, hint], index) => <div key={label} className="min-w-0 rounded-xl bg-surface-2 p-3.5">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className={cx("font-bold tabular-nums [overflow-wrap:anywhere]", index < featured ? "text-[1.75rem]" : "text-xl")}>{value}</dd>
            {hint && <dd className="text-xs text-muted">{hint}</dd>}
          </div>)}
        </dl>

        {slug === "reading-time" && <Section title="Reading speed">
          <Field label="Words per minute" hint="238 is the average for adults reading non-fiction silently.">
            <select value={wpm} onChange={(event) => setWpm(Number(event.target.value))}>
              <option value={150}>150 — careful or technical reading</option><option value={200}>200 — relaxed</option><option value={238}>238 — average</option><option value={300}>300 — fast</option><option value={400}>400 — skimming</option>
            </select>
          </Field>
          <p className={subtle}>Slides at 130 words per minute would take {formatDuration(stats.words / 130 * 60)} to present.</p>
        </Section>}

        {slug === "character-counter" && <Section title="Limits">
          <ul className="grid gap-3">
            {limits.map(([label, max]) => <Meter key={label} label={label} used={stats.characters} max={max} />)}
            <Meter label="Text message (SMS)" used={sms.units} max={Math.max(1, sms.segments) * sms.perSegment} detail={`${sms.segments} ${sms.segments === 1 ? "message" : "messages"}, ${sms.encoding}`} />
          </ul>
          {sms.encoding === "Unicode" && text && <p className={subtle}>Emoji or special characters switch SMS to Unicode, which fits only 70 characters per message.</p>}
        </Section>}

        {slug === "sentence-counter" && stats.sentences > 0 && <Section title="Longest sentence">
          <p className="text-sm leading-relaxed">{stats.longestSentence}</p>
          <p className={subtle}>{longSentences ? `${longSentences} ${longSentences === 1 ? "sentence has" : "sentences have"} more than 25 words. Consider splitting ${longSentences === 1 ? "it" : "them"}.` : "No sentence is longer than 25 words."}</p>
        </Section>}

        {(slug === "text-analyzer") && <Section title="Readability">
          {stats.fleschEase === null ? <p className={subtle}>Readability scores need at least 30 words of English text.</p> : <dl className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-surface-2 p-3.5"><dt className="text-sm text-muted">Flesch reading ease</dt><dd className="text-xl font-bold tabular-nums">{one(Math.max(0, Math.min(100, stats.fleschEase)), 0)}</dd><dd className="text-xs text-muted">{readingEase(stats.fleschEase)}</dd></div>
            <div className="rounded-xl bg-surface-2 p-3.5"><dt className="text-sm text-muted">Grade level</dt><dd className="text-xl font-bold tabular-nums">{one(Math.max(0, stats.fleschGrade!), 1)}</dd><dd className="text-xs text-muted">U.S. school grade (Flesch–Kincaid)</dd></div>
          </dl>}
          {stats.longestWord && <p className={subtle}>Longest word: <strong className="text-ink">{stats.longestWord}</strong></p>}
        </Section>}

        {(slug === "duplicate-word-finder" || slug === "text-analyzer") && doubled.length > 0 && <Section title={`Doubled words (${doubled.length})`}>
          <ul className="flex flex-wrap gap-2">
            {doubled.map((repeat) => <li key={repeat.index}><button type="button" className={button("secondary")} onClick={() => select(repeat.index, repeat.end)} title="Select in the text">“{text.slice(repeat.index, repeat.end)}”</button></li>)}
          </ul>
          <div><button type="button" className={button("primary")} onClick={removeDoubles}><Wand2 aria-hidden="true" />Remove doubled words</button></div>
        </Section>}

        {wantsWords && <Section title={slug === "duplicate-word-finder" ? "Most repeated words" : "Top words"}>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={ignoreCommon} onChange={(event) => setIgnoreCommon(event.target.checked)} />Ignore common words (the, and, of…)</label>
          {(slug === "duplicate-word-finder" ? repeatedWords : top).length ? <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1 font-semibold">Word</th><th className="py-1 text-right font-semibold">Times</th><th className="py-1 text-right font-semibold">Share</th></tr></thead>
            <tbody>{(slug === "duplicate-word-finder" ? repeatedWords : top).map(([word, count]) => <tr key={word} className="border-t border-line">
              <td className="py-1.5 [overflow-wrap:anywhere]">{word}</td><td className="py-1.5 text-right tabular-nums">{count}</td><td className="py-1.5 text-right text-muted tabular-nums">{one(count / Math.max(1, stats.words) * 100)}%</td>
            </tr>)}</tbody>
          </table> : <p className={subtle}>{text ? "No word appears more than once." : "Words appear here as you type."}</p>}
        </Section>}

        {slug === "repeated-phrase-finder" && <Section title={`Phrases used more than once (${phrases.length})`}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shortest phrase"><select value={phraseLength[0]} onChange={(event) => { const min = Number(event.target.value); setPhraseLength(([, max]) => [min, Math.max(min, max)]); }}>{[2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} words</option>)}</select></Field>
            <Field label="Longest phrase"><select value={phraseLength[1]} onChange={(event) => { const max = Number(event.target.value); setPhraseLength(([min]) => [Math.min(min, max), max]); }}>{[4, 6, 8, 12].map((value) => <option key={value} value={value}>{value} words</option>)}</select></Field>
          </div>
          {phrases.length ? <ol className="grid gap-1.5 text-sm">
            {phrases.slice(0, 60).map((item) => <li key={item.phrase} className="flex items-baseline justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2">
              <span className="[overflow-wrap:anywhere]">“{item.phrase}”</span><span className="shrink-0 font-semibold tabular-nums">{item.count}×</span>
            </li>)}
          </ol> : <p className={subtle}>{text ? "No phrase repeats. Phrases made only of common words are ignored." : "Phrases appear here as you type."}</p>}
        </Section>}
      </Panel>
    </WorkspacePanels>
  </div>;
}
