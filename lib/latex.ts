// LaTeX Editor logic: projects, the TeX log, the outline, and editing helpers. The compiler itself is busytex
// (TeX Live in WebAssembly), run by public/latex/<version>/latex-worker.js; see scripts/latex-assets.mjs.

/** The busytex build in public/latex/<version>/ (downloaded and checked by scripts/latex-assets.mjs). */
export const latexEngineVersion = "tl2023-4499aa6";
export const latexEnginePath = `/latex/${latexEngineVersion}/`;

export type LatexFile = { path: string; text?: string; data?: Uint8Array };
export type LatexProject = { id: string; name: string; main: string; files: LatexFile[]; engine: LatexEngine; updated: number };
export type LatexEngine = "pdftex" | "xetex";
export type LatexIssue = { severity: "error" | "warning"; message: string; file?: string; line?: number };

export const textExtensions = /\.(tex|bib|bst|cls|sty|txt|md|csv|dat|cfg|def|clo|ltx|dtx|ins|bbx|cbx|lbx)$/i;
export const isTextPath = (path: string) => textExtensions.test(path);

/** Keeps project paths relative and inside the project ("../x" and "/x" are refused). */
export function safeProjectPath(path: string): string | null {
  const parts = path.replaceAll("\\", "/").split("/").filter((part) => part && part !== ".");
  if (!parts.length || parts.some((part) => part === "..")) return null;
  return parts.join("/");
}

/**
 * Reads errors and warnings from a TeX log. TeX reports an error as "! message" followed by "l.<line>"; the file is
 * the last one opened with "(" before it. Warnings name their line as "on input line N" (or "at lines N--M").
 */
export function parseTexLog(log: string, main = "main.tex"): LatexIssue[] {
  const issues: LatexIssue[] = [];
  const lines = log.split(/\r?\n/);
  let file = main;
  const seen = new Set<string>();
  const add = (issue: LatexIssue) => {
    const key = `${issue.severity}|${issue.file}|${issue.line}|${issue.message}`;
    if (!seen.has(key)) { seen.add(key); issues.push(issue); }
  };
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    // The most recent project file TeX opened, e.g. "(./chapters/intro.tex".
    for (const match of text.matchAll(/\((?:\.\/)?([\w./-]+\.(?:tex|bib|sty|cls))/g)) if (!match[1].startsWith("/")) file = match[1];
    if (text.startsWith("! ")) {
      // TeX's closing lines ("! Emergency stop.", "!  ==> Fatal error occurred…") repeat the real error.
      if (/^!\s+(Emergency stop|==> Fatal error occurred)/.test(text)) continue;
      let message = text.slice(2).trim();
      let line: number | undefined;
      for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) {
        const at = lines[j].match(/^l\.(\d+)/);
        if (at) { line = Number(at[1]); break; }
        // Some errors continue on the next line ("! LaTeX Error: File `x.sty' not found.").
        if (j === i + 1 && lines[j].trim() && !lines[j].startsWith("See the") && !lines[j].startsWith("Type") && message.endsWith(":")) message += " " + lines[j].trim();
      }
      add({ severity: "error", message, file, line });
      continue;
    }
    const warning = text.match(/^((?:LaTeX|Package [\w-]+|Class [\w-]+)(?: \w+)? Warning): (.*)$/);
    if (warning) {
      let message = warning[2];
      // Continuation lines are indented with "(package)" or spaces.
      for (let j = i + 1; j < lines.length && /^\(\S+\)\s|^ {4,}\S/.test(lines[j]); j++) message += " " + lines[j].replace(/^\(\S+\)\s+/, "").trim();
      const at = message.match(/on input line (\d+)/);
      add({ severity: "warning", message: message.replace(/\s+/g, " ").trim(), file, line: at ? Number(at[1]) : undefined });
      continue;
    }
    const box = text.match(/^(Overfull|Underfull) \\[hv]box .*?(?:at lines? (\d+))/);
    if (box) add({ severity: "warning", message: text.replace(/\s+/g, " ").trim(), file, line: Number(box[2]) });
    const missing = text.match(/^Missing character: There is no (.+?) in font/);
    if (missing) add({ severity: "warning", message: `Missing character ${missing[1]} in the current font`, file });
  }
  return issues;
}

export type OutlineItem = { level: number; title: string; line: number };
const levels: Record<string, number> = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4 };

/** Sections of a document, with their 1-based line numbers. Commented-out lines are skipped. */
export function outline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  source.split("\n").forEach((text, index) => {
    const code = text.replace(/(^|[^\\])%.*$/, "$1");
    const match = code.match(/\\(part|chapter|section|subsection|subsubsection)\*?\s*(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/);
    if (match) items.push({ level: levels[match[1]], title: match[2].replace(/\\[a-zA-Z]+\s*/g, "").replace(/[{}]/g, "").trim() || match[1], line: index + 1 });
  });
  return items;
}

const article = String.raw`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{hyperref}

\title{An Example Article}
\author{Your Name}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
A short summary of the article. Everything here is compiled in your browser.
\end{abstract}

\section{Introduction}
\LaTeX{} typesets text, mathematics, tables, and references. Cite sources like this~\cite{knuth1984}.

\section{Mathematics}
Inline math such as $e^{i\pi} + 1 = 0$, and numbered equations:
\begin{equation}
  \int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
  \label{eq:gauss}
\end{equation}
Equation~\eqref{eq:gauss} is the Gaussian integral.

\section{Tables and Figures}
\begin{table}[h]
  \centering
  \begin{tabular}{lrr}
    \toprule
    Item & Quantity & Price \\
    \midrule
    Apples & 3 & 1.20 \\
    Pears & 5 & 2.50 \\
    \bottomrule
  \end{tabular}
  \caption{A simple table.}
  \label{tab:fruit}
\end{table}

\section{Conclusion}
See Table~\ref{tab:fruit} and Section~\ref{sec:end}.
\label{sec:end}

\bibliographystyle{plain}
\bibliography{references}

\end{document}
`;

const references = String.raw`@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The {\TeX}book},
  publisher = {Addison-Wesley},
  year      = {1984}
}
`;

const letter = String.raw`\documentclass[11pt]{letter}
\usepackage[T1]{fontenc}
\usepackage{lmodern}

\signature{Your Name}
\address{Your Street 1 \\ 12345 Your City}

\begin{document}
\begin{letter}{Recipient Name \\ Their Street 2 \\ 67890 Their City}
\opening{Dear Recipient,}

Thank you for your message. This letter was written and compiled entirely in the browser.

\closing{Kind regards,}
\end{letter}
\end{document}
`;

const presentation = String.raw`\documentclass{beamer}
\usetheme{Madrid}

\title{An Example Presentation}
\author{Your Name}
\date{\today}

\begin{document}
\frame{\titlepage}

\begin{frame}{Overview}
  \begin{itemize}
    \item Slides are frames
    \item Bullet points reveal one by one \pause
    \item Math works too: $a^2 + b^2 = c^2$
  \end{itemize}
\end{frame}

\begin{frame}{Two columns}
  \begin{columns}
    \column{0.5\textwidth} Left side
    \column{0.5\textwidth} Right side
  \end{columns}
\end{frame}
\end{document}
`;

const blank = String.raw`\documentclass{article}

\begin{document}

\end{document}
`;

export const templates = {
  article: { name: "Article", files: [{ path: "main.tex", text: article }, { path: "references.bib", text: references }] },
  letter: { name: "Letter", files: [{ path: "main.tex", text: letter }] },
  presentation: { name: "Presentation", files: [{ path: "main.tex", text: presentation }] },
  blank: { name: "Blank", files: [{ path: "main.tex", text: blank }] },
} satisfies Record<string, { name: string; files: LatexFile[] }>;
export type TemplateId = keyof typeof templates;

export function newProject(template: TemplateId, id: string, now: number): LatexProject {
  const source = templates[template];
  return { id, name: source.name, main: "main.tex", files: source.files.map((file) => ({ ...file })), engine: "pdftex", updated: now };
}

/** The main file: the given one if it still exists, else the first .tex file with \documentclass, else the first .tex file. */
export function mainFile(files: LatexFile[], preferred?: string): string | undefined {
  if (preferred && files.some((file) => file.path === preferred)) return preferred;
  const tex = files.filter((file) => /\.tex$/i.test(file.path));
  return (tex.find((file) => /\\documentclass/.test(file.text ?? "")) ?? tex[0])?.path;
}

/** Files in the shape busytex expects (text as strings, everything else as bytes). */
export const compilerFiles = (files: LatexFile[]) => files.map((file) => ({ path: file.path, contents: file.text ?? file.data ?? new Uint8Array() }));

/** Snippets for the toolbar: text before and after the selection, and a placeholder when nothing is selected. */
export const snippets = {
  bold: ["\\textbf{", "}", "bold text"],
  italic: ["\\emph{", "}", "emphasis"],
  section: ["\\section{", "}\n", "Title"],
  itemize: ["\\begin{itemize}\n  \\item ", "\n\\end{itemize}\n", "First item"],
  enumerate: ["\\begin{enumerate}\n  \\item ", "\n\\end{enumerate}\n", "First item"],
  inlineMath: ["$", "$", "x^2"],
  equation: ["\\begin{equation}\n  ", "\n\\end{equation}\n", "E = mc^2"],
  figure: ["\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{", "}\n  \\caption{Caption}\n  \\label{fig:label}\n\\end{figure}\n", "image.png"],
  table: ["\\begin{table}[h]\n  \\centering\n  \\begin{tabular}{ll}\n    ", " & B \\\\\n    C & D \\\\\n  \\end{tabular}\n  \\caption{Caption}\n\\end{table}\n", "A"],
  link: ["\\href{https://", "}{link text}", "example.com"],
  cite: ["\\cite{", "}", "key"],
  ref: ["\\ref{", "}", "label"],
} satisfies Record<string, [string, string, string]>;

export const symbols: [string, string][] = [
  ["α", "\\alpha"], ["β", "\\beta"], ["γ", "\\gamma"], ["δ", "\\delta"], ["ε", "\\epsilon"], ["θ", "\\theta"], ["λ", "\\lambda"], ["μ", "\\mu"],
  ["π", "\\pi"], ["σ", "\\sigma"], ["φ", "\\phi"], ["ω", "\\omega"], ["Δ", "\\Delta"], ["Σ", "\\Sigma"], ["Ω", "\\Omega"], ["∞", "\\infty"],
  ["±", "\\pm"], ["×", "\\times"], ["÷", "\\div"], ["≤", "\\leq"], ["≥", "\\geq"], ["≠", "\\neq"], ["≈", "\\approx"], ["→", "\\to"],
  ["⇒", "\\Rightarrow"], ["∈", "\\in"], ["⊂", "\\subset"], ["∪", "\\cup"], ["∩", "\\cap"], ["∀", "\\forall"], ["∃", "\\exists"], ["∂", "\\partial"],
  ["∇", "\\nabla"], ["∑", "\\sum"], ["∏", "\\prod"], ["∫", "\\int"], ["√", "\\sqrt{}"], ["½", "\\frac{}{}"], ["x²", "^{}"], ["xᵢ", "_{}"],
];

/** Commands offered by autocomplete after a backslash: [command, description]. */
export const latexCommands: [string, string][] = [
  ["section", "Section heading"], ["subsection", "Subsection heading"], ["subsubsection", "Subsubsection heading"], ["chapter", "Chapter (book, report)"],
  ["paragraph", "Run-in paragraph heading"], ["part", "Part"], ["title", "Document title"], ["author", "Author"], ["date", "Date"], ["maketitle", "Print the title block"],
  ["tableofcontents", "Table of contents"], ["textbf", "Bold"], ["textit", "Italic"], ["emph", "Emphasis"], ["underline", "Underline"], ["texttt", "Monospace"],
  ["textsc", "Small capitals"], ["footnote", "Footnote"], ["label", "Label for references"], ["ref", "Reference to a label"], ["eqref", "Equation reference"],
  ["pageref", "Page of a label"], ["cite", "Citation"], ["bibliography", "Bibliography file"], ["bibliographystyle", "Bibliography style"], ["usepackage", "Load a package"],
  ["documentclass", "Document class"], ["includegraphics", "Insert an image"], ["caption", "Caption"], ["centering", "Center content"], ["item", "List item"],
  ["href", "Link"], ["url", "URL"], ["newpage", "New page"], ["clearpage", "New page, after floats"], ["noindent", "No paragraph indent"], ["vspace", "Vertical space"],
  ["hspace", "Horizontal space"], ["frac", "Fraction"], ["sqrt", "Square root"], ["sum", "Sum"], ["prod", "Product"], ["int", "Integral"], ["lim", "Limit"],
  ["infty", "Infinity"], ["alpha", "α"], ["beta", "β"], ["gamma", "γ"], ["delta", "δ"], ["epsilon", "ε"], ["theta", "θ"], ["lambda", "λ"], ["mu", "μ"], ["pi", "π"],
  ["sigma", "σ"], ["phi", "φ"], ["omega", "ω"], ["mathbb", "Blackboard bold"], ["mathbf", "Bold math"], ["mathrm", "Upright math"], ["left", "Sized delimiter"],
  ["right", "Sized delimiter"], ["cdot", "Centered dot"], ["times", "×"], ["leq", "≤"], ["geq", "≥"], ["neq", "≠"], ["approx", "≈"], ["textwidth", "Text width"],
  ["linewidth", "Line width"], ["today", "Today’s date"], ["newcommand", "Define a command"], ["input", "Insert another file"], ["include", "Include a chapter file"],
];

/** Environments offered after \begin{. */
export const latexEnvironments: string[] = [
  "document", "abstract", "itemize", "enumerate", "description", "equation", "equation*", "align", "align*", "gather", "multline", "figure", "table",
  "tabular", "center", "flushleft", "flushright", "quote", "quotation", "verbatim", "minipage", "theorem", "proof", "frame", "columns", "thebibliography", "tikzpicture",
];
