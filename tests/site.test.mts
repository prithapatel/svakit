import assert from "node:assert/strict";
import test from "node:test";
import { siteUrl } from "../lib/site.ts";

test("the public address comes from SITE_URL, then Vercel's production address, otherwise none", () => {
  const saved = { site: process.env.SITE_URL, vercel: process.env.VERCEL_PROJECT_PRODUCTION_URL };
  try {
    delete process.env.SITE_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    assert.equal(siteUrl(), null);
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "svakit.vercel.app";
    assert.equal(siteUrl(), "https://svakit.vercel.app");
    process.env.SITE_URL = " https://svakit.pages.dev/ ";
    assert.equal(siteUrl(), "https://svakit.pages.dev");
  } finally {
    if (saved.site === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = saved.site;
    if (saved.vercel === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL; else process.env.VERCEL_PROJECT_PRODUCTION_URL = saved.vercel;
  }
});
