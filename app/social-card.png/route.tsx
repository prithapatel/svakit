import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { allLocales } from "@/lib/i18n/locales";
import { tools } from "@/lib/tools";

// The link-preview card (/social-card.png, linked from rootMetadata in app/root.tsx), drawn at build time. The fonts in app/fonts/og are static TTF instances (400, 600, 800) of
// inter-latin-variable.woff2, because the image renderer reads neither WOFF2 nor variable fonts:
//   fonttools varLib.instancer app/fonts/inter-latin-variable.woff2 wght=800 --static -o inter-800.ttf
// then saved with flavor=None (plain TTF).

export const dynamic = "force-static"; // Written once at build time (required by the static export).

// The same shapes as LogoMark (app/logo.tsx).
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a7559"/><stop offset="1" stop-color="#1a4e3d"/></linearGradient>
    <linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#06190f"/><stop offset="1" stop-color="#123d2e"/></linearGradient>
  </defs>
  <rect x="4" y="5" width="56" height="54" rx="14" fill="url(#b)"/>
  ${[[11, 12], [34, 12], [11, 34], [34, 34]].map(([x, y]) => `<rect x="${x}" y="${y}" width="19" height="18" rx="4.5" fill="url(#c)"/>`).join("")}
  <rect x="36" y="16.5" width="15" height="11.5" rx="3" fill="#c6ed85"/>
  <rect x="36" y="16.5" width="15" height="3.5" rx="1.75" fill="#e4f8bf"/>
</svg>`;

const font = (weight: 400 | 600 | 800) => readFile(join(process.cwd(), "app", "fonts", "og", `inter-${weight}.ttf`));

export async function GET() {
  const [regular, semibold, extrabold] = await Promise.all([font(400), font(600), font(800)]);
  const pills = ["Files never leave your device", "Free and open source", `${allLocales.length} languages`];
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "96px 96px 0", fontFamily: "Inter", color: "#eef3ee",
      backgroundImage: "radial-gradient(circle at 88% 0%, #2c5f4c 0%, #183a30 42%, #10221c 100%)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse draws plain elements, not next/image */}
        <img src={`data:image/svg+xml;base64,${Buffer.from(mark).toString("base64")}`} width={118} height={118} alt="" />
        <div style={{ fontSize: 112, fontWeight: 800, letterSpacing: -5, lineHeight: 1, marginTop: -10 }}>svakit</div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", width: 1010, marginTop: 60, fontSize: 60, fontWeight: 800, letterSpacing: -1.5, lineHeight: 1.08 }}>
        {/* Each child is laid out as its own box, so the last word and the lime full stop share one, and never split. */}
        {tools.length} free tools that run in your <span style={{ display: "flex" }}>browser<span style={{ color: "#c6ed85" }}>.</span></span>
      </div>
      <div style={{ marginTop: 28, fontSize: 30, fontWeight: 400, color: "#a8c8bb" }}>Images, PDFs, data, code, audio and video. No sign-up, no upload.</div>
      <div style={{ display: "flex", gap: 16, marginTop: 40 }}>
        {pills.map((pill) => <div key={pill} style={{ display: "flex", padding: "12px 24px", borderRadius: 999, fontSize: 24, fontWeight: 600, color: "#e6ece6",
          backgroundColor: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.13)" }}>{pill}</div>)}
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Inter", data: regular, weight: 400, style: "normal" },
        { name: "Inter", data: semibold, weight: 600, style: "normal" },
        { name: "Inter", data: extrabold, weight: 800, style: "normal" },
      ],
    },
  );
}
