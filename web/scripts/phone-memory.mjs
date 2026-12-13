#!/usr/bin/env node
// REQ-1059 (Dec 13): the phone memory budget of /cars, checked on the live site after each deploy (deploy-vps.yml) and on any
// address (BASE_URL). iPhone Safari ended the /cars tab ("A problem repeatedly occurred") when partner photos (24-megapixel
// originals) were drawn at full size in each card and copied again into every card's drive-off layers: 2.5 GB after one
// scroll. Fails when a card photo is drawn above MAX_MP megapixels, when drive-off layers exist before a tap, or when the
// photos on the page add up to more than BUDGET_MB once decoded. Read only.
import { chromium, devices } from '@playwright/test';

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const MAX_MP = 2.5;
export const BUDGET_MB = 900;

/** The verdict on what the page holds (pure: scripts/phone-memory.test lives in src/lib/car-fit.test.ts). */
export function verdict(s) {
  const fails = [];
  const big = s.images.filter((i) => i.mp > MAX_MP);
  if (big.length) fails.push(`${big.length} card photo(s) drawn above ${MAX_MP} MP, e.g. ${big[0].src} at ${big[0].nat}`);
  if (s.driveLayers > 0) fails.push(`${s.driveLayers} drive-off layer set(s) made before any tap`);
  if (s.decodedMB > BUDGET_MB) fails.push(`${s.decodedMB} MB of decoded photos (budget ${BUDGET_MB} MB)`);
  return fails;
}

async function measure() {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/cars`, { waitUntil: 'load', timeout: 60_000 });
  await p.waitForTimeout(5000);
  for (let k = 0; k < 8; k++) { await p.evaluate(() => window.scrollBy(0, 2500)); await p.waitForTimeout(1200); }
  await p.waitForTimeout(3000);
  const s = await p.evaluate(() => {
    const loaded = [...document.querySelectorAll('.car-card img')].filter((i) => i.complete && i.naturalWidth > 0);
    const images = loaded.map((i) => ({ src: (i.currentSrc || i.src).replace(/^https?:\/\/[^/]+/, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').slice(0, 100),
      nat: `${i.naturalWidth}x${i.naturalHeight}`, mp: (i.naturalWidth * i.naturalHeight) / 1e6 }));
    const decodedMB = Math.round(loaded.reduce((t, i) => t + i.naturalWidth * i.naturalHeight * 4, 0) / 1048576);
    return { cards: document.querySelectorAll('.car-card').length, images, decodedMB, driveLayers: document.querySelectorAll('.car-card .car-drive').length };
  });
  await b.close();
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await measure();
  const fails = verdict(s);
  console.log(`phone memory on ${BASE}/cars: ${s.cards} cards, ${s.images.length} photos drawn, ${s.decodedMB} MB decoded, ${s.driveLayers} drive-off sets`);
  for (const f of fails) console.log(`::error title=phone memory (/cars)::${f}`);
  process.exit(fails.length ? 1 : 0);
}
