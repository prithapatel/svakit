import type { LocaleCode } from "@/lib/i18n/locales";
import { ToolPageView, toolMetadata, toolSlugs } from "../../../tool-page";

type Props = { params: Promise<{ locale: string; slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => toolSlugs.map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const { locale, slug } = await params;
  return toolMetadata(locale as LocaleCode, slug);
}

export default async function LocaleTool({ params }: Props) {
  const { locale, slug } = await params;
  return <ToolPageView locale={locale as LocaleCode} slug={slug} />;
}
