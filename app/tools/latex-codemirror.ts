// The LaTeX Editor's code editor: CodeMirror 6 with the LaTeX (stex) mode, line numbers, compiler errors in the
// gutter, search, bracket matching, and autocomplete. Loaded with import() from latex-tool.tsx, so CodeMirror only
// downloads on that page (every tool shares one route).
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentOnInput, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import { crosshairCursor, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, rectangularSelection } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { latexCommands, latexEnvironments, type LatexIssue } from "@/lib/latex";

const latex = StreamLanguage.define(stex);

// Colors come from the site's syntax tokens (globals.css), so they follow the light and dark themes.
const highlight = HighlightStyle.define([
  { tag: tags.tagName, color: "var(--syntax-command)" },
  { tag: [tags.atom, tags.string], color: "var(--syntax-name)" },
  { tag: [tags.keyword, tags.number], color: "var(--syntax-math)" },
  { tag: tags.comment, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: tags.bracket, color: "var(--muted)" },
  { tag: tags.invalid, color: "var(--danger)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--ink)", fontSize: "0.88rem" },
  "&.cm-focused": { outline: "3px solid var(--focus)", outlineOffset: "-3px" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.6" },
  ".cm-content": { padding: "0.75rem 0", caretColor: "var(--ink)" },
  ".cm-line": { padding: "0 1rem 0 0.75rem" },
  ".cm-gutters": { backgroundColor: "var(--surface-2)", color: "var(--muted)", borderRight: "1px solid var(--line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--surface-3)", color: "var(--ink)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--surface-2) 70%, transparent)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ink)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "color-mix(in srgb, var(--focus) 28%, transparent) !important" },
  ".cm-matchingBracket": { backgroundColor: "color-mix(in srgb, var(--focus) 22%, transparent)", outline: "1px solid var(--focus)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--accent) 45%, transparent)" },
  ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--ink)", borderColor: "var(--line)" },
  ".cm-panels input, .cm-panels button": { fontFamily: "inherit" },
  ".cm-tooltip": { backgroundColor: "var(--surface)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: "0.5rem" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--surface-3)", color: "var(--ink)" },
  ".cm-completionDetail": { color: "var(--muted)", fontStyle: "normal", marginLeft: "0.75rem" },
});

/** Commands after a backslash, environment names after \begin{ or \end{. */
function completeLatex(context: CompletionContext) {
  const environment = context.matchBefore(/\\(?:begin|end)\{[\w*]*/);
  if (environment) {
    const start = environment.from + environment.text.indexOf("{") + 1;
    return { from: start, options: latexEnvironments.map((name) => ({ label: name, type: "type" })), validFor: /^[\w*]*$/ };
  }
  const command = context.matchBefore(/\\[a-zA-Z]*/);
  if (!command || (command.from === command.to && !context.explicit)) return null;
  return { from: command.from + 1, options: latexCommands.map(([label, detail]) => ({ label, detail, type: "keyword" })), validFor: /^[a-zA-Z]*$/ };
}

export type LatexEditor = {
  /** Shows a file (resets undo history). */
  open: (path: string, text: string) => void;
  showIssues: (issues: LatexIssue[], path: string) => void;
  wrap: (before: string, after: string, placeholder: string) => void;
  insert: (text: string) => void;
  comment: () => void;
  goToLine: (line: number) => void;
  focus: () => void;
  destroy: () => void;
};

export function createLatexEditor(parent: HTMLElement, { onChange, onCursor, onCompile }: {
  onChange: (text: string) => void; onCursor: (line: number, column: number) => void; onCompile: () => void;
}): LatexEditor {
  let label = "main.tex";
  const extensions = (): Extension[] => [
    lineNumbers(), highlightActiveLineGutter(), lintGutter(), history(), drawSelection(), EditorState.allowMultipleSelections.of(true),
    indentOnInput(), bracketMatching(), closeBrackets(), autocompletion({ override: [completeLatex], icons: false }),
    rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
    latex, syntaxHighlighting(highlight), theme, EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": `${label}, LaTeX source`, spellcheck: "false", autocorrect: "off", autocapitalize: "off" }),
    keymap.of([
      { key: "Mod-Enter", run: () => { onCompile(); return true; } },
      { key: "Mod-s", run: () => { onCompile(); return true; } },
      { key: "Mod-b", run: () => { wrap("\\textbf{", "}", "bold text"); return true; } },
      { key: "Mod-i", run: () => { wrap("\\emph{", "}", "emphasis"); return true; } },
      ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap,
      // Tab indents; Escape then Tab still moves focus out (CodeMirror's default, so keyboard users never get stuck).
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange(update.state.doc.toString());
      if (update.docChanged || update.selectionSet) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        onCursor(line.number, head - line.from + 1);
      }
    }),
  ];
  const view = new EditorView({ parent, state: EditorState.create({ doc: "", extensions: extensions() }) });

  function wrap(before: string, after: string, placeholder: string) {
    const { from, to } = view.state.selection.main;
    const chosen = view.state.sliceDoc(from, to) || placeholder;
    view.dispatch({ changes: { from, to, insert: before + chosen + after }, selection: { anchor: from + before.length, head: from + before.length + chosen.length }, scrollIntoView: true });
    view.focus();
  }

  return {
    open(path, text) {
      label = path;
      view.setState(EditorState.create({ doc: text, extensions: extensions() }));
      onCursor(1, 1);
    },
    showIssues(issues, path) {
      const doc = view.state.doc;
      const diagnostics: Diagnostic[] = issues.filter((issue) => issue.line && (issue.file ?? path) === path && issue.line <= doc.lines).map((issue) => {
        const line = doc.line(issue.line!);
        return { from: line.from, to: line.to, severity: issue.severity, message: issue.message, source: "TeX" };
      });
      view.dispatch(setDiagnostics(view.state, diagnostics));
    },
    wrap,
    insert(text) {
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true });
      view.focus();
    },
    comment() { toggleComment(view); view.focus(); },
    goToLine(line) {
      const target = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
      view.dispatch({ selection: { anchor: target.from, head: target.to }, effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
      view.focus();
    },
    focus() { view.focus(); },
    destroy() { view.destroy(); },
  };
}
