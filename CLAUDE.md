# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

Node.js 22 or later.

```sh
npm run dev        # copies PDF engine assets (scripts/pdf-assets.mjs), then next dev on :3000
npm test           # node --test tests/*.test.mts
npm run lint       # eslint
npx tsc --noEmit   # type check
npm run build      # static export to out/ (slow: every page in 24 languages), then notices + offline manifests
npm run preview    # serves out/ at http://127.0.0.1:3210 with the service worker
```

Run a single test file or test by name:

```sh
node --test tests/pdf-tools.test.mts
node --test --test-name-pattern="tool search" tests/tools.test.mts
```

CI (`.github/workflows/ci.yml`) runs lint, `tsc --noEmit`, tests, and the build on Node 22, plus tests and the build on Node 26.

## Architecture

Svakit is a set of browser-only tools (no server). Next.js App Router with `output: "export"` and `trailingSlash: true`; everything is pre-rendered to static files in `out/`. Files never leave the device, so tools must not add network requests.

- **Catalog → screen dispatch.** `lib/tools.ts` holds the `tools` array (slug, name, category, optional `alsoIn`, description, keywords, `kind`, `input`). `app/tools/workspace.tsx` picks the screen component by `tool.kind`, so many slugs share one engine component that reads the slug to choose its mode and defaults. `tests/tools.test.mts` asserts the exact tool count, so update it when adding tools. `input` drives `toolsForFiles` (which tools can open a dropped file); `relatedTools` and `searchTools` are in the same file.
- **Logic vs. UI.** Processing lives in `lib/` as plain TypeScript, tested in Node by `tests/*.test.mts`, which import `.ts` files directly (`../lib/tools.ts`). Node runs them with type stripping, so `lib/` can't use TypeScript enums or parameter properties. Screens live in `app/tools/*.tsx`. Shared UI primitives and the per-tool Lucide icon map are in `app/ui.tsx`.
- **Heavy work in workers.** `lib/work.ts` `runInWorker(job, args)` starts `lib/work.worker.ts` for a job and supports transfer and abort. PDF encryption uses qpdf WebAssembly. `scripts/pdf-assets.mjs` copies the pdf.js and qpdf assets into `public/pdf-renderer/`, and `dev` and `build` run it first. `tests/helpers/qpdf-node.mts` runs qpdf in tests.
- **Routing and languages.** There are two root layouts. `app/(en)` serves English with no prefix and has a fixed folder per section. `app/[locale]` serves the 23 other languages listed in `lib/i18n/locales.ts`. Both render shared bodies from `app/home-page.tsx`, `app/section-page.tsx`, and `app/tool-page.tsx`, and use `app/root.tsx`. Tool routes come from `generateStaticParams` with `dynamicParams = false`. `experimental.globalNotFound` (`app/global-not-found.tsx`) handles unmatched URLs.
- **Translations.** English strings are in `lib/i18n/en.ts` and translations in `lib/i18n/messages/<code>.json`. Menus, names, descriptions, and SEO text are translated, but tool screens stay English. `tests/i18n.test.mts` checks keys and placeholders. For new strings, use `node scripts/i18n-source.mts <file>` to export the English source and `node scripts/i18n-check.mts <source> <files…>` to check translations.
- **Styling.** Tailwind CSS v4 through the Turbopack loader in `next.config.ts`. Theme colors are semantic tokens defined in `app/globals.css`. The UI font is Inter's Latin file through `next/font` (`app/root.tsx`); its Latin Extended and Vietnamese files are `@font-face` rules with a `unicode-range` in `globals.css`, listed first in `--font-sans` so they're used before next/font's Arial fallback.
- **LaTeX Editor.** The engine is busytex (TeX Live 2023 in WebAssembly). `scripts/latex-assets.mjs` downloads the pinned release files and PGF/TikZ, checks their SHA-256, caches them in `node_modules/.cache`, splits files over 20 MiB into parts, and writes `public/latex/<version>/` (git-ignored) with a `manifest.json`. `scripts/latex-worker.js` (copied to `public/latex-worker.js`, outside the year-cached engine folder, and told the folder by `?engine=`) joins the parts into Blob URLs, points `BusytexPipeline.locateFile` at them, and adds PGF as local `texmf/texmf-dist/` files only for documents that use it. The version is `latexEngineVersion` in `lib/latex.ts` (log parsing, outline, templates); projects are in IndexedDB (`app/latex-store.ts`). `scripts/offline.mjs` leaves `out/latex/` out of "Save all". Licenses: `public/licenses/texlive-busytex-GPL-2.0.txt` and `pgf-LPPL-1.3c.txt`.
- **Recent files.** `useFileIntake` records the files a tool accepts (`app/recent-files.ts`, logic in `lib/recent-files.ts`): name, size, and a small preview in localStorage, and, when "Keep copies" is on in Settings, the files in IndexedDB so they reopen through the workspace handoff. "Erase all local data" (`shell.tsx`) deletes both IndexedDB databases.
- **Offline.** Offline mode is opt-in and uses a service worker (`public/sw.js`, `app/offline.ts`). `scripts/offline.mjs` writes per-language file lists to `out/offline/`. Local storage keys use the `svakit-` prefix.
- **Deploying.** Set `SITE_URL` for absolute URLs (`lib/site.ts`; detected automatically on Vercel). Response headers are in `vercel.json` and `public/_headers`. The export is about 75,000 files.

## Contribution checklist (from CONTRIBUTING.md)

- Check changes in the browser at 390 px and 1280 px, in light and dark themes.
- Everything must work by keyboard with visible focus and named controls, and meet WCAG 2.2 AA.
- Handle the empty, loading, error, and result states.
