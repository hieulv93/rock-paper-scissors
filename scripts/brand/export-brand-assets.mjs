// RPS ARENA brand asset export (Brand Standardization – Web).
//
// Cuts the official raster assets out of the approved Official Logo Assets Sheet v1.0
// (docs/brand/RPS Arena Official Logo Assets Sheet.png). Pixels are taken from the sheet as they are:
// nothing is redrawn, recoloured or re-lettered. Only the sheet background around each asset is removed.
// See docs/brand/BRAND_GUIDELINES.md for crop boxes, sizes and limitations.
//
// Usage (repository root): node scripts/brand/export-brand-assets.mjs
// Uses only the project's existing `sharp` dependency. Overwrites the files it writes; never touches the sheet.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SHEET = resolve(ROOT, "docs/brand/RPS Arena Official Logo Assets Sheet.png");
const PUBLIC_BRAND = resolve(ROOT, "public/brand");
const APP = resolve(ROOT, "src/app");
const PNG = { compressionLevel: 9, adaptiveFiltering: true };

/** Sheet regions [left, top, width, height] in sheet pixels (sheet is 1536 × 1024). */
const STICKERS = {
  "logo-full.png": [100, 70, 472, 395],
  "logo-horizontal.png": [22, 565, 452, 137],
  "logo-stacked.png": [495, 547, 220, 155],
  "logo-mark.png": [750, 560, 235, 140],
  "logo-mono.png": [1280, 547, 200, 155],
};

/**
 * Die-cut sticker extraction. The sheet background is flood-filled from the crop border; the sticker's white die-cut
 * outline (bright and neutral, while the sheet panels are bluish) stops the fill. The outline is dilated by `close` px
 * first to seal hairline gaps, then the background regrows by the same amount. The largest remaining component is the
 * asset; its outer pixel ring is anti-aliased; transparent margins are trimmed.
 */
function sticker(sheet, [left, top, w, h], close = 2) {
  const { data, width: W } = sheet;
  const n = w * h;
  const rgba = Buffer.alloc(n * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = ((top + y) * W + left + x) * 3;
      const d = (y * w + x) * 4;
      rgba[d] = data[s];
      rgba[d + 1] = data[s + 1];
      rgba[d + 2] = data[s + 2];
      rgba[d + 3] = 255;
    }
  }
  const r = (i) => rgba[i * 4];
  const g = (i) => rgba[i * 4 + 1];
  const b = (i) => rgba[i * 4 + 2];
  const isOutline = (i) => Math.min(r(i), g(i), b(i)) >= 240 && b(i) - r(i) <= 3;
  const neighbours = (i) => {
    const x = i % w;
    const out = [];
    if (x > 0) out.push(i - 1);
    if (x < w - 1) out.push(i + 1);
    if (i >= w) out.push(i - w);
    if (i < n - w) out.push(i + w);
    return out;
  };

  let barrier = Uint8Array.from({ length: n }, (_, i) => (isOutline(i) ? 1 : 0));
  for (let k = 0; k < close; k++) {
    const grown = barrier.slice();
    for (let i = 0; i < n; i++) if (barrier[i]) for (const j of neighbours(i)) grown[j] = 1;
    barrier = grown;
  }

  const bg = new Uint8Array(n);
  const queue = [];
  const push = (i) => {
    if (!bg[i] && !barrier[i]) {
      bg[i] = 1;
      queue.push(i);
    }
  };
  // Seed only from border pixels that look like sheet background, never from artwork cut by the crop edge.
  const seed = (i) => {
    if (r(i) + g(i) + b(i) > 300 && b(i) >= r(i)) push(i);
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed(n - w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (queue.length) for (const j of neighbours(queue.pop())) push(j);

  for (let k = 0; k < close; k++) {
    const add = [];
    for (let i = 0; i < n; i++) if (!bg[i] && !isOutline(i) && neighbours(i).some((j) => bg[j])) add.push(i);
    for (const i of add) bg[i] = 1;
  }

  const component = new Int32Array(n).fill(-1);
  let best = -1;
  let bestSize = 0;
  for (let s = 0, id = 0; s < n; s++) {
    if (bg[s] || component[s] >= 0) continue;
    let size = 0;
    const stack = [s];
    component[s] = id;
    while (stack.length) {
      const i = stack.pop();
      size++;
      for (const j of neighbours(i)) {
        if (!bg[j] && component[j] < 0) {
          component[j] = id;
          stack.push(j);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = id;
    }
    id++;
  }

  for (let i = 0; i < n; i++) {
    const inside = component[i] === best;
    let alpha = 0;
    if (inside) {
      const edge = neighbours(i).some((j) => component[j] !== best);
      alpha = edge ? 200 : 255;
      if (edge) rgba.fill(255, i * 4, i * 4 + 3);
    } else if (neighbours(i).some((j) => component[j] === best)) {
      alpha = Math.max(0, Math.min(110, Math.round((Math.min(r(i), g(i), b(i)) - 215) * 3)));
      rgba.fill(255, i * 4, i * 4 + 3);
    }
    rgba[i * 4 + 3] = alpha;
  }
  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).trim({
    threshold: 0,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  });
}

async function save(image, file) {
  const buffer = await image.png(PNG).toBuffer();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buffer);
  const { width, height } = await sharp(buffer).metadata();
  console.log(`${file.slice(ROOT.length + 1)}  ${width}×${height}  ${buffer.length} B`);
  return buffer;
}

/** Windows ICO with PNG-compressed entries. */
async function ico(source, sizes, file) {
  const images = await Promise.all(sizes.map((s) => sharp(source).resize(s, s, { kernel: "lanczos3" }).png(PNG).toBuffer()));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, k) => {
    const e = 6 + 16 * k;
    header[e] = s;
    header[e + 1] = s;
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(images[k].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += images[k].length;
  });
  writeFileSync(file, Buffer.concat([header, ...images]));
  console.log(`${file.slice(ROOT.length + 1)}  ${sizes.join("/")} px`);
}

const raw = await sharp(SHEET).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const sheet = { data: raw.data, width: raw.info.width };

// 1. Die-cut logo variants, native sheet resolution (never upscaled).
for (const [name, box] of Object.entries(STICKERS)) await save(sticker(sheet, box), resolve(PUBLIC_BRAND, name));

// 2. App icon: full-bleed square cut inside the tile's blue/red field (x 648–963, y 115–430). Platforms apply their own
//    corner mask, so the sheet's presentation rim is not included. The 6 px corner triangles still touching the tile's
//    rounded rim are filled by mirroring the neighbouring ray background across the diagonal.
const app = await sharp(SHEET).removeAlpha().extract({ left: 648, top: 115, width: 316, height: 316 }).raw().toBuffer({ resolveWithObject: true });
{
  const { data, info } = app;
  const N = info.width;
  const C = info.channels;
  const L = 6;
  for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    for (let y = 0; y < L; y++) {
      for (let x = 0; x + y < L; x++) {
        const tx = fx ? N - 1 - x : x;
        const ty = fy ? N - 1 - y : y;
        const sx = fx ? N - 1 - (L - y) : L - y;
        const sy = fy ? N - 1 - (L - x) : L - x;
        for (let c = 0; c < C; c++) data[(ty * N + tx) * C + c] = data[(sy * N + sx) * C + c];
      }
    }
  }
}
const appSquare = await sharp(app.data, { raw: { width: 316, height: 316, channels: app.info.channels } }).png().toBuffer();
await save(sharp(appSquare).resize(512, 512, { kernel: "lanczos3" }), resolve(PUBLIC_BRAND, "app-icon-512.png"));
await save(sharp(appSquare).resize(180, 180, { kernel: "lanczos3" }), resolve(APP, "apple-icon.png"));

// 3. Circular icon. The sheet's disc is slightly elliptical (384 × 374 px outer), so a true circle (r 176, centre
//    1235.5, 272.5) is cut inside the disc and the approved white ring is re-applied as a plain ring at the sheet's
//    proportion (≈ 11 / 384 of the diameter → 15 px at 512). No stretching.
{
  const D = 512;
  const ring = 15;
  const inner = D - 2 * ring;
  // Separate pipelines: sharp would otherwise apply the mask composite before the resize.
  const discSquare = await sharp(SHEET)
    .removeAlpha()
    .extract({ left: 1060, top: 97, width: 352, height: 352 })
    .resize(inner, inner, { kernel: "lanczos3" })
    .png()
    .toBuffer();
  const disc = await sharp(discSquare)
    .ensureAlpha()
    .composite([
      {
        input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}"><circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}"/></svg>`),
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
  const ringSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${D}" height="${D}"><circle cx="256" cy="256" r="255.5" fill="#FFFFFF"/></svg>`);
  await save(sharp(ringSvg).composite([{ input: disc, left: ring, top: ring }]), resolve(PUBLIC_BRAND, "logo-circle.png"));
}

// 4. Favicon tile (x 1050–1183, y 560–693): rounded-rectangle mask fitted to the tile's white rim (r ≈ 35), inset 1 px.
const faviconTile = await sharp(SHEET).removeAlpha().extract({ left: 1050, top: 560, width: 134, height: 134 }).png().toBuffer();
const favicon = await sharp(faviconTile)
  .ensureAlpha()
  .composite([
    {
      input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="134" height="134"><rect x="1" y="1" width="132" height="132" rx="35"/></svg>'),
      blend: "dest-in",
    },
  ])
  .png()
  .toBuffer();
await save(sharp(favicon).resize(32, 32, { kernel: "lanczos3" }), resolve(PUBLIC_BRAND, "favicon-32.png"));
await save(sharp(favicon).resize(128, 128, { kernel: "lanczos3" }), resolve(APP, "icon.png"));
await ico(favicon, [16, 32, 48], resolve(APP, "favicon.ico"));
