"use client";

import type { LatexProject } from "@/lib/latex";

// LaTeX Editor projects, kept in this browser (IndexedDB, because projects can hold images and other binary files).
// "Erase all local data" deletes the whole database (shell.tsx).

export const latexDatabase = "svakit-latex";
const store = "projects";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(latexDatabase, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (projects: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  } finally { db.close(); }
}

export const saveProject = (project: LatexProject) => run("readwrite", (s) => s.put(project));
export const loadProject = (id: string) => run<LatexProject | undefined>("readonly", (s) => s.get(id));
export const deleteProject = (id: string) => run("readwrite", (s) => s.delete(id));
/** Every project, newest first. */
export async function listProjects(): Promise<LatexProject[]> {
  const all = await run<LatexProject[]>("readonly", (s) => s.getAll());
  return all.sort((a, b) => b.updated - a.updated);
}

export function deleteLatexProjects(): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(latexDatabase);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch { resolve(); }
  });
}
