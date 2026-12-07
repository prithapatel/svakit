/** Checks a translation against the English source: same keys, same placeholders, nothing empty. */
type Source = { ui: Record<string, string>; categories: Record<string, { name: string; description: string }>; tools: Record<string, readonly [string, string] | string[]> };

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(",");

export function validateMessages(source: Source, target: unknown): string[] {
  const problems: string[] = [];
  const t = target as Partial<Source>;
  const text = (where: string, english: string, value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return problems.push(where + ": missing");
    if (placeholders(english) !== placeholders(value)) problems.push(where + ": placeholders " + placeholders(value) + " should be " + placeholders(english));
    if (/[<>]/.test(value) && !/[<>]/.test(english)) problems.push(where + ": contains < or >");
  };
  for (const [key, english] of Object.entries(source.ui)) text("ui." + key, english, t.ui?.[key]);
  for (const key of Object.keys(t.ui ?? {})) if (!(key in source.ui)) problems.push("ui." + key + ": not in the source");
  for (const [key, english] of Object.entries(source.categories)) {
    text("categories." + key + ".name", english.name, t.categories?.[key]?.name);
    text("categories." + key + ".description", english.description, t.categories?.[key]?.description);
  }
  for (const [slug, [name, description]] of Object.entries(source.tools)) {
    const entry = t.tools?.[slug];
    if (!Array.isArray(entry) || entry.length !== 2) { problems.push("tools." + slug + ": should be [name, description]"); continue; }
    text("tools." + slug + "[0]", name, entry[0]);
    text("tools." + slug + "[1]", description, entry[1]);
  }
  for (const slug of Object.keys(t.tools ?? {})) if (!(slug in source.tools)) problems.push("tools." + slug + ": not in the source");
  return problems;
}
