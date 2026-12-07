"use client";

import { useState } from "react";
import { FileUp } from "lucide-react";
import type { Tool } from "@/lib/tools";
import {
  countFor, formatCaption, formatHashtags, joinLines, keepLineBreaks, limitFor, platforms, restoreBlankLines, socialStats, splitThread,
  type CaptionOptions, type HashtagOptions, type ThreadOptions,
} from "@/lib/social/text";
import { Alert, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { CopyButton, editorClasses } from "./common";
import { useFileIntake } from "./file-intake";

type Slug = Extract<Tool, { kind: "social-text" }>["slug"];
const isText = (file: File) => file.type.startsWith("text/") || /\.(txt|md)$/i.test(file.name);

const samples: Record<Slug, string> = {
  "social-character-counter": "Everything you need, right in your browser. Your files never leave your device ✨ https://example.com/svakit",
  "thread-splitter": "Here's how I process files without uploading them anywhere. Everything happens in the browser: PDFs are read with pdf.js, images are decoded with the canvas API, and heavy work runs in Web Workers so the page stays responsive.\n\nWhy does it matter? Your documents stay private, it works offline once the page has loaded, and there is no queue or file-size limit set by a server. The only limit is your device's memory.\n\nIf you build tools, try it: most file formats can be handled client-side today.",
  "caption-formatter": "Golden hour at the pier 🌅 #sunset\n\n\nShot on my phone, edited in Svakit.   \n\n#photography #sunset #travel",
  "line-break-formatter": "Three things I learned this week:\n\n1. Ship small changes.\n\n2. Write the test first.\n\n3. Rest is part of the work.\n\nWhat would you add?",
  "hashtag-formatter": "summer vibes\ntravel photography\n#Travel\nnew york city, street food",
};

function TextInput({ slug, value, onChange, label }: { slug: Slug; value: string; onChange: (value: string) => void; label: string }) {
  const intake = useFileIntake({ slug, accept: ".txt,.md,text/plain", allows: isText, onFiles: ([file]) => { void file.text().then(onChange); } });
  return <Panel {...intake.dropTarget}>
    {intake.input}
    <PanelHeader as="div" title={<label htmlFor={slug + "-input"}>{label}</label>}>
      <button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Open file</button>
      <button type="button" className={linkButton} onClick={() => onChange(samples[slug])}>Sample</button>
      <button type="button" className={linkButton} disabled={!value} onClick={() => onChange("")}>Clear</button>
    </PanelHeader>
    <textarea id={slug + "-input"} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Type or paste here, or drop a text file" className={editorClasses({ height: "h-[clamp(11rem,30svh,20rem)]", font: "font-sans text-[0.95rem]" })} />
  </Panel>;
}

function Output({ title, text, label, children }: { title: string; text: string; label: string; children?: React.ReactNode }) {
  return <Panel>
    <PanelHeader title={title}><CopyButton text={text || null} label={label} /></PanelHeader>
    <textarea readOnly value={text} aria-label={title} className={editorClasses({ height: "h-[clamp(9rem,26svh,18rem)]", font: "font-sans text-[0.95rem]" })} />
    {children}
  </Panel>;
}

export function SocialTextTool({ tool }: { tool: Tool & { slug: Slug } }) {
  const [text, setText] = useState(samples[tool.slug]);
  switch (tool.slug) {
    case "social-character-counter": return <Counter text={text} setText={setText} />;
    case "thread-splitter": return <Thread text={text} setText={setText} />;
    case "caption-formatter": return <Caption text={text} setText={setText} />;
    case "line-break-formatter": return <LineBreaks text={text} setText={setText} />;
    case "hashtag-formatter": return <Hashtags text={text} setText={setText} />;
  }
}
type Props = { text: string; setText: (value: string) => void };

// ---------------- Character counter ----------------
function Counter({ text, setText }: Props) {
  const stats = socialStats(text);
  const rows = platforms.map((p) => { const count = countFor(text, p.counter), limit = limitFor(p, text); return { p, count, limit, over: count - limit }; });
  const tooLong = rows.filter((r) => r.over > 0);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <TextInput slug="social-character-counter" value={text} onChange={setText} label="Your post" />
      <Panel>
        <dl className="grid grid-cols-3 gap-px bg-line sm:grid-cols-6">
          {[["Characters", stats.graphemes], ["Words", stats.words], ["Lines", stats.lines], ["Hashtags", stats.hashtags.length], ["Mentions", stats.mentions.length], ["Links", stats.links.length]].map(([k, v]) => <div key={k} className="grid gap-0.5 bg-surface p-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-lg font-bold tabular-nums">{v}</dd></div>)}
        </dl>
        {stats.hashtags.length > 30 && <p className="border-t border-line px-4 py-2 text-sm text-danger">Instagram allows at most 30 hashtags; this has {stats.hashtags.length}.</p>}
      </Panel>
    </div>
    <Panel>
      <PanelHeader title="Platform limits"><span className={cx("text-sm font-semibold", tooLong.length ? "text-danger" : "text-success")}>{tooLong.length ? `Too long for ${tooLong.length}` : "Fits everywhere"}</span></PanelHeader>
      <ul className="divide-y divide-line">
        {rows.map(({ p, count, limit, over }) => {
          const share = Math.min(1, count / limit);
          return <li key={p.id} className="grid gap-1.5 px-4 py-2.5">
            <div className="flex items-baseline justify-between gap-3 text-sm"><span className="font-semibold">{p.name}</span>
              <span className={cx("tabular-nums", over > 0 ? "font-bold text-danger" : "text-muted")}>{count.toLocaleString()} / {limit.toLocaleString()}</span></div>
            <div role="meter" aria-label={`${p.name} usage`} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={count} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className={cx("h-full rounded-full", over > 0 ? "bg-danger" : share > 0.9 ? "bg-amber-500" : "bg-brand")} style={{ width: `${share * 100}%` }} />
            </div>
            {(over > 0 || p.note || (p.fold && count > p.fold)) && <p className="text-xs text-muted">
              {over > 0 && <strong className="text-danger">{over.toLocaleString()} over the limit. </strong>}
              {p.fold && count > p.fold ? `Readers see the first ~${p.fold} characters before “more”: “${text.slice(0, p.fold).trim()}…” ` : ""}{p.note}
            </p>}
          </li>;
        })}
      </ul>
    </Panel>
  </div>;
}

// ---------------- Thread splitter ----------------
const threadPlatforms = platforms.filter((p) => ["x", "threads", "bluesky", "mastodon", "linkedin", "sms"].includes(p.id));

function Thread({ text, setText }: Props) {
  const [platform, setPlatform] = useState("x");
  const [numbering, setNumbering] = useState<ThreadOptions["numbering"]>("suffix");
  const [breaks, setBreaks] = useState<ThreadOptions["breaks"]>("auto");
  const p = threadPlatforms.find((x) => x.id === platform)!;
  let posts: string[] = [], error = "";
  try { posts = splitThread(text, { limit: p.counter === "sms" ? 153 : p.limit, counter: p.counter, numbering, breaks }); } catch (cause) { error = cause instanceof Error ? cause.message : "Couldn’t split this text."; }
  const limit = p.counter === "sms" ? 153 : p.limit;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <TextInput slug="thread-splitter" value={text} onChange={setText} label="Long text" />
      <Panel>
        <div className="grid gap-3 p-4">
          <Field label="Platform"><select value={platform} onChange={(event) => setPlatform(event.target.value)}>{threadPlatforms.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.counter === "sms" ? 153 : x.limit})</option>)}</select></Field>
          <Segmented label="Numbering" value={numbering} options={[["suffix", "… 1/5"], ["paren", "… (1/5)"], ["prefix", "1/5 …"], ["none", "None"]]} onChange={setNumbering} />
          <Segmented label="New post at" value={breaks} options={[["auto", "When full"], ["paragraphs", "Each paragraph"], ["markers", "--- lines only"]]} onChange={setBreaks} />
          <p className={subtle}>Breaks fall at paragraph ends, then sentences, then words. Put <code>---</code> on its own line to force a break.{p.counter === "weighted" ? " Counts follow X’s rules: links count as 23 and emoji as 2." : ""}</p>
        </div>
      </Panel>
    </div>
    <Panel className="lg:sticky lg:top-4">
      <PanelHeader title={`Thread · ${posts.length} ${posts.length === 1 ? "post" : "posts"}`}><CopyButton text={posts.length ? posts.join("\n\n") : null} label="Copy all" /></PanelHeader>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      <ol className="grid gap-2 p-3">
        {posts.map((post, i) => { const count = countFor(post, p.counter); return <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl border border-line p-3">
          <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-surface-2 text-xs font-bold">{i + 1}</span>
          <div className="grid min-w-0 gap-2">
            <p className="text-[0.95rem] whitespace-pre-wrap [overflow-wrap:anywhere]">{post}</p>
            <div className="flex items-center justify-between gap-2"><span className={cx("text-xs tabular-nums", count > limit ? "text-danger" : "text-muted")}>{count} / {limit}</span><CopyButton text={post} label="Copy" ariaLabel={`Copy post ${i + 1}`} /></div>
          </div>
        </li>; })}
        {!posts.length && !error && <li className={subtle + " p-2"}>Type or paste text to split it into posts.</li>}
      </ol>
    </Panel>
  </div>;
}

// ---------------- Caption formatter ----------------
function Caption({ text, setText }: Props) {
  const [o, setO] = useState<CaptionOptions>({ blank: "braille", collapse: true, trimLines: true, hashtags: "end", dots: 3 });
  const result = formatCaption(text, o);
  const count = result.caption.length;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <TextInput slug="caption-formatter" value={text} onChange={setText} label="Caption" />
      <Panel>
        <div className="grid gap-3 p-4">
          <Field label="Blank lines"><select value={o.blank} onChange={(event) => setO({ ...o, blank: event.target.value as CaptionOptions["blank"] })}><option value="braille">Keep (invisible character)</option><option value="dot">Keep (a dot)</option><option value="hangul">Keep (Hangul filler, for apps that strip the other)</option><option value="remove">Remove blank lines</option></select></Field>
          <Field label="Hashtags"><select value={o.hashtags} onChange={(event) => setO({ ...o, hashtags: event.target.value as CaptionOptions["hashtags"] })}><option value="end">Move to the end</option><option value="comment">Move to a first comment</option><option value="keep">Leave where they are</option><option value="remove">Remove</option></select></Field>
          {o.hashtags === "end" && <Field label="Space before hashtags"><select value={o.dots} onChange={(event) => setO({ ...o, dots: Number(event.target.value) })}><option value={0}>None</option><option value={1}>1 line</option><option value={3}>3 lines (below the “more” fold)</option><option value={5}>5 lines</option></select></Field>}
          <div className="flex flex-wrap gap-x-4">
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={o.collapse} onChange={(event) => setO({ ...o, collapse: event.target.checked })} />One blank line at most</label>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={o.trimLines} onChange={(event) => setO({ ...o, trimLines: event.target.checked })} />Trim spaces at line ends</label>
          </div>
        </div>
      </Panel>
    </div>
    <div className="grid min-w-0 gap-3">
      <Output title="Formatted caption" text={result.caption} label="Copy caption">
        <p className={cx("border-t border-line px-4 py-2 text-sm [overflow-wrap:anywhere]", count > 2200 ? "text-danger" : "text-muted")}>{count.toLocaleString()} / 2,200 characters (Instagram) · {result.hashtags.length} hashtags{result.hashtags.length > 30 ? " (Instagram allows 30)" : ""}</p>
      </Output>
      {o.hashtags === "comment" && <Output title="First comment" text={result.comment} label="Copy hashtags" />}
      <p className={subtle}>Instagram removes empty lines from captions. An invisible character on each blank line keeps your spacing when you paste.</p>
    </div>
  </div>;
}

// ---------------- Line breaks ----------------
function LineBreaks({ text, setText }: Props) {
  const [mode, setMode] = useState<"keep" | "join" | "restore">("keep");
  const [blank, setBlank] = useState<"braille" | "dot" | "hangul">("braille");
  const [paragraphs, setParagraphs] = useState(true);
  const output = mode === "keep" ? keepLineBreaks(text, { blank, collapse: false, trimLines: true }) : mode === "join" ? joinLines(text, paragraphs) : restoreBlankLines(text);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <TextInput slug="line-break-formatter" value={text} onChange={setText} label="Text" />
      <Panel>
        <div className="grid gap-3 p-4">
          <Segmented label="Do" value={mode} options={[["keep", "Keep blank lines"], ["join", "Join broken lines"], ["restore", "Undo"]]} onChange={setMode} />
          {mode === "keep" && <Field label="Blank line filler" hint="Instagram, LinkedIn, and some apps drop empty lines; a filler character keeps them."><select value={blank} onChange={(event) => setBlank(event.target.value as typeof blank)}><option value="braille">Invisible (braille blank)</option><option value="hangul">Invisible (Hangul filler)</option><option value="dot">A dot</option></select></Field>}
          {mode === "join" && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={paragraphs} onChange={(event) => setParagraphs(event.target.checked)} />Keep paragraphs (blank lines)</label>}
          <p className={subtle}>{mode === "keep" ? "For posts: blank lines survive when you paste." : mode === "join" ? "For text copied from PDFs or emails: lines are joined into flowing paragraphs and words split with a hyphen are rejoined." : "Turns invisible filler lines back into real blank lines, so you can edit a formatted post."}</p>
        </div>
      </Panel>
    </div>
    <Output title="Result" text={output} label="Copy result" />
  </div>;
}

// ---------------- Hashtags ----------------
function Hashtags({ text, setText }: Props) {
  const [o, setO] = useState<HashtagOptions>({ style: "pascal", dedupe: true, separator: "space", max: 30, sort: false });
  const r = formatHashtags(text, o);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
    <div className="grid min-w-0 gap-3">
      <TextInput slug="hashtag-formatter" value={text} onChange={setText} label="Words or phrases" />
      <Panel>
        <div className="grid gap-3 p-4">
          <Field label="Style"><select value={o.style} onChange={(event) => setO({ ...o, style: event.target.value as HashtagOptions["style"] })}><option value="pascal">#CamelCase (easiest to read)</option><option value="lower">#lowercase</option><option value="camel">#camelCase</option><option value="keep">#AsTyped</option></select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Separate with"><select value={o.separator} onChange={(event) => setO({ ...o, separator: event.target.value as HashtagOptions["separator"] })}><option value="space">Spaces</option><option value="line">New lines</option><option value="comma">Commas</option></select></Field>
            <Field label="At most"><select value={o.max} onChange={(event) => setO({ ...o, max: Number(event.target.value) })}><option value={30}>30 (Instagram)</option><option value={5}>5 (Instagram suggests 3–5)</option><option value={3}>3 (LinkedIn, X)</option><option value={0}>No limit</option></select></Field>
          </div>
          <div className="flex flex-wrap gap-x-4">
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={o.dedupe} onChange={(event) => setO({ ...o, dedupe: event.target.checked })} />Remove duplicates</label>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={o.sort} onChange={(event) => setO({ ...o, sort: event.target.checked })} />Sort A–Z</label>
          </div>
          <p className={subtle}>Put each phrase on its own line or separate with commas; “new york city” becomes one tag. CamelCase tags are easier to read with screen readers.</p>
        </div>
      </Panel>
    </div>
    <Output title={`Hashtags · ${r.tags.length}`} text={r.text} label="Copy hashtags">
      {(r.removedDuplicates > 0 || r.skipped.length > 0 || r.over.length > 0) && <p className={cx(subtle, "border-t border-line px-4 py-2")}>
        {r.removedDuplicates > 0 && `${r.removedDuplicates} duplicate${r.removedDuplicates === 1 ? "" : "s"} removed. `}
        {r.skipped.length > 0 && `Skipped ${r.skipped.join(", ")} (a tag needs at least one letter). `}
        {r.over.length > 0 && `Left out over the limit: ${r.over.join(" ")}.`}
      </p>}
    </Output>
  </div>;
}
