import type { ReactNode } from "react";
import { RootDocument, rootMetadata } from "../root";

export { viewport } from "../root";
export const generateMetadata = () => rootMetadata("en");

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <RootDocument locale="en">{children}</RootDocument>;
}
