"use client";

import { useMemo } from "react";
import { tools } from "@/lib/tools";
import { addRecentFile, copiesOverLimit, copyLimits, parseRecentFiles, thumbSize, type RecentFile } from "@/lib/recent-files";
import { readStored, useStored, writeStored } from "./local-store";

// Recent files (lib/recent-files.ts). The list (names, sizes, small previews) is in localStorage like other settings.
// Copies of the files, kept only when the visitor turns that on, are in IndexedDB because they can be large.

const listKey = "svakit-recent-files";
/** "off" stops recording (on by default). */
export const recordingKey = "svakit-recent-files-setting";
/** "on" keeps copies of the files (off by default). */
export const copiesKey = "svakit-recent-copies";
const database = "svakit-files", store = "files";

const isTool = (slug: string) => tools.some((tool) => tool.slug === slug);
const readList = () => parseRecentFiles(readStored(listKey), isTool);
const writeList = (list: RecentFile[]) => writeStored(listKey, list.length ? JSON.stringify(list) : null);

export function useRecentFiles(): RecentFile[] {
  const raw = useStored(listKey);
  return useMemo(() => parseRecentFiles(raw, isTool), [raw]);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = run(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  } finally { db.close(); }
}

const saveCopy = (id: string, files: File[]) => withStore("readwrite", (s) => s.put(files, id));
const loadCopy = (id: string) => withStore<File[] | undefined>("readonly", (s) => s.get(id));
const deleteCopies = async (ids: string[]) => { for (const id of ids) await withStore("readwrite", (s) => s.delete(id)); };

/** Removes copies no entry points to any more (after a removal that wasn't undone, or entries that fell off the list). */
export async function pruneCopies() {
  try {
    const kept = new Set(readList().filter((item) => item.saved).map((item) => item.id));
    const stored = await withStore("readonly", (s) => s.getAllKeys());
    await deleteCopies(stored.map(String).filter((id) => !kept.has(id)));
  } catch { /* No database yet, or storage is blocked. */ }
}

/** Deletes every copy (the list itself is localStorage, cleared with the other settings). */
export function deleteAllCopies(): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(database);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch { resolve(); }
  });
}

async function preview(file: File): Promise<string | undefined> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return undefined;
  try {
    const bitmap = await createImageBitmap(file);
    const size = thumbSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    return canvas.toDataURL("image/webp", 0.7);
  } catch { return undefined; }
}

/** Remembers files a tool opened (called by useFileIntake). Does nothing when recent files are turned off. */
export async function recordFiles(slug: string, files: File[]) {
  const [first] = files;
  if (!first || readStored(recordingKey) === "off") return;
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  const entry: RecentFile = {
    id: crypto.randomUUID(), slug, name: first.name || "Pasted file", size: first.size, type: first.type, count: files.length,
    totalSize, time: Date.now(), thumb: await preview(first),
  };
  if (readStored(copiesKey) === "on" && totalSize <= copyLimits.maxEntryBytes) {
    try { await saveCopy(entry.id, files); entry.saved = true; } catch { /* Storage full or blocked: keep the entry without a copy. */ }
  }
  let list = addRecentFile(readList(), entry);
  const over = new Set(copiesOverLimit(list));
  if (over.size) list = list.map((item) => over.has(item.id) ? { ...item, saved: false } : item);
  writeList(list);
  void pruneCopies();
}

/** The stored copy of an entry's files, or null when there is none (copies off, or removed by the browser). */
export async function reopenFiles(entry: RecentFile): Promise<File[] | null> {
  if (!entry.saved) return null;
  try {
    const files = await loadCopy(entry.id);
    if (files?.length) return files;
  } catch { /* Fall through. */ }
  writeList(readList().map((item) => item.id === entry.id ? { ...item, saved: false } : item));
  return null;
}

export function removeRecentFile(id: string) { writeList(readList().filter((item) => item.id !== id)); }
export function restoreRecentFiles(list: RecentFile[]) { writeList(list); }
export async function clearRecentFiles() { writeList([]); await deleteAllCopies(); }

export async function setRecording(on: boolean) {
  writeStored(recordingKey, on ? null : "off");
  if (!on) await clearRecentFiles();
}

export async function setKeepCopies(on: boolean) {
  writeStored(copiesKey, on ? "on" : null);
  if (!on) { writeList(readList().map((item) => ({ ...item, saved: false }))); await deleteAllCopies(); }
}

/** Bytes of the stored copies, from the list (the copies themselves are only read when reopened). */
export const copiesSize = (list: RecentFile[]) => list.reduce((sum, item) => sum + (item.saved ? item.totalSize : 0), 0);
