// The app icons (REQ-480, REQ-896: the red background icon, never the black one): the site's home screen icons
// (public/icons), the staff portal's (public/staff/field), the alert badge, and the phone app's icon, adaptive icon
// layers (apps/carmacars-native/assets). All come from public/brand/carma-icon-red-rounded.svg, rendered with Playwright.
// Run: node scripts/gen-app-icons.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const here = (p) => new URL(p, import.meta.url).pathname;
const RED = '#E30613';
const src = readFileSync(here('../public/brand/carma-icon-red-rounded.svg'), 'utf8');
// the mark and its rule, without the rounded red square (each platform rounds the square itself)
const art = src.replace(/<svg[^>]*>/, '').replace(/<rect[^>]*\/>/, '').replace('</svg>', '');
const place = (pad, inner) => `<g transform="translate(500 500) scale(${1 - 2 * pad}) translate(-500 -500)">${inner}</g>`;
const svg = (size, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000">${body}</svg>`;
const onRed = (pad) => (size) => svg(size, `<rect width="1000" height="1000" fill="${RED}"/>${place(pad, art)}`);
const white = (pad) => (size) => svg(size, place(pad, art.replace(/#0A0A0A/gi, '#fff')));
const mark = (pad) => (size) => svg(size, place(pad, art));
const flat = () => (size) => svg(size, `<rect width="1000" height="1000" fill="${RED}"/>`);

const web = ['icons', 'staff/field'].map((d) => here(`../public/${d}/`));
const native = here('../../apps/carmacars-native/assets/');
const jobs = [
  ...web.flatMap((dir) => [['icon-192.png', 192, onRed(-0.2)], ['icon-512.png', 512, onRed(-0.2)], ['icon-maskable-512.png', 512, onRed(-0.05)], ['apple-touch-icon.png', 180, onRed(-0.2)]].map(([n, s, f]) => [dir + n, s, f, false])),
  [web[0] + 'badge-96.png', 96, white(0.08), true],
  [native + 'icon.png', 1024, onRed(-0.2), false],
  [native + 'icon-background.png', 1024, flat(), false],
  [native + 'icon-foreground.png', 1024, mark(0), true]
];
for (const d of web) mkdirSync(d, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, f, transparent] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${f(size)}</body></html>`);
  await page.locator('svg').screenshot({ path: file, omitBackground: transparent });
}
await browser.close();
console.log('wrote', jobs.length, 'icons');
