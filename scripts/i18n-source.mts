// Writes the English source strings to one JSON file for translators: node scripts/i18n-source.mts <out.json>
import { writeFileSync } from "node:fs";
import { tools, toolCategories } from "../lib/tools.ts";
import { categoryText, ui } from "../lib/i18n/en.ts";

const missing = toolCategories.filter((category) => !(category in categoryText));
if (missing.length) throw new Error("No category text for " + missing.join(", "));
const source = { ui, categories: categoryText, tools: Object.fromEntries(tools.map((tool) => [tool.slug, [tool.name, tool.description]])) };
writeFileSync(process.argv[2], JSON.stringify(source, null, 1));
console.log(Object.keys(source.tools).length, "tools,", Object.keys(ui).length, "ui strings");
