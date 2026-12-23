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
  for (const p of pages) {
    const runs = [];
    for (let i = 0; i < Math.max(1, Number(process.env.RUNS) || 1); i++) {
      runs.push(await lighthouse(base + p, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }));
    }
    runs.sort((x, y) => (x.lhr.categories.performance.score ?? 0) - (y.lhr.categories.performance.score ?? 0));
    const r = runs[Math.floor(runs.length / 2)];
    const c = r.lhr.categories; const a = r.lhr.audits;
    out[p] = {
      machine: Math.round(r.lhr.environment?.benchmarkIndex ?? 0), // how fast this runner is: a low number makes tbtMs high on the same page
      performance: Math.round(c.performance.score * 100), accessibility: Math.round(c.accessibility.score * 100),
      bestPractices: Math.round(c['best-practices'].score * 100), seo: Math.round(c.seo.score * 100),
      lcpMs: Math.round(a['largest-contentful-paint'].numericValue), tbtMs: Math.round(a['total-blocking-time'].numericValue),
      clsValue: Number((a['cumulative-layout-shift'].numericValue ?? 0).toFixed(3)), ttfbMs: Math.round(a['server-response-time']?.numericValue ?? 0),
      lcpElement: (a['largest-contentful-paint-element']?.details?.items?.flatMap((x) => x.items ?? [x]).find((x) => x.node)?.node?.selector ?? '').slice(0, 120),
      // the heaviest images to fix (address, bytes that could be saved) and the scripts that block the main thread longest
      images: (a['image-delivery-insight']?.details?.items ?? []).slice(0, 8).map((x) => `${Math.round((x.wastedBytes ?? 0) / 1024)} KiB ${String(x.url ?? x.node?.snippet ?? '').slice(0, 160)}`),
      scripts: (a['bootup-time']?.details?.items ?? []).slice(0, 5).map((x) => `${Math.round(x.total)} ms ${String(x.url).slice(-90)}`),
      lcp: a['largest-contentful-paint'].displayValue, cls: a['cumulative-layout-shift'].displayValue, tbt: a['total-blocking-time'].displayValue, fcp: a['first-contentful-paint'].displayValue,
      failed: Object.values(a).filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode !== 'informative' && x.scoreDisplayMode !== 'manual' && x.scoreDisplayMode !== 'notApplicable').map((x) => `${x.id} ${x.displayValue ?? ''}`.trim()).slice(0, 12)
    };
    console.log(p, JSON.stringify(out[p]));
  }
} finally {
  await chrome.kill();
}
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/lighthouse.json', JSON.stringify(out, null, 2));
