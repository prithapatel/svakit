// Renders the favicon and app icons from the Svakit mark (app/logo.tsx): node scripts/brand-icons.mjs
// sharp comes with Next.js (image optimization), so it isn't a separate dependency.
import { writeFileSync } from "node:fs";
import sharp from "sharp";

/** The mark centred in a square, optionally on a solid tile (iOS and Android crop icons themselves). */
function svg({ background, scale = 1 }) {
  const offset = (64 - 64 * scale) / 2;
  const cells = [[11, 12], [34, 12], [11, 34], [34, 34]].map(([x, y]) => `<rect x="${x}" y="${y}" width="19" height="18" rx="4.5" fill="url(#c)"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a7559"/><stop offset="1" stop-color="#1a4e3d"/></linearGradient>
    <linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#06190f"/><stop offset="1" stop-color="#123d2e"/></linearGradient>
  </defs>
  ${background ? `<rect width="64" height="64" fill="${background}"/>` : ""}
  <g transform="translate(${offset} ${offset}) scale(${scale})">
    <rect x="4" y="5" width="56" height="54" rx="14" fill="url(#b)"/>
    ${cells}
    <rect x="36" y="16.5" width="15" height="11.5" rx="3" fill="#c6ed85"/>
    <rect x="36" y="16.5" width="15" height="3.5" rx="1.75" fill="#e4f8bf"/>
  </g>
</svg>`;
}

const png = (markup, size) => sharp(Buffer.from(markup), { density: 72 * size / 64 * 4 }).resize(size, size).png().toBuffer();

/** A .ico holding PNG images (supported by every current browser). */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, index) => {
    const entry = 6 + index * 16;
    header[entry] = size >= 256 ? 0 : size; header[entry + 1] = size >= 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8); header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

const plain = svg({});
writeFileSync("app/icon.svg", plain);
writeFileSync("app/icon.png", await png(plain, 512));
writeFileSync("app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(plain, size) })))));
writeFileSync("public/icon-192.png", await png(plain, 192));
writeFileSync("public/icon-512.png", await png(plain, 512));
// iOS fills transparency with black and rounds corners itself: the shelf's own green, full bleed.
writeFileSync("public/apple-touch-icon.png", await png(svg({ background: "#1f5a47", scale: 0.86 }), 180));
// Android masks may cut up to 20% from each edge: keep the shelf inside the safe zone.
writeFileSync("public/icon-maskable-512.png", await png(svg({ background: "#1f5a47", scale: 0.66 }), 512));
console.log("icons written");
