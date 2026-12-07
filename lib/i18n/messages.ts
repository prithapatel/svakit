import { tools, type Tool, type ToolCategory } from "@/lib/tools";
import { categoryText, ui, type CategoryText, type UiStrings } from "./en";
import type { Locale } from "./locales";

export type Messages = { ui: UiStrings; categories: CategoryText; tools: Record<string, readonly string[]> };

const english: Messages = { ui, categories: categoryText, tools: Object.fromEntries(tools.map((tool) => [tool.slug, [tool.name, tool.description] as const])) };

// Server only: every translation is read at build time. Client components load one language with `loadMessages` (app/i18n.tsx).
const cache = new Map<Locale, Messages>([["en", english]]);

export async function getMessages(locale: Locale): Promise<Messages> {
  const hit = cache.get(locale);
  if (hit) return hit;
  const loaded = (await import(`./messages/${locale}.json`)).default as Messages;
  cache.set(locale, loaded);
  return loaded;
}

/** The tool's name and description in the page language, with its category name. */
export function toolText(tool: Tool, messages: Messages) {
  const [name, description] = messages.tools[tool.slug] ?? [tool.name, tool.description];
  return { name, description, category: messages.categories[tool.category as ToolCategory].name };
}

/** A copy of the tool with translated text, for cards and lists. Tool screens keep the English object. */
export function localizedTool<T extends Tool>(tool: T, messages: Messages): T {
  const [name, description] = messages.tools[tool.slug] ?? [tool.name, tool.description];
  return { ...tool, name, description };
}
