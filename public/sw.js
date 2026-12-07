/* global importScripts */
importScripts("/cache-manifest.js");

// Light offline (off until turned on in Settings; turning it off unregisters this worker and clears the cache):
// - Nothing is downloaded just for offline use. Every page, tool, and engine file the visitor opens is kept
//   as it loads, so it works offline next time. The first page, loaded before this worker took over, is
//   handed over by the page ("remember") and comes from the browser's HTTP cache.
// - Settings can ask for every page of one language ("cache-all"), with progress messages back to the page.
const prefix = "svakit-cache-";
const name = prefix + self.SVAKIT_OFFLINE.version;

self.addEventListener("install", () => { void self.skipWaiting(); });

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== name).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

const list = async (locale) => (await fetch("/offline/" + locale + ".json", { cache: "no-cache" })).json();
const notify = (source, message) => source?.postMessage({ offline: true, ...message });

self.addEventListener("message", (event) => {
  const { type, locale } = event.data ?? {};
  if (type === "remember" && Array.isArray(event.data.urls)) {
    event.waitUntil((async () => {
      const cache = await caches.open(name);
      for (const raw of event.data.urls.slice(0, 300)) {
        const address = new URL(raw, self.location.origin);
        if (address.origin !== self.location.origin || !keep(address)) continue;
        address.search = "";
        if (await cache.match(address.href)) continue;
        try { await cache.add(address.href); } catch { /* Skipped; it will be kept the next time it loads. */ }
      }
    })());
    return;
  }
  if (!self.SVAKIT_OFFLINE.locales.includes(locale)) return;
  if (type === "offline-status") {
    event.waitUntil((async () => {
      try {
        const { urls, stored, sent } = await list(locale);
        const cache = await caches.open(name);
        let saved = 0;
        for (const url of urls) if (await cache.match(url)) saved++;
        notify(event.source, { type: "status", locale, saved, total: urls.length, stored, sent });
      } catch { notify(event.source, { type: "status", locale, error: true }); }
    })());
  }
  if (type === "cache-all") {
    event.waitUntil((async () => {
      try {
        const { urls } = await list(locale);
        const cache = await caches.open(name);
        const missing = [];
        for (const url of urls) if (!(await cache.match(url))) missing.push(url);
        // Small batches keep memory and connection use low on phones.
        for (let index = 0; index < missing.length; index += 40) {
          await cache.addAll(missing.slice(index, index + 40));
          notify(event.source, { type: "progress", locale, done: urls.length - missing.length + Math.min(missing.length, index + 40), total: urls.length });
        }
        notify(event.source, { type: "done", locale, total: urls.length });
      } catch { notify(event.source, { type: "failed", locale }); }
    })());
  }
});

// Files that are worth keeping for offline use; the offline lists and the worker itself always come fresh.
const keep = (url) => !url.pathname.startsWith("/offline/") && url.pathname !== "/sw.js" && url.pathname !== "/cache-manifest.js";

const offlinePage = () => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline | Svakit</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f5f7f3;color:#14241f;color-scheme:light dark}@media(prefers-color-scheme:dark){body{background:#0e1613;color:#eef3ee}}main{max-width:30rem;padding:1.5rem;text-align:center}a{color:inherit;font-weight:600}</style></head>
<body><main><h1>You’re offline</h1><p>This page hasn’t been saved on this device yet. Pages you’ve opened before still work, and Settings can save every tool for offline use next time you’re online.</p><p><a href="/">Go to the home page</a></p></main></body></html>`, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });

self.addEventListener("fetch", (event) => {
  const { method, url } = event.request;
  const address = new URL(url);
  if ((method !== "GET" && method !== "HEAD") || address.origin !== self.location.origin) return;
  // Pages and their navigation data change with every deploy, so they come from the network while online (an old
  // copy could point at build files that no longer exist). Build files under /_next/static/ are named by their
  // content and never change, so a saved copy is served straight away.
  const changes = !address.pathname.startsWith("/_next/static/");
  event.respondWith((async () => {
    const cache = await caches.open(name);
    const saved = async () => {
      const hit = await cache.match(url, { ignoreSearch: true });
      return hit && (method === "HEAD" ? new Response(null, { status: hit.status, headers: hit.headers }) : hit);
    };
    if (!changes) { const hit = await saved(); if (hit) return hit; }
    try {
      const response = await fetch(event.request);
      // Save what the visitor uses, keyed without the query, so the same page works offline next time.
      if (method === "GET" && response.ok && response.type === "basic" && keep(address)) {
        const key = new URL(address); key.search = "";
        event.waitUntil(cache.put(key.href, response.clone()));
      }
      return response;
    } catch (error) {
      const hit = await saved();
      if (hit) return hit;
      // Pages are saved as /tools/x/; a typed or bookmarked /tools/x would otherwise fail offline.
      if (event.request.mode === "navigate" && !address.pathname.endsWith("/") && !/\.\w+$/.test(address.pathname)) {
        const slashed = new URL(address); slashed.pathname += "/";
        if (await cache.match(slashed.href, { ignoreSearch: true })) return Response.redirect(slashed.href, 301);
      }
      if (event.request.mode === "navigate") return offlinePage();
      throw error;
    }
  })());
});
