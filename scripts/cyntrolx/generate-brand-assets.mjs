#!/usr/bin/env node
/**
 * Regenerates every CyntrolX Sign brand asset (logo components, PNG logos,
 * favicons, Open Graph images, tinted illustrations) from the design tokens and
 * the General Sans font files. Text is converted to outlines so rasterising does
 * not depend on fonts installed on the machine.
 *
 * Re-run after an upstream merge that touches any of the written files:
 *   node scripts/cyntrolx/generate-brand-assets.mjs
 *
 * Tinted illustrations are derived from the upstream originals, read from git
 * (`UPSTREAM_REF`, default the merge base tag), so the script is idempotent.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const fontkit = require('@pdf-lib/fontkit');
const sharp = require('sharp');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const UPSTREAM_REF = process.env.UPSTREAM_REF || 'v2.22.0';

const VIOLET = '#713dff';
const INK = '#191724';
const WHITE = '#ffffff';
const BLACK = '#100e19';
const MUTED_DARK = '#b2a9c5';
const LAVENDER = '#b59cf0';

const fonts = Object.fromEntries(
  [400, 500, 600].map((w) => [
    w,
    fontkit.create(fs.readFileSync(path.join(root, `apps/remix/public/fonts/general-sans-${w}.woff2`))),
  ]),
);

const round = (d) => d.replace(/-?\d+\.\d+/g, (m) => String(Math.round(Number.parseFloat(m) * 100) / 100));

/** Outline `text` with its left edge at x and its baseline at y. */
const textPath = (text, { weight = 500, size, x = 0, y = 0, tracking = 0 }) => {
  const font = fonts[weight];
  const scale = size / font.unitsPerEm;
  const run = font.layout(text);
  let cursor = x;
  let d = '';

  run.glyphs.forEach((glyph, i) => {
    d += glyph.path.scale(scale, -scale).translate(cursor, y).toSVG();
    cursor += run.positions[i].xAdvance * scale + tracking * size;
  });

  return { d: round(d), end: cursor - tracking * size, capHeight: font.capHeight * scale };
};

// Mark geometry is fixed by the brand: 14 / 9.5 / 5 wide bars at 1 / .65 / .35 opacity.
const bars = (fill) =>
  `<g fill="${fill}"><rect x="1" y="2.5" width="14" height="2.6" rx=".6"/><rect x="1" y="6.7" width="9.5" height="2.6" rx=".6" opacity=".65"/><rect x="1" y="10.9" width="5" height="2.6" rx=".6" opacity=".35"/></g>`;

const WORD_SIZE = 10.7;
const WORD_X = 16 + 5.33;
const wordBaseline = 8 + (fonts[600].capHeight * (WORD_SIZE / 1000)) / 2;
const cyntrol = textPath('CYNTROL', { weight: 600, size: WORD_SIZE, x: WORD_X, y: wordBaseline, tracking: 0.04 });
const letterX = textPath('X', {
  weight: 600,
  size: WORD_SIZE,
  x: cyntrol.end + 0.04 * WORD_SIZE,
  y: wordBaseline,
  tracking: 0,
});
const LOGO_W = Math.ceil(letterX.end + 1);
const LOGO_VIEWBOX = `0 0 ${LOGO_W} 16`;

const logoSvg = ({ mark, word, x }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_VIEWBOX}">${bars(mark)}<path fill="${word}" d="${cyntrol.d}"/><path fill="${x}" d="${letterX.d}"/></svg>`;

const logoLight = logoSvg({ mark: VIOLET, word: INK, x: VIOLET });
const logoDark = logoSvg({ mark: WHITE, word: WHITE, x: WHITE });
const markSvg = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${bars(fill)}</svg>`;
const tileSvg = (bg, fill, radius) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="${radius}" fill="${bg}"/><g transform="translate(4 4)">${bars(fill)}</g></svg>`;

const write = (rel, content) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  console.log('wrote', rel);
};

const png = async (svg, width, height) =>
  sharp(Buffer.from(svg), { density: 600 })
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

/** ICO container holding PNG-compressed entries. */
const ico = (entries) => {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;

  entries.forEach(({ size, data }, i) => {
    const o = 6 + i * 16;
    header.writeUInt8(size === 256 ? 0 : size, o);
    header.writeUInt8(size === 256 ? 0 : size, o + 1);
    header.writeUInt16LE(1, o + 4);
    header.writeUInt16LE(32, o + 6);
    header.writeUInt32LE(data.length, o + 8);
    header.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });

  return Buffer.concat([header, ...entries.map((e) => e.data)]);
};

const upstreamFile = (rel) =>
  execFileSync('git', ['show', `${UPSTREAM_REF}:${rel}`], { cwd: root, maxBuffer: 1 << 28 });

// Upstream illustrations are lime green (~hue 100). Rotate to the brand violet (~hue 256).
const tint = async (rel, { hue = 156, saturation = 1 } = {}) => {
  const ext = path.extname(rel);
  const image = sharp(upstreamFile(rel)).modulate({ hue, saturation });
  write(rel, await (ext === '.jpg' ? image.jpeg({ quality: 88 }) : image.png()).toBuffer());
};

const component = (name, viewBox, body) => `import type { SVGAttributes } from 'react';

// Generated by scripts/cyntrolx/generate-brand-assets.mjs. Do not edit by hand.

export type LogoProps = SVGAttributes<SVGSVGElement>;

export const ${name} = ({ ...props }: LogoProps) => {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="CyntrolX Sign" {...props}>
${body}
    </svg>
  );
};
`;

// Violet mark and X on light surfaces, all white on dark ones; CYNTROL follows the text colour.
const ACCENT = 'fill-[#713dff] dark:fill-current';
const barsJsx = `      <g className="${ACCENT}">
        <rect x="1" y="2.5" width="14" height="2.6" rx=".6" />
        <rect x="1" y="6.7" width="9.5" height="2.6" rx=".6" opacity=".65" />
        <rect x="1" y="10.9" width="5" height="2.6" rx=".6" opacity=".35" />
      </g>`;

const ogImage = (width, height) => {
  const scale = width / 1200;
  const title = textPath('Documents signed.', { weight: 500, size: 78, x: 96, y: 330, tracking: -0.045 });
  const accent = textPath('Evidence kept.', { weight: 500, size: 78, x: 96, y: 420, tracking: -0.045 });
  const sub = textPath('Electronic signatures with a tamper-evident seal and a full audit trail.', {
    weight: 400,
    size: 25,
    x: 96,
    y: 492,
  });
  const product = textPath('Sign', { weight: 500, size: 34, x: 0, y: 0 });
  const h = height / scale;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1200 ${h}">
  <defs>
    <radialGradient id="g" cx="88%" cy="6%" r="62%"><stop offset="0" stop-color="#6e3cbc" stop-opacity=".42"/><stop offset="1" stop-color="#6e3cbc" stop-opacity="0"/></radialGradient>
    <pattern id="p" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#aaa0cc" stroke-opacity=".06"/></pattern>
  </defs>
  <rect width="1200" height="${h}" fill="${BLACK}"/><rect width="1200" height="${h}" fill="url(#p)"/><rect width="1200" height="${h}" fill="url(#g)"/>
  <g transform="translate(96 96) scale(2.6)">${bars(WHITE)}<path fill="${WHITE}" d="${cyntrol.d}"/><path fill="${WHITE}" d="${letterX.d}"/></g>
  <g transform="translate(${96 + LOGO_W * 2.6 + 14} ${96 + wordBaseline * 2.6})"><path fill="${LAVENDER}" d="${product.d}"/></g>
  <path fill="${WHITE}" d="${title.d}"/><path fill="${LAVENDER}" d="${accent.d}"/><path fill="${MUTED_DARK}" d="${sub.d}"/>
</svg>`;
};

// The share route overlays the signature inside the frame at fixed coordinates, so the card geometry matches upstream.
const shareFrame = () => {
  const label = textPath('Signed with CyntrolX Sign', { weight: 500, size: 19, x: 0, y: 0 });
  const labelWidth = label.end;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="g" cx="50%" cy="48%" r="55%"><stop offset="0" stop-color="#713dff" stop-opacity=".16"/><stop offset="1" stop-color="#713dff" stop-opacity="0"/></radialGradient>
    <pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#785398" stroke-opacity=".08"/></pattern>
  </defs>
  <rect width="1200" height="630" fill="#faf9fc"/><rect width="1200" height="630" fill="url(#p)"/><rect width="1200" height="630" fill="url(#g)"/>
  <rect x="286" y="91" width="628" height="441" rx="12" fill="#f5f4f8" stroke="#e4e1e9"/>
  <g transform="translate(${898 - labelWidth} 133)"><path fill="#696575" d="${label.d}"/></g>
  <rect x="307" y="150" width="591" height="2" fill="${VIOLET}"/>
  <rect x="307" y="174" width="591" height="337" rx="7" fill="#ffffff" stroke="#c4adff" stroke-width="2"/>
  <g transform="translate(${1152 - LOGO_W * 3} 556) scale(3)">${bars(VIOLET)}<path fill="${INK}" d="${cyntrol.d}"/><path fill="${VIOLET}" d="${letterX.d}"/></g>
</svg>`;
};

const main = async () => {
  write('packages/assets/cyntrolx/logo.svg', `${logoLight}\n`);
  write('packages/assets/cyntrolx/logo-dark.svg', `${logoDark}\n`);
  write('packages/assets/cyntrolx/mark.svg', `${markSvg(VIOLET)}\n`);

  write(
    'apps/remix/app/components/general/branding-logo.tsx',
    component(
      'BrandingLogo',
      LOGO_VIEWBOX,
      `${barsJsx}\n      <path fill="currentColor" d="${cyntrol.d}" />\n      <path className="${ACCENT}" d="${letterX.d}" />`,
    ),
  );
  write(
    'apps/remix/app/components/general/branding-logo-icon.tsx',
    component('BrandingLogoIcon', '0 0 16 16', barsJsx),
  );

  // 4x the rendered height so e-mail clients and the PDF certificate stay sharp.
  const logoH = 96;
  const logoW = Math.round((LOGO_W / 16) * logoH);
  const lightPng = await png(logoLight, logoW, logoH);
  const darkPng = await png(logoDark, logoW, logoH);

  for (const dir of ['apps/remix/public/static', 'packages/assets/static', 'packages/email/static']) {
    write(`${dir}/logo.png`, lightPng);
    write(`${dir}/logo-dark.png`, darkPng);
  }

  write('packages/assets/logo.png', await png(logoLight, Math.round((LOGO_W / 16) * 320), 320));
  write('packages/assets/logo_icon.png', await png(markSvg(VIOLET), 320, 320));

  const tile = tileSvg(VIOLET, WHITE, 0);
  const rounded = tileSvg(VIOLET, WHITE, 5);
  const icons = {
    'favicon-16x16.png': await png(rounded, 16, 16),
    'favicon-32x32.png': await png(rounded, 32, 32),
    'apple-touch-icon.png': await png(tile, 180, 180),
    'android-chrome-192x192.png': await png(tile, 192, 192),
    'android-chrome-512x512.png': await png(tile, 512, 512),
  };
  icons['favicon.ico'] = ico([
    { size: 16, data: icons['favicon-16x16.png'] },
    { size: 32, data: icons['favicon-32x32.png'] },
    { size: 48, data: await png(rounded, 48, 48) },
  ]);

  const og = await sharp(Buffer.from(ogImage(1270, 760)))
    .jpeg({ quality: 90 })
    .toBuffer();
  const frame = await sharp(Buffer.from(shareFrame())).png().toBuffer();

  for (const dir of ['apps/remix/public', 'packages/assets']) {
    for (const [name, data] of Object.entries(icons)) {
      write(`${dir}/${name}`, data);
    }
    write(`${dir}/opengraph-image.jpg`, og);
    write(`${dir}/static/og-share-frame2.png`, frame);
  }
  write('packages/assets/static/og-share-frame.png', frame);

  await tint('packages/assets/images/background-pattern.png');
  await tint('packages/assets/images/signing-celebration.png');
  await tint('packages/assets/images/community-cards.png');
};

await main();
