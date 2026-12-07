import NotFound from "./not-found-view";
import { RootDocument } from "./root";

export const metadata = { title: "Page not found | Svakit", robots: { index: false } };

// The 404 for addresses that match no page. With two root layouts (English and the other languages)
// there's no single layout to render it in, so it brings its own document (global-not-found docs).
export default function GlobalNotFound() {
  return <RootDocument locale="en"><NotFound /></RootDocument>;
}
