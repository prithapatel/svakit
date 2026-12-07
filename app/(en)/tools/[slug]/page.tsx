import { ToolPageView, toolMetadata, toolSlugs } from "../../../tool-page";

// Static export: only the generated paths exist; anything else is a 404 (static exports guide).
export const dynamicParams = false;
export const generateStaticParams = () => toolSlugs.map((slug) => ({ slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return toolMetadata("en", (await params).slug);
}

export default async function ToolPage({ params }: { params: Promise<{ slug: string }> }) {
  return <ToolPageView locale="en" slug={(await params).slug} />;
}
