# Contributing to Svakit

Thanks for helping. Svakit is a set of free tools that run entirely in the browser, so every contribution keeps three promises: files never leave the device, the tools work for everyone (keyboard, screen readers, phones), and the interface stays simple.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Ask a question or float an idea** in [Discussions](https://github.com/prithapatel/svakit/discussions).
- **Report a bug or suggest a tool** with an [issue form](https://github.com/prithapatel/svakit/issues/new/choose). Please don't attach private files.
- **Fix a translation**: menus, tool names, and pages are translated into 21 languages in `lib/i18n/messages/`.
- **Send a pull request**: for anything bigger than a small fix, open an issue first so we can agree on the approach.
- **Security problems** go through a [private report](SECURITY.md), never a public issue.

## Setup

You need Node.js 22 or later.

```sh
npm install
npm run dev        # development server at http://localhost:3000
npm test           # unit tests (Node's built-in test runner)
npm run lint
npx tsc --noEmit   # type check
npm run build      # static export to out/ (takes a while: every page in 22 languages)
npm run preview    # serves out/ at http://127.0.0.1:3210, including offline support
```

## How the project is organized

- `lib/` holds the processing logic (pure TypeScript, tested in `tests/`). `lib/tools.ts` is the tool catalog.
- `app/` holds the pages and tool screens (Next.js App Router, static export). Shared UI is in `app/ui.tsx`.
- [`CLAUDE.md`](CLAUDE.md) gives an overview of the architecture and the commands.

## Adding or changing a tool

1. Put the processing in `lib/` as plain functions and add tests in `tests/`.
2. Many tools are presets of a shared engine (for example text transforms, image effects, PDF page tools). Reuse one when it fits: `app/tools/workspace.tsx` maps each catalog `kind` to its engine.
3. Add the catalog entry in `lib/tools.ts` with a distinct icon in `app/ui.tsx`.
4. Add its name and description to `lib/i18n/en.ts` and translate them (see "Translations" below). Tool screens themselves stay in English.

## Quality checklist

Before opening a pull request:

- Lint, type check, and tests pass.
- You've used the change in the browser at a phone width (390 px) and a desktop width (1280 px), in light and dark themes.
- Everything works with the keyboard alone, focus is visible, and controls have names (a visible label or `aria-label`). Text meets WCAG 2.2 AA contrast.
- Empty, loading, error, and result states are handled, and errors say how to recover.
- No new network requests. Heavy work runs in a worker (`lib/work.ts`) so the page stays responsive.

## Translations

English strings are in `lib/i18n/en.ts`; each language has `lib/i18n/messages/<code>.json` with the same keys. `npm test` fails if a key or `{placeholder}` is missing, or if a language still has many tool descriptions in English. To translate new strings:

```sh
node scripts/i18n-source.mts <file>              # export the English source
node scripts/i18n-check.mts <source> <files…>    # check your translations
```

## Pull requests

- Keep each pull request to one change, with a clear title ("Fix PDF merge order on Safari", not "Fixes").
- Explain what changed and why, and how you checked it. Screenshots help for visual changes.
- CI runs lint, type check, tests, and the build; it must pass before merging.

## License

Svakit is [MIT-licensed](LICENSE). By contributing, you agree that your contributions are licensed under the same license.
