import type { LocaleCode } from "@/lib/i18n/locales";
import { HomePage, homeMetadata } from "../home-page";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  return homeMetadata((await params).locale as LocaleCode);
}

export default async function LocaleHome({ params }: Props) {
  return <HomePage locale={(await params).locale as LocaleCode} />;
}
