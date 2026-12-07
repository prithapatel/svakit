import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { relatedTools, toolPath, tools } from "@/lib/tools";
import type { Locale } from "@/lib/i18n/locales";
import { getMessages, localizedTool, toolText } from "@/lib/i18n/messages";
import { alternates } from "./root";
import { ToolWorkspace } from "./tools/workspace";
import { ToolCards } from "./views";

export const toolSlugs = tools.map(({ slug }) => slug);

export async function toolMetadata(locale: Locale, slug: string): Promise<Metadata> {
  const tool = tools.find((item) => item.slug === slug);
  if (!tool) return {};
  const messages = await getMessages(locale);
  const text = toolText(tool, messages);
  return { title: text.name, description: text.description + " " + messages.ui.toolMetaSuffix, alternates: alternates(locale, toolPath(tool.slug)) };
}

export async function ToolPageView({ locale, slug }: { locale: Locale; slug: string }) {
  const tool = tools.find((item) => item.slug === slug);
  if (!tool) notFound();
  const messages = await getMessages(locale);
  const related = relatedTools(tool).map((item) => localizedTool(item, messages));
  return <>
    {/* The tool screen stays in English; only its heading is translated. */}
    <ToolWorkspace key={slug} tool={tool} heading={toolText(tool, messages)} />
    {related.length > 0 && <nav aria-labelledby="related-title" className="mt-10 border-t border-line pt-6">
      <h2 id="related-title" className="mb-3 text-lg font-bold">{messages.ui.relatedTools}</h2>
      <ToolCards items={related} />
    </nav>}
  </>;
}
