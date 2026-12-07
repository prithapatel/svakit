"use client";

import { useSyncExternalStore } from "react";

// Browser storage as a React external store: components read keys with useStored and update when any
// component (or another tab) writes. The static HTML has no storage, so it renders as if nothing is saved.

const listeners = new Set<() => void>();
// Used when the browser blocks storage (some private modes), so settings still work for this visit.
const memory = new Map<string, string | null>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}

export function readStored(key: string): string | null {
  if (memory.has(key)) return memory.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Saves a value (null removes it) and updates every component that reads it. */
export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    memory.delete(key);
  } catch { memory.set(key, value); }
  for (const listener of listeners) listener();
}

/** Removes every key that starts with one of the prefixes. */
export function clearStored(prefixes: readonly string[]) {
  const matches = (key: string) => prefixes.some((prefix) => key.startsWith(prefix));
  try { for (const key of Object.keys(localStorage)) if (matches(key)) localStorage.removeItem(key); } catch { /* Nothing stored. */ }
  for (const key of memory.keys()) if (matches(key)) memory.set(key, null);
  for (const listener of listeners) listener();
}

/** The stored string for a key, or null when nothing is saved (and always null in the static HTML). */
export function useStored(key: string): string | null {
  return useSyncExternalStore(subscribe, () => readStored(key), () => null);
}

const never = () => () => {};
/**
 * False in the static HTML and while the page hydrates, true once stored values are readable. A control that shows
 * a saved choice (a switch, the theme buttons) keeps its space but stays hidden until then, instead of showing the
 * default and then flipping to the saved value.
 */
export function useStorageReady(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
