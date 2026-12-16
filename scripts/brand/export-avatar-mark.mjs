// RPS ARENA Brand Avatar Mark export: the text-free default player avatar (public/brand/avatar-mark.png).
//
// The fist is cut out of the approved PNG Master v1 full logo; its pixels are copied unchanged, only scaled down. It is
// the one hand in that logo no lettering overlaps, so it needs no retouching. It sits on a plain disc in the brand blue
// and red with the circular icon's white ring. See docs/brand/BRAND_GUIDELINES.md.
//
// Usage (repository root): node scripts/brand/export-avatar-mark.mjs
// Uses only the project's existing `sharp` dependency. Writes only avatar-mark.png; never touches the master.

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MASTER = resolve(ROOT, "docs/brand/RPS-ARENA-PNG-Master-v1/01-Brand-Logos/logo-full.png");
const OUTPUT = resolve(ROOT, "public/brand/avatar-mark.png");

/** Square region of the master around the fist, and a point on the glove inside it (master pixels). */
const REGION = { left: 640, top: 30, width: 620, height: 620 };
const GLOVE = { x: 950, y: 500 };
/** Width of the fist's navy outline that is kept, in master pixels (just inside the drawn outline). */
const OUTLINE = 30;

const SIZE = 512;
const RING = 15;
const FIST_WIDTH = 365;

const { width: W, height: H } = REGION;
const { data } = await sharp(MASTER).ensureAlpha().extract(REGION).raw().toBuffer({ resolveWithObject: true });

// 1. The glove: the connected white / light blue area. The navy outline separates it from the burst and other hands.
const isGlove = (i) => data[i * 4] > 110 && data[i * 4 + 2] > 150;
const glove = new Uint8Array(W * H);
const start = (GLOVE.y - REGION.top) * W + GLOVE.x - REGION.left;
if (!isGlove(start)) throw new Error("The start point is not on the glove: has the master changed?");
glove[start] = 1;
const queue = [start];
while (queue.length) {
  const i = queue.pop();
  const x = i % W;
  for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
    if (j >= 0 && j < W * H && !glove[j] && isGlove(j)) {
      glove[j] = 1;
      queue.push(j);
    }
  }
}

// 2. Keep everything within OUTLINE px of the glove (its outline and finger lines), with a 1 px anti-aliased edge.
const distance = new Float32Array(W * H).fill(Infinity);
const reach = OUTLINE + 1;
for (let i = 0; i < W * H; i++) {
  if (!glove[i]) continue;
  distance[i] = 0;
  if (glove[i - 1] && glove[i + 1] && glove[i - W] && glove[i + W]) continue;
  const x = i % W;
  const y = Math.floor(i / W);
  for (let ty = Math.max(0, y - reach); ty <= Math.min(H - 1, y + reach); ty++) {
    for (let tx = Math.max(0, x - reach); tx <= Math.min(W - 1, x + reach); tx++) {
      const t = ty * W + tx;
      distance[t] = Math.min(distance[t], Math.hypot(tx - x, ty - y));
    }
  }
}
for (let i = 0; i < W * H; i++) data[i * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, OUTLINE + 0.5 - distance[i])));

const trimmed = await sharp(data, { raw: { width: W, height: H, channels: 4 } })
  .trim({ threshold: 0, background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();
const fist = await sharp(trimmed).resize({ width: FIST_WIDTH, kernel: "lanczos3" }).png().toBuffer();
const { height: fistHeight } = await sharp(fist).metadata();

// 3. The disc: --brand-blue and --brand-red, split on the circular icon's diagonal, inside its white ring.
const centre = SIZE / 2;
const disc = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
  <clipPath id="disc"><circle cx="${centre}" cy="${centre}" r="${centre - RING}"/></clipPath>
  <circle cx="${centre}" cy="${centre}" r="${centre - 0.5}" fill="#FFFFFF"/>
  <g clip-path="url(#disc)">
    <rect width="${SIZE}" height="${SIZE}" fill="#0D6EFD"/>
    <polygon points="300,0 ${SIZE},0 ${SIZE},${SIZE} 212,${SIZE}" fill="#FF383B"/>
  </g>
</svg>`);

const { size } = await sharp(disc)
  .composite([{ input: fist, left: Math.round(centre - FIST_WIDTH / 2), top: Math.round(centre - fistHeight / 2) }])
  .png({ compressionLevel: 9, adaptiveFiltering: true })
  .toFile(OUTPUT);
console.log(`public/brand/avatar-mark.png  ${SIZE}×${SIZE}  ${size} B`);
