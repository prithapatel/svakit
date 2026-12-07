"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { useI18n } from "./i18n";

/** next/link that keeps the visitor in their language: internal page paths get the language prefix. */
export default function Link({ href, ...props }: ComponentProps<typeof NextLink>) {
  const { href: localize } = useI18n();
  return <NextLink href={typeof href === "string" ? localize(href) : href} {...props} />;
}
