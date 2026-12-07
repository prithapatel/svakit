import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tools } from "../lib/tools.ts";
import { categoryText, format, ui } from "../lib/i18n/en.ts";
import { locales, localizePath, splitLocale } from "../lib/i18n/locales.ts";
import { validateMessages } from "../lib/i18n/validate.ts";

const source = { ui, categories: categoryText, tools: Object.fromEntries(tools.map((tool) => [tool.slug, [tool.name, tool.description]])) };

test("every language has a complete translation", () => {
  assert.equal(locales.length, 23);
  for (const { code } of locales) {
    const messages = JSON.parse(readFileSync(new URL(`../lib/i18n/messages/${code}.json`, import.meta.url), "utf8"));
    assert.deepEqual(validateMessages(source, messages), [], code);
    // A real translation, not English copied over.
    const same = Object.entries(messages.tools as Record<string, string[]>).filter(([slug, [, description]]) => description === source.tools[slug][1]).length;
    assert.ok(same < 10, `${code}: ${same} descriptions are still English`);
  }
});

test("the validator catches missing keys and broken placeholders", () => {
  const broken = structuredClone(source) as { ui: Record<string, string>; tools: Record<string, string[]> };
  broken.ui.homeSubtitle = "tools";
  delete broken.ui.home;
  broken.tools["json-formatter"] = ["x"];
  const problems = validateMessages(source, broken);
  assert.ok(problems.some((p) => p.startsWith("ui.homeSubtitle: placeholders")));
  assert.ok(problems.includes("ui.home: missing"));
  assert.ok(problems.includes("tools.json-formatter: should be [name, description]"));
});

test("language paths", () => {
  assert.equal(localizePath("en", "/tools/x/"), "/tools/x/");
  assert.equal(localizePath("fr", "/tools/x/"), "/fr/tools/x/");
  assert.equal(localizePath("fr", "/"), "/fr/");
  assert.equal(localizePath("fr", "/tools/regex-tester/?pattern=a"), "/fr/tools/regex-tester/?pattern=a");
  assert.equal(localizePath("fr", "/licenses/lame-LGPL-2.0.txt"), "/licenses/lame-LGPL-2.0.txt", "files are shared");
  assert.equal(localizePath("fr", "/de/tools/x/"), "/de/tools/x/", "already localized");
  assert.equal(localizePath("fr", "https://example.com/"), "https://example.com/");
  assert.deepEqual(splitLocale("/ja/tools/x/"), { locale: "ja", path: "/tools/x/" });
  assert.deepEqual(splitLocale("/ja"), { locale: "ja", path: "/" });
  assert.deepEqual(splitLocale("/tools/x/"), { locale: "en", path: "/tools/x/" });
  assert.deepEqual(splitLocale("/data/"), { locale: "en", path: "/data/" }, "a category isn't a language");
  assert.equal(format("{count} tools", { count: 3 }), "3 tools");
});
