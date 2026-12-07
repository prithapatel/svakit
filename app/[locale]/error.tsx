"use client";

import { useEffect } from "react";
import Link from "@/app/locale-link";
import { RotateCcw } from "lucide-react";
import { button } from "@/app/ui";

// Catches unexpected errors inside the app shell so the sidebar and navigation keep working.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <section role="alert" className="mx-auto grid max-w-xl gap-4 py-10 text-center">
    <h1 className="text-3xl font-extrabold tracking-tight">Something went wrong</h1>
    <p className="text-muted text-pretty">This page hit an unexpected problem. Your files never left this device. Try again, or go back to all tools.</p>
    <div className="flex flex-wrap justify-center gap-2">
      <button type="button" className={button("primary")} onClick={() => retry()}><RotateCcw aria-hidden="true" />Try again</button>
      <Link href="/" className={button("secondary")}>All tools</Link>
    </div>
  </section>;
}
