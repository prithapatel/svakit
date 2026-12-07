import type { MetadataRoute } from "next";

// Required for output: "export" so the manifest is written as a static file.
export const dynamic = "force-static";

// Makes the offline-ready app installable (PWA guide). Built to /manifest.webmanifest in the static export.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Svakit",
    short_name: "Svakit",
    description: "Images, PDFs, data, and developer tools that run in your browser. Your files never leave your device.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f7f3",
    theme_color: "#14241f",
    categories: ["productivity", "utilities"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
