"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { applyStyle, fancyStyles, stylePresets } from "@/lib/text/unicode-styles";
import { Panel, PanelHeader, subtle } from "../ui";
import { CopyButton } from "./common";

export function FancyTextTool({ tool }: { tool: Tool }) {
  const [text, setText] = useState("Hello world");
  const ids = stylePresets[tool.slug];
  const styles = ids ? ids.map((id) => fancyStyles.find((style) => style.id === id)!) : fancyStyles;
  const value = text || "Type something";

  return <div className="grid gap-3">
    <Panel>
      <PanelHeader as="div" title={<label htmlFor="fancy-input">Your text</label>}>
        <CopyButton text={text || null} label="Copy plain" />
      </PanelHeader>
      <div className="p-4">
        <textarea id="fancy-input" rows={2} value={text} onChange={(event) => setText(event.target.value)} placeholder="Type something" className="w-full resize-y text-lg" />
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={`${styles.length} ${styles.length === 1 ? "style" : "styles"}`} />
      <ul className="divide-y divide-line">
        {styles.map((style) => {
          const styled = applyStyle(value, style.id);
          return <li key={style.id} className="flex items-center gap-3 px-4 py-3">
            <div className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-xs font-semibold text-muted">{style.name}</span>
              {/* Screen readers spell out many of these characters, so they hear the plain text instead. */}
              <span aria-hidden="true" className="text-xl leading-snug break-words whitespace-pre-wrap">{styled}</span>
              <span className="sr-only">{value}</span>
            </div>
            <CopyButton text={text ? applyStyle(text, style.id) : null} ariaLabel={`Copy ${style.name}`} />
          </li>;
        })}
      </ul>
    </Panel>
    <p className={subtle + " flex gap-2 px-1"}><Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />These are Unicode symbols that look like letters, so they paste anywhere plain text goes. Screen readers may read them letter by letter or skip them, and search won’t find them, so keep important words plain.</p>
  </div>;
}
