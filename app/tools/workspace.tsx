"use client";

import Image from "next/image";
import Link from "@/app/locale-link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileUp, LoaderCircle, Star, Undo2, Wand2 } from "lucide-react";
import { categoryPath, isImageFile, transformText } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { describeJsonIssue } from "@/lib/json-issue";
import type { JsonIssue } from "@/lib/json-issue";
import { encodeImage, imageTypes, openBitmap } from "@/lib/image-edits";
import type { ImageType } from "@/lib/image-edits";
import { useI18n } from "../i18n";
import { useWorkspace } from "../shell";
import { useStorageReady } from "../local-store";
import { Alert, button, cx, Field, ImageFormatOptions, linkButton, Panel, PanelHeader, RangeField, Stage, subtle, ToolIcon } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { CopyButton, editorClass } from "./common";
import { ImageEditor } from "./image-editor";
import { DataTool } from "./data-tool";
import { PdfTool } from "./pdf-tool";
import { PdfPageTool } from "./pdf-page-tool";
import { ImagesToPdf } from "./images-to-pdf";
import { PdfCompressTool } from "./pdf-compress-tool";
import { PdfStampTool } from "./pdf-stamp-tool";
import { PdfOrganizeTool } from "./pdf-organize-tool";
import { PdfInfoTool } from "./pdf-info-tool";
import { PdfLayoutTool } from "./pdf-layout-tool";
import { PdfTextTool } from "./pdf-text-tool";
import { PdfInspectTool } from "./pdf-inspect-tool";
import { PdfViewTool } from "./pdf-view-tool";
import { PrintTool } from "./print-tool";
import { PdfSecurityTool } from "./pdf-security-tool";
import { PdfImagesTool } from "./pdf-images-tool";
import { PdfFlattenTool } from "./pdf-flatten-tool";
import { PdfRedactTool } from "./pdf-redact-tool";
import { PdfCompareTool } from "./pdf-compare-tool";
import { OfficeTool } from "./office-tool";
import { PdfHtmlTool } from "./pdf-html-tool";
import { ImageBatchTool } from "./image-batch-tool";
import { ImageEffectTool } from "./image-effect-tool";
import { ImageStudioTool } from "./image-studio-tool";
import { ImageTextTool } from "./image-text-tool";
import { ImageLayoutTool } from "./image-layout-tool";
import { ImageSplitTool } from "./image-split-tool";
import { GifMakerTool } from "./gif-maker-tool";
import { GifFramesTool } from "./gif-frames-tool";
import { ImageCompareTool } from "./image-compare-tool";
import { ImageMetaTool } from "./image-meta-tool";
import { ImageInfoTool } from "./image-info-tool";
import { ImageViewerTool } from "./image-viewer-tool";
import { IconTool } from "./icon-tool";
import { ImageColorTool } from "./image-color-tool";
import { ImageAsciiTool } from "./image-ascii-tool";
import { ImageCutoutTool } from "./image-cutout-tool";
import { ImageRedactTool } from "./image-redact-tool";
import { WebcamTool } from "./webcam-tool";
import { ImageGeneratorTool } from "./image-generator-tool";
import { PhotoEditorTool } from "./photo-editor-tool";
import { TransformTool } from "./transform-tool";
import { IdGeneratorTool } from "./id-generator-tool";
import { KeyTool } from "./key-tool";
import { FileHashTool, JwtSignTool, TotpTool } from "./security-tools";
import { RegexLibraryTool, RegexTesterTool } from "./regex-tools";
import { QueryBuilderTool, TimestampTool, UtmBuilderTool } from "./time-url-tools";
import { ClientOnly } from "./client-only";
import { CalculatorTool, needsClient } from "./calculator-tool";
import { ConverterTool } from "./converter-tool";
import { QrScannerTool, QrTool } from "./qr-tool";
import { BarcodeTool } from "./barcode-tool";
import { CountdownTool, PomodoroTool, StopwatchTool, TimerTool } from "./timer-tools";
import { MetronomeTool, NoiseTool, ToneTool } from "./sound-tools";
import { TimezoneConverterTool, WorldClockTool } from "./clock-tools";
import { DiceTool, RandomColorTool, RandomNameTool, RandomNumberTool, RandomPickerTool } from "./random-tools";
import { ScientificTool } from "./scientific-tool";
import { DataTableTool } from "./data-table-tool";
import { CssGeneratorTool } from "./css-generator-tool";
import { ColorTool } from "./color-tool";
import { TypeTool } from "./type-tool";
import { SvgTool } from "./svg-tool";
import { FontInspectorTool, FontPairingTool } from "./font-tool";
import { CodeImageTool } from "./code-image-tool";
import { DocumentTool } from "./document-tool";
import { SocialTextTool } from "./social-text-tool";
import { SocialImageTool } from "./social-image-tool";
import { SocialResizerTool } from "./social-resizer-tool";
import { FilesTool } from "./files-tool";
import { FileCryptTool } from "./file-crypt-tool";
import { ArchiveTool } from "./archive-tool";
import { SecurityGenTool, TokenTool } from "./security-gen-tool";
import { AudioTool } from "./media-audio-tool";
import { VideoTool } from "./media-video-tool";
import { SignalTool, RecorderTool } from "./media-gen-tool";
import { TextStatsTool } from "./text-stats-tool";
import { FancyTextTool } from "./fancy-text-tool";
import { MarkdownTool } from "./markdown-tool";
import { LatexTool } from "./latex-tool";
import { CipherTool } from "./cipher-tool";
import { LoremTool } from "./lorem-tool";
import { HttpClientTool, RequestBuilderTool } from "./request-tool";
import { HtmlPlaygroundTool, JsPlaygroundTool } from "./playground-tool";
import { DiffCheckerTool, JsonDiffTool, JsonStudioTool, JsonViewerTool } from "./json-ui";
import { BrowserInfoTool, ChmodTool, CommitTool, GitignoreTool, HexViewerTool, KeyboardTool, MockDataTool, ReferenceTool } from "./dev-misc-tools";
import { downloadText, WorkspacePanels } from "./workspace-panels";

/** `heading` holds the translated name, description, and category; the tool screen itself stays in English. */
export function ToolWorkspace({ tool, heading }: { tool: Tool; heading: { name: string; description: string; category: string } }) {
  const { favorites, toggleFavorite, visitTool } = useWorkspace();
  const { locale, t } = useI18n();
  const pinned = favorites.includes(tool.slug);
  const storageReady = useStorageReady();
  useEffect(() => { visitTool(tool.slug); }, [tool.slug, visitTool]);
  return <>
    <header className="mb-5 flex items-start gap-3">
      <ToolIcon tool={tool} size="lg" />
      <div className="min-w-0 flex-1">
        <nav aria-label={t("breadcrumb")} className="mb-0.5 flex items-center gap-1.5 text-[0.82rem] text-muted">
          <Link href="/" className="underline-offset-4 hover:underline">{t("tools")}</Link><span aria-hidden="true">/</span>
          <Link href={categoryPath(tool.category)} className="underline-offset-4 hover:underline">{heading.category}</Link>
        </nav>
        <h1 className="text-[1.65rem] leading-tight font-extrabold tracking-[-0.035em] sm:text-[2rem]">{heading.name}</h1>
        <p className="mt-1 text-[0.95rem] text-muted text-pretty">{heading.description}</p>
        {locale !== "en" && <p className="mt-1.5 text-[0.82rem] text-muted">{t("toolInEnglish")}</p>}
      </div>
      {/* A toggle: its name stays "Favorite" (also what voice control users say) and aria-pressed carries the state.
          Hidden until saved favorites are readable; the key gives a fresh button then, so it doesn't fade from the default. */}
      <button key={storageReady ? "saved" : "static"} type="button" aria-pressed={pinned} title={pinned ? t("removeFromFavorites") : t("addToFavorites")}
        className={button(pinned ? "favorite" : "secondary", cx("shrink-0", !storageReady && "invisible"))} onClick={() => toggleFavorite(tool.slug)}>
        <Star className={cx(pinned && "fill-amber-400 text-amber-500")} aria-hidden="true" /><span className="max-sm:sr-only">{t("favorite")}</span>
      </button>
    </header>
    {/* Tool screens are English, so they stay left-to-right on Arabic and Urdu pages too. */}
    <div lang="en" dir="ltr" className="contents">
    {tool.kind === "image-edit" && <ImageEditor tool={tool} />}
    {tool.kind === "image" && <ImageTool tool={tool} />}
    {tool.kind === "text" && <TextTool tool={tool} />}
    {tool.kind === "data" && <DataTool slug={tool.slug} />}
    {tool.kind === "pdf" && <PdfTool tool={tool} />}
    {tool.kind === "pdf-page" && <PdfPageTool tool={tool} />}
    {tool.kind === "images-pdf" && <ImagesToPdf tool={tool} />}
    {tool.kind === "pdf-compress" && <PdfCompressTool tool={tool} />}
    {tool.kind === "pdf-stamp" && <PdfStampTool tool={tool} />}
    {tool.kind === "pdf-organize" && <PdfOrganizeTool tool={tool} />}
    {tool.kind === "pdf-info" && <PdfInfoTool tool={tool} />}
    {tool.kind === "pdf-layout" && <PdfLayoutTool tool={tool} />}
    {tool.kind === "pdf-text" && <PdfTextTool tool={tool} />}
    {tool.kind === "pdf-inspect" && <PdfInspectTool tool={tool} />}
    {tool.kind === "pdf-view" && <PdfViewTool tool={tool} />}
    {tool.kind === "doc-pdf" && <PrintTool tool={tool} />}
    {tool.kind === "pdf-security" && <PdfSecurityTool tool={tool} />}
    {tool.kind === "pdf-images" && <PdfImagesTool tool={tool} />}
    {tool.kind === "pdf-flatten" && <PdfFlattenTool tool={tool} />}
    {tool.kind === "pdf-redact" && <PdfRedactTool tool={tool} />}
    {tool.kind === "pdf-compare" && <PdfCompareTool tool={tool} />}
    {tool.kind === "office-pdf" && <OfficeTool tool={tool} />}
    {tool.kind === "pdf-html" && <PdfHtmlTool tool={tool} />}
    {tool.kind === "image-batch" && <ImageBatchTool tool={tool} />}
    {tool.kind === "image-effect" && <ImageEffectTool tool={tool} />}
    {tool.kind === "image-studio" && <ImageStudioTool tool={tool} />}
    {tool.kind === "image-text" && <ImageTextTool tool={tool} />}
    {tool.kind === "image-layout" && <ImageLayoutTool tool={tool} />}
    {tool.kind === "image-split" && <ImageSplitTool tool={tool} />}
    {tool.kind === "gif-maker" && <GifMakerTool tool={tool} />}
    {tool.kind === "gif-frames" && <GifFramesTool tool={tool} />}
    {tool.kind === "image-compare" && <ImageCompareTool tool={tool} />}
    {tool.kind === "image-meta" && <ImageMetaTool tool={tool} />}
    {tool.kind === "image-info" && <ImageInfoTool tool={tool} />}
    {tool.kind === "image-viewer" && <ImageViewerTool tool={tool} />}
    {tool.kind === "image-icon" && <IconTool tool={tool} />}
    {tool.kind === "image-color" && <ImageColorTool tool={tool} />}
    {tool.kind === "image-ascii" && <ImageAsciiTool tool={tool} />}
    {tool.kind === "image-cutout" && <ImageCutoutTool tool={tool} />}
    {tool.kind === "image-redact" && <ImageRedactTool tool={tool} />}
    {tool.kind === "webcam" && <WebcamTool tool={tool} />}
    {tool.kind === "image-generator" && <ImageGeneratorTool tool={tool} />}
    {tool.kind === "photo-editor" && <PhotoEditorTool tool={tool} />}
    {tool.kind === "transform" && <TransformTool tool={tool} />}
    {tool.kind === "id-generator" && <ClientOnly><IdGeneratorTool tool={tool} /></ClientOnly>}
    {tool.kind === "key-generator" && <KeyTool tool={tool} />}
    {tool.kind === "jwt-sign" && <ClientOnly><JwtSignTool /></ClientOnly>}
    {tool.kind === "totp" && <ClientOnly><TotpTool /></ClientOnly>}
    {tool.kind === "file-hash" && <FileHashTool tool={tool} />}
    {tool.kind === "regex-tester" && <RegexTesterTool />}
    {tool.kind === "regex-library" && <RegexLibraryTool />}
    {tool.kind === "timestamp" && <ClientOnly><TimestampTool unixFirst={tool.slug === "unix-timestamp"} /></ClientOnly>}
    {tool.kind === "query-builder" && <QueryBuilderTool />}
    {tool.kind === "utm-builder" && <UtmBuilderTool />}
    {tool.kind === "request-builder" && <RequestBuilderTool tool={tool} />}
    {tool.kind === "http-client" && <HttpClientTool />}
    {tool.kind === "html-playground" && <HtmlPlaygroundTool key={tool.slug} variant={tool.slug === "css-playground" ? "css" : undefined} />}
    {tool.kind === "js-playground" && <JsPlaygroundTool />}
    {tool.kind === "json-viewer" && <JsonViewerTool tool={tool} />}
    {tool.kind === "json-studio" && <JsonStudioTool tool={tool} />}
    {tool.kind === "json-diff" && <JsonDiffTool />}
    {tool.kind === "diff-checker" && <ClientOnly><DiffCheckerTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "text-stats" && <TextStatsTool tool={tool} />}
    {tool.kind === "fancy-text" && <FancyTextTool tool={tool} />}
    {tool.kind === "markdown" && <ClientOnly><MarkdownTool tool={tool} /></ClientOnly>}
    {tool.kind === "latex" && <LatexTool tool={tool} />}
    {tool.kind === "cipher" && <CipherTool tool={tool} />}
    {tool.kind === "lorem" && <LoremTool />}
    {tool.kind === "calculator" && (needsClient(tool.slug) ? <ClientOnly><CalculatorTool key={tool.slug} tool={tool} /></ClientOnly> : <CalculatorTool key={tool.slug} tool={tool} />)}
    {tool.kind === "converter" && <ConverterTool key={tool.slug} tool={tool} />}
    {tool.kind === "qr" && <QrTool key={tool.slug} tool={tool} />}
    {tool.kind === "qr-scanner" && <QrScannerTool tool={tool} />}
    {tool.kind === "barcode" && <BarcodeTool key={tool.slug} tool={tool} />}
    {tool.kind === "timer" && <ClientOnly><TimerTool /></ClientOnly>}
    {tool.kind === "countdown" && <ClientOnly><CountdownTool /></ClientOnly>}
    {tool.kind === "stopwatch" && <ClientOnly><StopwatchTool /></ClientOnly>}
    {tool.kind === "pomodoro" && <ClientOnly><PomodoroTool /></ClientOnly>}
    {tool.kind === "world-clock" && <ClientOnly><WorldClockTool /></ClientOnly>}
    {tool.kind === "timezone" && <ClientOnly><TimezoneConverterTool /></ClientOnly>}
    {tool.kind === "metronome" && <MetronomeTool />}
    {tool.kind === "noise" && <NoiseTool />}
    {tool.kind === "tone" && <ToneTool />}
    {tool.kind === "dice" && <DiceTool />}
    {tool.kind === "random-number" && <RandomNumberTool />}
    {tool.kind === "random-picker" && <RandomPickerTool />}
    {tool.kind === "random-name" && <RandomNameTool />}
    {tool.kind === "random-color" && <RandomColorTool />}
    {tool.kind === "scientific" && <ScientificTool key={tool.slug} tool={tool} />}
    {tool.kind === "data-table" && <DataTableTool key={tool.slug} tool={tool} />}
    {tool.kind === "css-generator" && <CssGeneratorTool key={tool.slug} tool={tool} />}
    {tool.kind === "color" && <ColorTool key={tool.slug} tool={tool} />}
    {tool.kind === "type-scale" && <TypeTool key={tool.slug} tool={tool} />}
    {tool.kind === "svg" && <SvgTool key={tool.slug} tool={tool} />}
    {tool.kind === "font-inspector" && <FontInspectorTool tool={tool} />}
    {tool.kind === "font-pairing" && <FontPairingTool tool={tool} />}
    {tool.kind === "code-image" && <CodeImageTool />}
    {tool.kind === "audio" && <ClientOnly><AudioTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "video" && <ClientOnly><VideoTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "signal" && <SignalTool key={tool.slug} tool={tool} />}
    {tool.kind === "recorder" && <ClientOnly><RecorderTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "files" && <FilesTool key={tool.slug} tool={tool} />}
    {tool.kind === "file-crypt" && <FileCryptTool key={tool.slug} tool={tool} />}
    {tool.kind === "archive" && <ArchiveTool key={tool.slug} tool={tool} />}
    {tool.kind === "security-gen" && <ClientOnly><SecurityGenTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "token" && <ClientOnly><TokenTool /></ClientOnly>}
    {tool.kind === "social-text" && <ClientOnly><SocialTextTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "social-image" && <SocialImageTool key={tool.slug} tool={tool} />}
    {tool.kind === "social-resizer" && <SocialResizerTool tool={tool} />}
    {tool.kind === "document" && <ClientOnly><DocumentTool key={tool.slug} tool={tool} /></ClientOnly>}
    {tool.kind === "mock-data" && <MockDataTool tool={tool} />}
    {tool.kind === "hex-viewer" && <HexViewerTool tool={tool} />}
    {tool.kind === "keyboard" && <KeyboardTool />}
    {tool.kind === "browser-info" && <BrowserInfoTool />}
    {tool.kind === "chmod" && <ChmodTool />}
    {tool.kind === "commit-builder" && <CommitTool />}
    {tool.kind === "gitignore" && <GitignoreTool />}
    {tool.kind === "reference" && <ReferenceTool tool={tool} />}
    </div>
  </>;
}

function TextTool({ tool }: { tool: Tool }) {
  const { pending, dismissFile } = useWorkspace();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [output, setOutput] = useState<string | null>(null);
  const [indent, setIndent] = useState(2);
  const [error, setError] = useState("");
  const [issue, setIssue] = useState<JsonIssue | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const [chosenFile, setChosenFile] = useState<File | null>(null);
  const file = chosenFile ?? (pending?.slug === tool.slug ? pending.file : null);
  const json = tool.slug === "json-formatter";
  const action = tool.name.includes("Decoder") ? "Decode" : "Encode";

  const update = useCallback((value: string) => {
    setInput(value);
    setOutput(null);
    setError("");
    setIssue(null);
    setUndo(null);
  }, []);

  useEffect(() => {
    if (!file) return;
    let current = true;
    void file.text().then((text) => { if (current) update(text); }).catch(() => { if (current) setError("The file could not be opened."); })
      .finally(() => {
        if (current) {
          if (chosenFile) setChosenFile(null);
          dismissFile();
        }
      });
    return () => { current = false; };
  }, [file, chosenFile, dismissFile, update]);

  const process = useCallback((value: string, indentation: number) => {
    setOutput(null);
    setError("");
    setIssue(null);
    try { setOutput(transformText(tool.slug, value, indentation)); }
    catch {
      if (json) {
        const diagnostic = describeJsonIssue(value);
        setIssue(diagnostic);
        setError(diagnostic?.message ?? "Check the JSON syntax.");
      } else setError(action === "Decode" ? "This text isn’t valid " + (tool.slug === "base64-decode" ? "Base64" : "percent-encoding") + ". Check for missing or extra characters." : "This input could not be converted.");
    }
  }, [action, json, tool.slug]);

  useEffect(() => {
    if (!input.trim()) return;
    const timer = setTimeout(() => process(input, indent), json ? 180 : 120);
    return () => clearTimeout(timer);
  }, [json, input, indent, process]);

  const jumpToIssue = () => {
    if (!issue || !inputRef.current) return;
    inputRef.current.focus();
    inputRef.current.setSelectionRange(issue.offset, issue.offset + issue.length);
  };
  const removeComma = () => {
    if (!issue?.canRemoveTrailingComma) return;
    inputRef.current?.focus();
    update(input.slice(0, issue.offset) + input.slice(issue.offset + 1));
    setUndo(input);
  };
  const download = () => {
    if (output === null) return;
    downloadText(output, json ? "application/json" : "text/plain;charset=utf-8", json ? "formatted.json" : "result.txt");
  };

  return <WorkspacePanels resultLabel="Result" ready={output !== null}>
    <Panel>
      <PanelHeader as="div" title={<label htmlFor="tool-input">{json ? "JSON input" : "Text input"}</label>}>
        <input ref={picker} hidden type="file" accept={json ? ".json,application/json" : ".txt,.md,text/*"} onChange={(event) => {
          setChosenFile(event.target.files?.[0] ?? null);
          event.target.value = "";
        }} />
        <button type="button" className={linkButton} onClick={() => picker.current?.click()}><FileUp aria-hidden="true" />Open file</button>
        {json && <button type="button" className={linkButton} onClick={() => update('{"name":"Svakit","local":true,"tools":["Images","Data","Text"]}')}>Sample</button>}
        <button type="button" className={linkButton} disabled={!input} onClick={() => { update(""); inputRef.current?.focus(); }}>Clear</button>
      </PanelHeader>
      <textarea ref={inputRef} id="tool-input" className={editorClass} spellCheck={false} value={input} onChange={(event) => update(event.target.value)}
        placeholder={json ? "Paste JSON here" : action === "Decode" ? "Paste encoded text here" : "Type or paste text to encode"}
        aria-invalid={Boolean(error)} aria-describedby={error ? "input-error" : undefined} />
      {(error || undo !== null || json) && <div className="grid gap-2 border-t border-line p-3">
        {error && <Alert>
          <p id="input-error">{issue && <strong>Line {issue.line}, column {issue.column}. </strong>}{error}</p>
          {issue && <div className="mt-2 flex flex-wrap gap-2">
            {issue.canRemoveTrailingComma && <button className={button("secondary")} type="button" onClick={removeComma}><Wand2 aria-hidden="true" />Remove trailing comma</button>}
            <button className={button("secondary")} type="button" onClick={jumpToIssue}>Go to error</button>
          </div>}
        </Alert>}
        {undo !== null && <Alert tone="success" className="flex flex-wrap items-center justify-between gap-2">
          <span>Trailing comma removed.</span>
          <button className={button("secondary")} type="button" onClick={() => { inputRef.current?.focus(); update(undo); }}><Undo2 aria-hidden="true" />Undo</button>
        </Alert>}
        {json && <Field label="Indentation" className="max-w-48"><select value={indent} onChange={(event) => setIndent(Number(event.target.value))}>
          <option value={2}>2 spaces</option><option value={4}>4 spaces</option><option value={0}>Minify</option>
        </select></Field>}
      </div>}
    </Panel>
    <Panel>
      <PanelHeader title={json ? "Formatted JSON" : action + "d text"}>
        <CopyButton text={output} />
        <button type="button" className={button("primary")} disabled={output === null} onClick={download}><Download aria-hidden="true" />Download</button>
      </PanelHeader>
      <textarea aria-label={json ? "Formatted JSON" : "Result"} className={editorClass} readOnly value={output ?? ""}
        placeholder={json ? "Formatted JSON updates as you type." : "The result updates as you type."} />
    </Panel>
  </WorkspacePanels>;
}

type ImageResult = { url: string; bytes: number; width: number; height: number; filename: string; type: ImageType };
const formatBytes = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";

function ImageTool({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<{ file: File; width: number; height: number } | null>(null);
  const [type, setType] = useState<ImageType>(tool.slug === "image-convert" ? "image/png" : "image/webp");
  const [quality, setQuality] = useState(80);
  const [width, setWidth] = useState(0);
  const [result, setResult] = useState<ImageResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resize = tool.slug === "image-resize";
  const resultUrl = result?.url;
  const generation = useRef(0);
  const intake = useFileIntake({ slug: tool.slug, accept: "image/*,.heic,.heif", allows: isImageFile, disabled: false, onFiles: ([next]) => {
    setFile(next); setError("");
    // Compress and resize keep a JPEG or WebP in its own format; PNGs default to WebP, which compresses photos far better.
    if (tool.slug !== "image-convert") setType(next.type === "image/jpeg" ? "image/jpeg" : "image/webp");
  } });
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl); }, [resultUrl]);
  useEffect(() => () => { generation.current++; }, []);
  const validWidth = !resize || (Number.isSafeInteger(width) && width >= 1 && width <= 8192);

  useEffect(() => {
    if (!file) return;
    let active = true;
    void openBitmap(file).then((bitmap) => {
      if (active) {
        setSource({ file, width: bitmap.width, height: bitmap.height });
        if (resize) setWidth(Math.min(bitmap.width, 1280));
      }
      bitmap.close();
    }).catch(() => { if (active) { setSource(null); setResult(null); setError("This image could not be opened. Try a PNG or JPEG copy."); } });
    return () => { active = false; };
  }, [file, resize]);

  const ready = source?.file === file ? source : null;
  useEffect(() => {
    if (!file || !ready || !validWidth) return;
    const ticket = ++generation.current;
    const timer = setTimeout(async () => {
      setBusy(true);
      let bitmap: ImageBitmap | undefined;
      try {
        bitmap = await openBitmap(file);
        if (generation.current !== ticket) return;
        const outputWidth = resize ? width : bitmap.width;
        const outputHeight = Math.max(1, Math.round(bitmap.height * outputWidth / bitmap.width));
        if (outputWidth * outputHeight > 64_000_000) throw new Error("This output is too large. Choose a smaller width.");
        const canvas = document.createElement("canvas");
        canvas.width = outputWidth;
        canvas.height = outputHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("This browser could not prepare an image canvas.");
        if (type === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, outputWidth, outputHeight); }
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, 0, 0, outputWidth, outputHeight);
        const blob = await encodeImage(canvas, type, quality / 100);
        canvas.width = canvas.height = 1;
        if (generation.current !== ticket) return;
        setResult({ url: URL.createObjectURL(blob), bytes: blob.size, width: outputWidth, height: outputHeight, type,
          filename: (file.name.replace(/\.[^.]+$/, "") || "image") + (resize ? "-" + outputWidth + "w" : tool.slug === "image-compress" ? "-compressed" : "") + "." + imageTypes[type] });
        setError("");
      } catch (cause) {
        if (generation.current === ticket) { setResult(null); setError(cause instanceof Error ? cause.message : "This image could not be opened. Try a PNG or JPEG copy."); }
      } finally {
        bitmap?.close();
        if (generation.current === ticket) setBusy(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [file, ready, type, quality, width, resize, validWidth, tool.slug]);

  if (!file) return <FileDrop tool={tool} intake={intake} title={resize ? "Drop an image to resize" : tool.slug === "image-convert" ? "Drop an image to convert" : "Drop an image to compress"}
    formats="PNG, JPEG, WebP, AVIF, or GIF. The result updates as you adjust settings." action="Choose image" />;

  const saved = result && file.size > 0 ? Math.round((1 - result.bytes / file.size) * 100) : 0;
  return <div {...intake.dropTarget}>
    {intake.input}
    <WorkspacePanels phone="stack" inputLabel="Settings" resultLabel="Result" ready={result !== null} busy={busy} wideResult>
      <Panel>
        <PanelHeader title="Settings"><button type="button" className={linkButton} onClick={intake.pick}><FileUp aria-hidden="true" />Replace image</button></PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong className="[overflow-wrap:anywhere]">{file.name}</strong>
            <span className="text-muted">{formatBytes(file.size)}{source?.file === file && " · " + source.width + " × " + source.height + " px"}</span></p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Output format"><select value={type} onChange={(event) => setType(event.target.value as ImageType)}><ImageFormatOptions /></select></Field>
            {resize && <Field label="Width in pixels" hint={source?.file === file && validWidth ? "Height: " + Math.max(1, Math.round(source.height * width / source.width)) + " px (keeps aspect ratio)" : "1 to 8,192"}>
              <input type="number" min={1} max={8192} value={width || ""} aria-invalid={!validWidth} onChange={(event) => setWidth(event.target.valueAsNumber || 0)} />
            </Field>}
          </div>
          {type !== "image/png" ? <RangeField label="Quality" value={quality} min={1} max={100} unit="%" onChange={setQuality} scale={["Smaller file", "Better quality"]} />
            : <p className={subtle}>PNG is lossless, so there is no quality setting. Choose WebP or JPEG for smaller files.</p>}
          {/\.(gif|webp|avif)$/i.test(file.name) && <p className={subtle}>Animated images are saved as their first frame.</p>}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Result">
          {result && <a className={button("primary")} href={result.url} download={result.filename}><Download aria-hidden="true" />Download</a>}
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          {error ? <Alert>{error}</Alert> : <>
            <Stage className="checkerboard" minHeight="min-h-64">
              {result ? <Image src={result.url} alt={"Result preview of " + file.name} width={result.width} height={result.height} unoptimized
                className={cx("h-auto max-h-[28rem] w-auto max-w-full object-contain transition-opacity", busy && "opacity-60")} />
                : <span className="inline-flex items-center gap-2" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Preparing preview…</span>}
            </Stage>
            {result && <dl role="status" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat label="Original" value={formatBytes(file.size)} />
              <Stat label="Result" value={formatBytes(result.bytes)} tone={saved > 0 ? "good" : saved < 0 ? "bad" : undefined}
                note={saved > 0 ? saved + "% smaller" : saved < 0 ? Math.abs(saved) + "% larger" : "Same size"} />
              <Stat label="Dimensions" value={result.width + " × " + result.height} />
            </dl>}
            {result && saved < 0 && <p className={subtle}>This format makes the file larger. Try WebP or a lower quality.</p>}
          </>}
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "good" | "bad" }) {
  return <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5">
    <dt className="text-xs text-muted">{label}</dt>
    <dd className="font-bold tabular-nums">{value}{note && <span className={cx("block text-xs font-semibold", tone === "good" ? "text-success" : tone === "bad" ? "text-danger" : "text-muted")}>{note}</span>}</dd>
  </div>;
}
