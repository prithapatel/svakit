import type { LocaleCode } from "@/lib/i18n/locales";
import { SectionView, sectionMetadata, sectionSlugs } from "../../section-page";

type Props = { params: Promise<{ locale: string; section: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => sectionSlugs.map((section) => ({ section }));

export async function generateMetadata({ params }: Props) {
  const { locale, section } = await params;
  return sectionMetadata(locale as LocaleCode, section);
}

export default async function LocaleSection({ params }: Props) {
  const { locale, section } = await params;
  return <SectionView locale={locale as LocaleCode} section={section} />;
}
