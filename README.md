# Svakit

**548 free tools that run entirely in your browser.** Compress images, merge PDFs, format JSON, convert video, make invoices, and much more. Your files are processed on your device and never uploaded. No accounts, no ads, no tracking.

**Use it at [svakit.vercel.app](https://svakit.vercel.app).**

[![CI](https://github.com/prithapatel/svakit/actions/workflows/ci.yml/badge.svg)](https://github.com/prithapatel/svakit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Svakit's home page: a search box, a file drop area, and the tool categories](.github/assets/home.png)

## What's inside

Some tools belong to more than one category, so the counts add up to more than 548.

| Category | Tools | Examples |
| --- | ---: | --- |
| Images | 100 | Compress, resize, convert, crop, remove background, photo editor, GIF maker |
| PDF | 62 | Merge, split, compress, sign, redact, rotate, unlock and protect, convert to and from images |
| Data | 38 | CSV viewer, cleaner and converter, charts, statistics |
| Developer | 133 | JSON, YAML and SQL formatters, regex tester, JWT, hashes, HTTP client, code playgrounds |
| Text | 71 | Word counter, case converter, Markdown and LaTeX editors, diff checker, find and replace |
| Design | 31 | Color picker, contrast checker, gradients, shadows, SVG optimizer, font pairing |
| Files | 12 | File type detector, archive extractor, file encryption, batch rename |
| Utilities | 87 | Calculators, unit converters, timers, QR codes and barcodes, time zones |
| Business | 32 | Invoices, quotes, receipts, timesheets, business calculators |
| Social | 27 | Post counters, thread splitter, image resizer for every platform |
| Security | 26 | Password and passphrase generators, token inspector |
| Media | 35 | Convert, trim and compress video and audio, video to GIF, screen recorder |

## Privacy by design

- **Everything runs on your device.** Files, text, camera, and microphone input are processed in the browser tab. Heavy work runs in background workers so the page stays responsive.
- **No accounts, ads, analytics, or cookies.** Favorites, recent tools, and settings are kept in your browser only, and Settings can erase them.
- **Two features reach other sites**, and only when you use them: the HTTP client sends the request you write, and the photo metadata tools can open a map link. The site's Privacy page explains the details.

## Languages and offline use

Menus, tool names, descriptions, and pages are available in **24 languages** (English plus 23 translations, including Arabic and Urdu right to left). Tool screens are in English for now.

**Offline use** is off until you turn it on in Settings. Then pages you open are kept on your device and work without a connection, and "Save all" can download every tool in your language.

## Built with

[Next.js](https://nextjs.org) (static export), [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com), and open-source engines such as [PDF.js](https://mozilla.github.io/pdf.js/), [pdf-lib](https://pdf-lib.js.org), [qpdf](https://qpdf.sourceforge.io) (WebAssembly), [Mediabunny](https://mediabunny.dev) (WebCodecs), and [TeX Live](https://tug.org/texlive/) through [busytex](https://github.com/busytex/busytex) (WebAssembly). There is no server: the whole site is static files.

## Development

You need Node.js 22 or later.

```sh
npm install
npm run dev        # development server at http://localhost:3000
npm test           # unit tests
npm run lint
npx tsc --noEmit   # type check
npm run build      # static export to out/
npm run preview    # serves out/ at http://127.0.0.1:3210, including offline support
```

The tool catalog is [`lib/tools.ts`](lib/tools.ts); processing logic is in `lib/` with tests in `tests/`, and the screens are in `app/`. [`CONTRIBUTING.md`](CONTRIBUTING.md) explains how the project is organized and how to add a tool.

## Deploying

`npm run build` writes a static site to `out/`; there is no server. Set `SITE_URL` to the site's address in the host's build settings so the sitemap, `robots.txt`, and page metadata use absolute URLs. On Vercel the production address is detected automatically ([`lib/site.ts`](lib/site.ts)).

Every page is pre-built in every language, so the export is large: about 82,000 files (2.9 GB), including the LaTeX Editor's 214 MB engine. Check your host's limits on file count and upload size. Letting the host build from this repository avoids uploading `out/` yourself.

The same response headers (security headers, no caching for the service worker, long caching for hashed build files) are configured for two kinds of host:

- **Vercel:** [`vercel.json`](vercel.json), which also sets the build command and output folder.
- **Hosts that read a `_headers` file**, such as Cloudflare Pages: [`public/_headers`](public/_headers), copied into `out/` by the build.

## Contributing

Bug reports, tool ideas, translation fixes, and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

Svakit is released under the [MIT License](LICENSE). Bundled libraries keep their own licenses: every build writes `licenses/third-party-notices.txt` to the site, and fonts, word lists, and encoders that aren't npm packages are credited in [`public/licenses/`](public/licenses/).
