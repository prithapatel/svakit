/// <reference lib="webworker" />
import { decodeGif, encodeGif } from "./gif.ts";
import { cutoutPipeline, developPipeline, effectPipeline } from "./pixel-jobs.ts";

/**
 * Heavy whole-file work, off the main thread so the page stays responsive (and its progress spinner keeps turning).
 * Started through runInWorker (lib/work.ts); one job per worker, so a job can be cancelled by ending its worker.
 */
const jobs = { encodeGif, decodeGif, effect: effectPipeline, develop: developPipeline, cutout: cutoutPipeline };
export type Jobs = typeof jobs;

/** The buffers inside a result, moved back to the page instead of copied. */
function buffersOf(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) { if (value.buffer instanceof ArrayBuffer) found.add(value.buffer); }
  else if (Array.isArray(value)) for (const item of value) buffersOf(item, found);
  else if (value && typeof value === "object") for (const item of Object.values(value)) buffersOf(item, found);
  return found;
}

self.onmessage = ({ data }: MessageEvent<{ job: keyof Jobs; args: unknown[] }>) => {
  try {
    const result = (jobs[data.job] as (...args: unknown[]) => unknown)(...data.args);
    self.postMessage({ result }, { transfer: [...buffersOf(result)] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
