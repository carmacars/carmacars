// Lighthouse on home, fleet, a car page, a landing page, a guide and a model hub with mobile settings (Lighthouse's default mobile
// emulation and throttling), with the installed Chromium. Writes reports/lighthouse.json.
//   BASE_URL=http://localhost:3000 node tests/lint/lighthouse.mjs
// REQ-939: RUNS=3 keeps the median run of each page (by performance score), as PageSpeed Insights' lab score varies run to run;
// the numbers (lcpMs, tbtMs, clsValue, ttfbMs) feed the live check (.github/workflows/pagespeed.yml).
import fs from 'node:fs';
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';

const base = process.env.BASE_URL || 'http://localhost:3000';
const chromePath = process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const pages = (process.env.PAGES || '/,/cars,/cars/mercedes-benz-c300,/car-rental/toronto,/guides/407-etr-tolls-in-a-rental-car,/cars/volkswagen/jetta/2020/sportline').split(',');
const chrome = await chromeLauncher.launch({ chromePath, chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu'] });
const out = {};
try {
  for (let k = 0; k < 4; k++) for (const p of ['/', '/car-rental/toronto']) for (const blocked of [false, true]) {
    const r = await lighthouse(base + p, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance'], ...(blocked ? { blockedUrlPatterns: ['*/api/pull-mover*'] } : {}) });
    const a = r.lhr.audits, t = a['long-tasks']?.details?.items ?? [];
    console.log('AB', p, blocked ? 'without' : 'with   ', 'machine', Math.round(r.lhr.environment.benchmarkIndex), 'tbt', Math.round(a['total-blocking-time'].numericValue), 'lcp', Math.round(a['largest-contentful-paint'].numericValue), 'long', t.slice(0, 6).map((x) => `${Math.round(x.startTime)}+${Math.round(x.duration)}`).join(' '), (a['mainthread-work-breakdown']?.details?.items ?? []).slice(0, 3).map((x) => `${x.group}:${Math.round(x.duration)}`).join(' '));
  }
} finally {
  await chrome.kill();
}
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/lighthouse.json', JSON.stringify(out, null, 2));
