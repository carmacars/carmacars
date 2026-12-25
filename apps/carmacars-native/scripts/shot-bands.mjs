#!/usr/bin/env node
// Store screenshots with a headline band (REQ-1006): each raw screen from sim-shots.sh is set under a short black band
// that says what the person gets, the way the site's sign-in side panel looks (black, a thin red slash, white Inter
// Display). The first two shots are never a form (home, then the cars). Reads build/shots/<device>/<n>-<name>.png and
// writes them back in place at the same size, so the App Store sizes stay right.
// Usage: node scripts/shot-bands.mjs [dir]   (needs sharp: npm i --no-save sharp)
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HEADLINES = {
  '1-home': 'Real cars, real prices, delivered',
  '2-cars': 'Pick a car, a person sends your offer',
  '3-car': 'See the real car and the full price',
  '4-request': 'Request a car with no payment',
  '5-delivery': 'Delivered to your door or the airport',
  '6-list-your-car': 'List your car and earn from it',
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// the app's own Inter fonts, found by the SVG renderer through a fontconfig file of our own (no system install)
const fc = mkdtempSync(join(tmpdir(), 'shot-fonts-'));
writeFileSync(join(fc, 'fonts.conf'), `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${join(root, 'assets/fonts')}</dir><cachedir>${fc}</cachedir></fontconfig>`);
process.env.FONTCONFIG_FILE = join(fc, 'fonts.conf');
// on a Mac the text renderer takes the system's fonts (the headlines came out in Helvetica) unless told to use fontconfig
process.env.PANGOCAIRO_BACKEND = 'fontconfig';
const { default: sharp } = await import('sharp');

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Split a headline into at most two lines of about `max` characters. */
export function lines(text, max) {
  if (text.length <= max) return [text];
  const words = text.split(' ');
  let best = [text];
  let gap = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const g = Math.max(a.length, b.length);
    if (g < gap) { gap = g; best = [a, b]; }
  }
  return best;
}

async function band(file, headline) {
  const img = sharp(file);
  const { width: W, height: H } = await img.metadata();
  const tablet = W / H > 0.6; const wide = W > H; // the open iPhone Duo: one line
  const bandH = Math.round(H * (wide ? 0.14 : tablet ? 0.2 : 0.22));
  const fs = Math.round(W * (wide ? 0.036 : tablet ? 0.052 : 0.074));
  const ls = wide ? [headline] : lines(headline, tablet ? 26 : 20);
  const lh = Math.round(fs * 1.12);
  const top = Math.round((bandH - lh * ls.length) / 2 + fs * 0.86);
  const r = Math.round(Math.min(W, H) * 0.045);
  // the screen sits under the band, scaled to fit with the band's margin on both sides and rounded like a phone
  const shotH = H - bandH;
  const shotW = Math.round((W * shotH) / H);
  const left = Math.round((W - shotW) / 2);
  const screen = await sharp(file).resize(shotW, shotH).composite([{
    input: Buffer.from(`<svg width="${shotW}" height="${shotH}"><rect x="0" y="0" width="${shotW}" height="${shotH + r}" rx="${r}" ry="${r}"/></svg>`), blend: 'dest-in',
  }]).png().toBuffer();
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" fill="#0A0A0A"/>
    <path d="M ${W * 0.965} 0 L ${W * 0.985} 0 L ${W * 0.985 - bandH * 0.12} ${bandH} L ${W * 0.965 - bandH * 0.12} ${bandH} Z" fill="#E30613" opacity="0.9"/>
    ${ls.map((l, i) => `<text x="${W / 2}" y="${top + i * lh}" text-anchor="middle" font-family="Inter Display ExtraBold, Inter Display" font-weight="800" font-size="${fs}" fill="#FFFFFF">${esc(l)}</text>`).join('')}
  </svg>`);
  const out = await sharp(bg).composite([{ input: screen, left, top: bandH }]).removeAlpha().png().toBuffer();
  writeFileSync(file, out);
}

const dir = resolve(process.argv[2] ?? join(root, 'build/shots'));
let n = 0;
for (const dev of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  for (const f of readdirSync(join(dir, dev.name)).filter((x) => x.endsWith('.png'))) {
    const h = HEADLINES[f.replace(/\.png$/, '')];
    if (!h) throw new Error(`no headline for ${dev.name}/${f}: add it to HEADLINES`);
    await band(join(dir, dev.name, f), h);
    n++;
  }
}
console.log(`headline bands on ${n} screenshots`);
