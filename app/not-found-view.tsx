import type { Metadata } from "next";
import Link from "@/app/locale-link";
import { House } from "lucide-react";
import { ToolFinder } from "./tool-finder";
import { button } from "./ui";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return <section aria-labelledby="not-found-title" className="mx-auto grid max-w-xl gap-4 py-10 text-center">
    <p className="text-sm font-semibold text-muted">404</p>
    <h1 id="not-found-title" className="text-3xl font-extrabold tracking-tight text-balance">This page doesn’t exist</h1>
    <p className="text-muted text-pretty">The link may be old, or the tool may have moved. Search for what you need:</p>
    <div className="text-left"><ToolFinder inline /></div>
    <Link href="/" className={button("secondary", "justify-self-center")}><House aria-hidden="true" />Back to all tools</Link>
  </section>;
}
