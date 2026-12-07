"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";

export type PrintFrameHandle = { print: (fileName: string) => void };

/**
 * A script-free preview of a printable document, scaled down to fit its box. `print` opens the browser’s
 * print dialog for just this document, named after the file so “Save as PDF” suggests a sensible name.
 */
export const PrintFrame = forwardRef<PrintFrameHandle, { html: string; title: string; className?: string }>(function PrintFrame({ html, title, className }, ref) {
  const frame = useRef<HTMLIFrameElement>(null);
  const fit = useCallback(() => {
    const element = frame.current, root = element?.contentDocument?.documentElement;
    if (!element || !root) return;
    root.style.zoom = "1";
    // Centered pages that are wider than the frame overflow to the left too, which scrollWidth misses, so measure the pages.
    const pages = [...root.querySelectorAll<HTMLElement>("section, body > *")].map((element) => element.offsetWidth + 32);
    const natural = Math.max(root.scrollWidth, ...pages);
    // The document's own width excludes its vertical scrollbar, so the page never needs a sideways scroll.
    const available = Math.min(element.clientWidth, root.clientWidth || element.clientWidth);
    root.style.zoom = String(Math.min(1, available / Math.max(1, natural)));
  }, []);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fit]);
  useImperativeHandle(ref, () => ({
    print: (fileName: string) => {
      const view = frame.current?.contentWindow;
      if (!view) return;
      const previous = document.title;
      document.title = fileName;
      // Print events fire on the window being printed (the frame's), not on this page's window.
      view.addEventListener("afterprint", () => { document.title = previous; }, { once: true });
      view.focus();
      view.print();
    },
  }), []);
  return <iframe ref={frame} title={title} sandbox="allow-same-origin allow-modals" srcDoc={html} onLoad={fit} className={className} />;
});

/** Print rules shared by converted documents: exact colors and no zoom when printing. */
export const printBasics = "html{-webkit-print-color-adjust:exact;print-color-adjust:exact}@media print{html{zoom:1!important}}";
