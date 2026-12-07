import { ChevronDown } from "lucide-react";
import { format } from "@/lib/i18n/en";
import { locales } from "@/lib/i18n/locales";
import type { getMessages } from "@/lib/i18n/messages";

type Ui = Awaited<ReturnType<typeof getMessages>>["ui"];

// Each answer is checked against what the code does (like the Privacy page). Keep them in step with it.
export const faqTopics = ["Free", "Upload", "Account", "Offline", "Browsers", "Size", "English", "Clear", "Install", "Contact"] as const;
export type FaqTopic = (typeof faqTopics)[number];

const question = (ui: Ui, topic: FaqTopic) => ui[`faq${topic}Q` as keyof Ui];
// {count} is the number of translations (English not included).
const answer = (ui: Ui, topic: FaqTopic) => format(ui[`faq${topic}A` as keyof Ui], { count: locales.length });

/** Questions that open to show their answer (native details: works with the keyboard and without JavaScript). */
export function FaqList({ ui, topics = faqTopics }: { ui: Ui; topics?: readonly FaqTopic[] }) {
  return <div className="divide-y divide-line overflow-clip rounded-2xl border border-line bg-surface">
    {topics.map((topic) => <details key={topic} className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-semibold hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        {question(ui, topic)}
        <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <p className="max-w-prose px-5 pb-4 text-[0.95rem] leading-relaxed text-ink/90">{answer(ui, topic)}</p>
    </details>)}
  </div>;
}

/** FAQPage structured data. Search engines read it; Google shows FAQ rich results only for some sites, so the content is what matters. */
export function FaqStructuredData({ ui }: { ui: Ui }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqTopics.map((topic) => ({ "@type": "Question", name: question(ui, topic), acceptedAnswer: { "@type": "Answer", text: answer(ui, topic) } })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
