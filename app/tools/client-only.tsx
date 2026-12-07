"use client";

import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

const subscribe = () => () => {};

/**
 * Renders children only in the browser. For tools whose first render depends on the clock,
 * random values, or the URL: the pre-built HTML shows a placeholder, so hydration always matches.
 */
export function ClientOnly({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  if (mounted) return children;
  return <div className="grid min-h-48 place-items-center rounded-2xl border border-line bg-surface text-sm text-muted">
    <span className="inline-flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Loading…</span>
  </div>;
}
