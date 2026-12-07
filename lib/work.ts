import type { Jobs } from "./work.worker.ts";

/**
 * Runs one heavy job (see lib/work.worker.ts) in its own worker and resolves with its result.
 * `transfer` moves input buffers instead of copying them (the caller must not use them afterwards).
 * Aborting the signal ends the worker at once and rejects with an AbortError.
 */
export function runInWorker<J extends keyof Jobs>(job: J, args: Parameters<Jobs[J]>, { transfer = [], signal }: { transfer?: Transferable[]; signal?: AbortSignal } = {}): Promise<ReturnType<Jobs[J]>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const worker = new Worker(new URL("./work.worker.ts", import.meta.url), { type: "module" });
    const end = () => { worker.terminate(); signal?.removeEventListener("abort", abort); };
    const abort = () => { end(); reject(signal!.reason); };
    signal?.addEventListener("abort", abort);
    worker.onmessage = ({ data }: MessageEvent<{ result?: ReturnType<Jobs[J]>; error?: string }>) => {
      end();
      if (data.error !== undefined) reject(new Error(data.error)); else resolve(data.result!);
    };
    worker.onerror = (event) => { event.preventDefault(); end(); reject(new Error("This browser could not finish the job.")); };
    worker.postMessage({ job, args }, { transfer });
  });
}
