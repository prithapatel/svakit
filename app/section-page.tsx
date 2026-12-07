import type { Metadata } from "next";
import { categoryPath, toolCategories, toolInCategory, tools, type ToolCategory } from "@/lib/tools";
import type { Locale } from "@/lib/i18n/locales";
import { format } from "@/lib/i18n/en";
import { getMessages, localizedTool } from "@/lib/i18n/messages";
import { alternates } from "./root";
import Link from "./locale-link";
import { GitHubIcon, XIcon } from "./brand-icons";
import { projectLinks } from "@/lib/site";
import { Database, EyeOff, Globe, HardDrive } from "lucide-react";
import { FaqList, FaqStructuredData } from "./faq";
import { OnThisPage } from "./on-this-page";
import { CategoryHeading, CategoryTools, SavedTools, Settings } from "./views";

// Category pages and the favorites, recent, settings, and privacy pages, in any language.

const pages = ["favorites", "recent", "settings", "privacy", "faq"] as const;
type Page = (typeof pages)[number];
const categoryOf = (section: string) => toolCategories.find((category) => categoryPath(category) === "/" + section + "/");

export const sectionSlugs = [...toolCategories.map((category) => categoryPath(category).slice(1, -1)), ...pages];

export async function sectionMetadata(locale: Locale, section: string): Promise<Metadata> {
  const { ui, categories } = await getMessages(locale);
  const category = categoryOf(section);
  const titles: Record<Page, string> = { favorites: ui.favorites, recent: ui.recentTitle, settings: ui.settings, privacy: ui.privacy, faq: ui.faqTitle };
  return {
    title: category ? format(ui.categoryTitle, { category: categories[category].name }) : titles[section as Page],
    description: category ? categories[category].description : section === "faq" ? ui.faqIntro : undefined,
    alternates: alternates(locale, "/" + section + "/"),
    // Personal pages have nothing for search engines.
    ...(section === "favorites" || section === "recent" ? { robots: { index: false } } : {}),
  };
}

export async function SectionView({ locale, section }: { locale: Locale; section: string }) {
  const messages = await getMessages(locale);
  const { ui } = messages;
  const category: ToolCategory | undefined = categoryOf(section);
  if (category) {
    const members = tools.filter((tool) => toolInCategory(tool, category)).map((tool) => localizedTool(tool, messages));
    return <>
      <CategoryHeading category={category} count={members.length} level="h1" />
      <CategoryTools category={category} items={members} />
    </>;
  }
  const page = section as Page;
  const titles: Record<Page, string> = { favorites: ui.favorites, recent: ui.recentTitle, settings: ui.settings, privacy: ui.privacy, faq: ui.faqTitle };
  return <>
    <h1 className="mb-5 text-3xl font-extrabold tracking-tight">{titles[page]}</h1>
    {(page === "favorites" || page === "recent") && <SavedTools mode={page} />}
    {page === "settings" && <>
      {locale !== "en" && <p lang={locale} className="mb-4 max-w-xl text-sm text-muted">{ui.settingsInEnglish}</p>}
      <div lang="en" dir="ltr"><Settings /></div>
    </>}
    {page === "faq" && <div className="grid max-w-3xl gap-6">
      <p className="text-sm text-muted">{ui.faqIntro}</p>
      <FaqList ui={ui} />
      <FaqStructuredData ui={ui} />
    </div>}
    {page === "privacy" && <Privacy ui={ui} toolName={(slug) => localizedTool(tools.find((tool) => tool.slug === slug)!, messages).name} />}
  </>;
}

/** What the site does with your data, in plain words. Keep it in step with the code: storage keys, offline cache, network requests. */
function Privacy({ ui, toolName }: { ui: Awaited<ReturnType<typeof getMessages>>["ui"]; toolName: (slug: string) => string }) {
  const list = "grid list-disc gap-1.5 ps-5 marker:text-muted";
  const sections: { id: string; title: string; body: React.ReactNode }[] = [
    { id: "files", title: ui.privacyFilesTitle, body: <><p>{ui.privacyLocal}</p><p>{ui.privacyWorkers}</p></> },
    { id: "online", title: ui.privacyNetworkTitle, body: <><p>{ui.privacyNetwork}</p>
      <ul className={list}><li>{format(ui.privacyNetworkRequest, { tool: toolName("http-client") })}</li><li>{ui.privacyNetworkMap}</li></ul>
      <p>{ui.privacyNetworkContent}</p></> },
    { id: "content", title: ui.privacyContentTitle, body: <p>{ui.privacyContent}</p> },
    { id: "storage", title: ui.privacyStoredTitle, body: <><p>{ui.privacyStorage}</p>
      <ul className={list}><li>{ui.privacyItemPrefs}</li><li>{ui.privacyItemTools}</li><li>{ui.privacyItemFiles}</li><li>{ui.privacyItemDrafts}</li></ul></> },
    { id: "offline", title: ui.privacyOfflineTitle, body: <p>{ui.privacyOffline}</p> },
    { id: "erase", title: ui.privacyEraseTitle, body: <><p>{ui.privacyErase}</p>
      <Link href="/settings/" className="inline-flex min-h-10 w-fit items-center font-semibold text-brand dark:text-accent">{ui.settings}</Link></> },
    { id: "tracking", title: ui.privacyTrackingTitle, body: <><p>{ui.privacyTracking}</p><p>{ui.privacyHost}</p></> },
    { id: "limits", title: ui.privacyLimitsTitle, body: <><p>{ui.privacyLimits}</p>
      <ul className={list}><li>{ui.privacyLimitMemory}</li><li>{ui.privacyLimitHeic}</li>
        <li>{format(ui.privacyLimitLocked, { tool: toolName("pdf-unlock") })}</li><li>{ui.privacyLimitScanned}</li></ul></> },
    { id: "contact", title: ui.privacyContactTitle, body: <><p>{ui.privacyContact}</p>
      <div className="flex gap-2">
        <a className={iconLink} href={projectLinks.github} target="_blank" rel="noopener noreferrer" aria-label="Svakit on GitHub" title="Svakit on GitHub"><GitHubIcon className="size-[1.15rem]" /></a>
        <a className={iconLink} href={projectLinks.x} target="_blank" rel="noopener noreferrer" aria-label="Svakit on X" title="Svakit on X"><XIcon className="size-[1.15rem]" /></a>
      </div></> },
  ];
  // The four questions people come with, as a summary that also jumps to the details (a layered notice).
  const keyPoints: [id: string, Icon: typeof HardDrive][] = [["files", HardDrive], ["online", Globe], ["storage", Database], ["tracking", EyeOff]];
  const titles = Object.fromEntries(sections.map(({ id, title }) => [id, title]));
  // When the content area has room beside the 768px reading column, a table of contents fills it and replaces the summary links.
  return <div className="@container">
    <div className="grid gap-8 @5xl:grid-cols-[minmax(0,48rem)_13rem] @5xl:gap-12">
      <OnThisPage label={ui.onThisPage} items={sections.map(({ id, title }) => ({ id, title }))} className="sticky top-6 col-start-2 row-start-1 hidden self-start @5xl:block" />
      <div className="grid max-w-3xl gap-8">
        <p className="text-sm text-muted">{ui.privacyIntro}</p>
        <ul className="grid gap-2.5 sm:grid-cols-2 @5xl:hidden">{keyPoints.map(([id, Icon]) => <li key={id}>
          <a href={"#" + id} className="flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 font-semibold no-underline hover:border-line-strong hover:bg-surface-2">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-brand dark:text-accent"><Icon className="size-[1.1rem]" /></span>{titles[id]}
          </a>
        </li>)}</ul>
        <div className="grid gap-7">{sections.map(({ id, title, body }) => <section key={id} id={id} aria-labelledby={id + "-title"} className="scroll-mt-20 border-t border-line pt-6">
          <h2 id={id + "-title"} className="text-lg font-bold">{title}</h2>
          <div className="mt-2 grid max-w-prose gap-3 text-[0.95rem] leading-relaxed text-ink/90">{body}</div>
        </section>)}</div>
      </div>
    </div>
  </div>;
}

const iconLink = "grid size-10 place-items-center rounded-lg border border-line-strong text-muted hover:bg-surface-2 hover:text-ink";

/** Builds the page module for one fixed English section (app/(en)/<section>/page.tsx). */
export function englishSection(section: string) {
  return {
    generateMetadata: () => sectionMetadata("en", section),
    Page: () => <SectionView locale="en" section={section} />,
  };
}
