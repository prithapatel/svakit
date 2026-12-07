import type { QpdfResult, QpdfRunner } from "./pdf-security";

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (result: QpdfResult) => void>();

function start() {
  if (worker) return worker;
  worker = new Worker("/pdf-renderer/qpdf/qpdf-worker.js");
  worker.onmessage = ({ data }: MessageEvent<QpdfResult & { id: number }>) => {
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  worker.onerror = () => {
    for (const resolve of pending.values()) resolve({ code: -1, stdout: "", stderr: "The PDF engine could not start.", outputs: {} });
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** Runs qpdf in a background worker. Input bytes are copied, so callers keep their buffers. */
export const runQpdf: QpdfRunner = (args, files, outputs) => new Promise((resolve) => {
  const id = nextId++;
  pending.set(id, resolve);
  const copies = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, bytes.slice()]));
  start().postMessage({ id, args, files: copies, outputs }, Object.values(copies).map((bytes) => bytes.buffer));
});
