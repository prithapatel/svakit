"use client";

import { readStored, writeStored } from "./local-store";

// Offline use is off until the visitor turns it on in Settings. When on, a service worker (public/sw.js) keeps
// pages as they load; turning it off removes the worker and everything it saved.

export const offlineEnabled = () => readStored("svakit-offline") === "on";

let starting: Promise<ServiceWorker | null> | null = null;

/**
 * Registers the offline worker (once per page; every caller shares the same registration) and resolves with it
 * when it is active, or null where offline use can't run (development, or no service worker support).
 */
export function startOffline(): Promise<ServiceWorker | null> {
  starting ??= process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) ? Promise.resolve(null)
    : navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => registration.active)
      .catch(() => null);
  return starting;
}

/** Removes the offline worker and its saved copy of the site. */
export async function stopOffline() {
  starting = null;
  if (!("serviceWorker" in navigator)) return;
  for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
  if (typeof caches === "undefined") return; // Only secure pages have Cache Storage.
  for (const key of await caches.keys()) if (key.startsWith("svakit-cache-")) await caches.delete(key);
}

export async function setOffline(on: boolean) {
  writeStored("svakit-offline", on ? "on" : null);
  if (on) return startOffline();
  await stopOffline();
  return null;
}
