import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("public/icons", { recursive: true });

// Warm Daylight icon: cream tile, sage disc, ivory check
const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <rect width="100%" height="100%" rx="${size * 0.22}" fill="#f4ecdc"/>
  <circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.3}" fill="#5f8b67"/>
  <path d="M${size * 0.38} ${size * 0.5} L${size * 0.47} ${size * 0.59} L${size * 0.64} ${size * 0.4}"
        stroke="#fdf8ee" stroke-width="${size * 0.062}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

for (const size of [180, 192, 512]) {
  await sharp(Buffer.from(svg(size))).png().toFile(`public/icons/icon-${size}.png`);
  console.log("wrote", `public/icons/icon-${size}.png`);
}
