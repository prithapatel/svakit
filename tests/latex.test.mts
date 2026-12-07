import assert from "node:assert/strict";
import test from "node:test";
import { compilerFiles, mainFile, newProject, outline, parseTexLog, safeProjectPath, templates } from "../lib/latex.ts";

// Excerpts in the shape busytex's pdfTeX writes them.
const errorLog = [
  "(./main.tex",
  "LaTeX2e <2022-11-01> patch level 1",
  "(/texlive/texmf-dist/tex/latex/base/article.cls",
  "Document Class: article 2022/07/02 v1.4n Standard LaTeX document class",
  ")",
  "LaTeX Warning: Reference `tab:missing' on page 1 undefined on input line 14.",
  "",
  "Package hyperref Warning: Token not allowed in a PDF string (Unicode):",
  "(hyperref)                removing `math shift' on input line 21.",
  "",
  String.raw`Overfull \hbox (12.3pt too wide) in paragraph at lines 30--31`,
  String.raw`! Misplaced \noalign.`,
  String.raw`\bottomrule ->\noalign`,
  String.raw`                       {\ifnum 0=` + "`}" + String.raw`\fi`,
  String.raw`l.9 \begin{tabular}{ll}\toprule a & b\ \bottomrule`,
  "",
  "! Emergency stop.",
  "!  ==> Fatal error occurred, no output PDF file produced!",
].join("\n");

test("TeX log: errors with their line, warnings with theirs, and no duplicates", () => {
  const issues = parseTexLog(errorLog);
  assert.deepEqual(issues.filter((issue) => issue.severity === "error"), [{ severity: "error", message: String.raw`Misplaced \noalign.`, file: "main.tex", line: 9 }]);
  const warnings = issues.filter((issue) => issue.severity === "warning");
  assert.equal(warnings.length, 3);
  assert.deepEqual(warnings[0], { severity: "warning", message: "Reference `tab:missing' on page 1 undefined on input line 14.", file: "main.tex", line: 14 });
  assert.equal(warnings[1].line, 21, "a warning continued on (hyperref) lines keeps its line");
  assert.match(warnings[1].message, /^Token not allowed.*removing/);
  assert.equal(warnings[2].line, 30);
  assert.equal(parseTexLog(errorLog + "\n" + errorLog).length, issues.length);
});

test("TeX log: a missing package names the file, and errors in included files point there", () => {
  const missing = parseTexLog(["(./main.tex", "! LaTeX Error: File `tikz.sty' not found.", "", "Type X to quit or <RETURN> to proceed,", String.raw`l.3 \begin`].join("\n"));
  assert.deepEqual(missing, [{ severity: "error", message: "LaTeX Error: File `tikz.sty' not found.", file: "main.tex", line: 3 }]);
  const included = parseTexLog(["(./main.tex (./chapters/intro.tex", "! Undefined control sequence.", String.raw`l.4 \foo`].join("\n"));
  assert.deepEqual(included[0], { severity: "error", message: "Undefined control sequence.", file: "chapters/intro.tex", line: 4 });
});

test("outline: sections with line numbers, ignoring comments", () => {
  const source = [String.raw`\documentclass{article}`, String.raw`\section{Intro}`, String.raw`% \section{Hidden}`, String.raw`\subsection*{Math \& \emph{More}}`, String.raw`\section[Short]{Long title}`].join("\n");
  assert.deepEqual(outline(source), [
    { level: 2, title: "Intro", line: 2 },
    { level: 3, title: String.raw`Math \& More`, line: 4 },
    { level: 2, title: "Long title", line: 5 },
  ]);
  assert.deepEqual(outline(templates.article.files[0].text).map((item) => item.title), ["Introduction", "Mathematics", "Tables and Figures", "Conclusion"]);
});

test("project paths, main file, and compiler input", () => {
  assert.equal(safeProjectPath(String.raw`./figures\plot.png`), "figures/plot.png");
  assert.equal(safeProjectPath("../etc/passwd"), null);
  assert.equal(safeProjectPath("/abs/main.tex"), "abs/main.tex");
  const project = newProject("article", "p1", 5);
  assert.equal(project.main, "main.tex");
  assert.equal(mainFile([{ path: "a.tex", text: "x" }, { path: "b.tex", text: String.raw`\documentclass{article}` }]), "b.tex");
  assert.equal(mainFile(project.files, "gone.tex"), "main.tex");
  const bytes = new Uint8Array([1, 2]);
  assert.deepEqual(compilerFiles([{ path: "main.tex", text: "x" }, { path: "a.png", data: bytes }]), [{ path: "main.tex", contents: "x" }, { path: "a.png", contents: bytes }]);
  // Templates are independent copies.
  project.files[0].text = "changed";
  assert.notEqual(templates.article.files[0].text, "changed");
});
