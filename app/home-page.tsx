import type { Metadata } from "next";
import { toolCategories, toolInCategory, tools } from "@/lib/tools";
import type { Locale } from "@/lib/i18n/locales";
import { format } from "@/lib/i18n/en";
import { getMessages, localizedTool } from "@/lib/i18n/messages";
import { alternates } from "./root";
import { ArrowRight } from "lucide-react";
import Link from "./locale-link";
import { FaqList } from "./faq";
import { ToolFinder } from "./tool-finder";
import { Catalog, OpenFile, QuickAccess, RecentFileChips } from "./views";

const perCategoryOnHome = 9;

export function homeMetadata(locale: Locale): Metadata {
  return { alternates: alternates(locale, "/") };
}

export async function HomePage({ locale }: { locale: Locale }) {
  const messages = await getMessages(locale);
  const { ui } = messages;
  const sections = toolCategories.map((category) => {
    const members = tools.filter((tool) => toolInCategory(tool, category));
    return { category, count: members.length, items: members.slice(0, perCategoryOnHome).map((tool) => localizedTool(tool, messages)) };
  });
  return <>
    <section aria-labelledby="home-title" className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col justify-center gap-4 rounded-3xl border border-line bg-surface p-5 sm:p-7">
        <div>
          <h1 id="home-title" className="text-[2rem] leading-[1.05] font-extrabold tracking-[-0.045em] text-balance sm:text-[2.6rem]">
            {ui.homeTitle}<span className="text-[#4c8a45] dark:text-accent">.</span>
          </h1>
          <p className="mt-2 text-[1rem] text-muted text-pretty">{format(ui.homeSubtitle, { count: tools.length })}</p>
        </div>
        <ToolFinder inline />
      </div>
      <OpenFile />
    </section>
    <QuickAccess />
    <RecentFileChips />
    <Catalog sections={sections} />
    <section aria-labelledby="home-faq" className="mt-12 max-w-3xl">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <h2 id="home-faq" className="text-xl font-bold tracking-tight">{ui.commonQuestions}</h2>
        <Link href="/faq/" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand dark:text-accent">{ui.allQuestions}<ArrowRight className="size-4 rtl:-scale-x-100" aria-hidden="true" /></Link>
      </div>
      <FaqList ui={ui} topics={["Free", "Upload", "Account", "Offline"]} />
    </section>
  </>;
}
