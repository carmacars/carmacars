// The full simulation of CarmaCars (REQ-1516) on the local stack with made-up people: every page type of every portal opened and
// scrolled, every button, link, menu and form pressed, filled and sent. tool.mjs does the walking, report.mjs says what is new.
//   DATABASE_URL=... BASE_URL=http://localhost:3000 node tests/simulate/run.mjs --who admin        (walk-day.mjs has run before)
// The repository is public: no pictures are kept, and names, addresses and long numbers are taken out of what is written down.
import { createRequire } from 'node:module'; import { readdirSync, readFileSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import { account, PEOPLE, PW, sql } from '../../../apps/carmacars-native/scripts/local-people.mjs';
import { ADMIN_HUBS, ADMIN_SECTIONS, hubsFor, sectionItems, STAFF_HUBS } from '../../src/features/admin/hubs.ts';
import { privateName } from '../lint/private-names.mjs'; import { simulate } from './tool.mjs';
process.env.SIM_NO_SHOTS = '1'; const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const site = process.env.BASE_URL ?? 'http://localhost:3000'; const out = process.env.SIM_OUT ?? 'reports/simulate'; const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--disable-3d-apis'] }); const PORTAL = '(account|owner|investor|admin|staff|field|settings|trip|two-step|sign)';
for (const who of arg('who', Object.keys(PEOPLE).join(',')).split(',')) {
  const p = PEOPLE[who]; const hubs = who === 'admin' ? ADMIN_HUBS : ['cs', 'sales', 'finance', 'fleet'].includes(who) ? hubsFor(STAFF_HUBS, [who]) : [];
  const also = [...(who === 'admin' ? ADMIN_SECTIONS.flatMap((s) => sectionItems(s, hubs)).map((x) => x.href) : []), ...hubs.flatMap((h) => [...h.tabs, ...(h.actions ?? [])].map((t) => t.href))];
  const email = who === 'public' ? '' : await account(who);
  // --parts 0,1,2/12: a portal of hundreds of pages is shared out; these parts run side by side in this browser
  const [mine, of] = arg('parts', '0/1').split('/'); await Promise.all(mine.split(',').map((k) => simulate({ forget: ['cc-view-as', 'cc-view-as-ui'] /* a preview that was pressed ends with its page: after it the Admin is the Admin again */, part: [Number(k), Number(of)], browser, site, name: 'carmacars', who, out, start: p.start, also, pages: who === 'public' ? 160 : 500, within: who === 'public' ? `^/(?!${PORTAL}(/|$))` : who === 'renter' ? '^/(account|trip)(/|$)' : `^${p.start}(/|$|\\?)`,
    signIn: email ? async (page) => { await page.goto(`${site}/sign-in`); await page.waitForTimeout(1500); const f = page.locator('form:has(input[type=password])').first(); await f.locator('input[type=email]').fill(email); await f.locator('input[type=password]').fill(PW); await f.locator('button[type=submit]').click(); await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 60000 }); } : undefined
  }).catch((e) => console.log(`carmacars ${who}: stopped, ${String(e.message).split('\n')[0].slice(0, 120)}`))));
}
const clean = (v) => (typeof v !== 'string' ? v : privateName(v) ? '(a name)' : v.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(email)').replace(/\$\s?[\d,.]+/g, '$0').replace(/\d{5,}/g, '0'));
for (const f of readdirSync(out).filter((x) => x.endsWith('.json'))) { const file = path.join(out, f); const r = JSON.parse(readFileSync(file, 'utf8')); for (const x of [...(r.faults ?? []), ...(r.once ?? [])]) { x.t = clean(x.t); x.at = clean(x.at); } writeFileSync(file, JSON.stringify(r)); }
await browser.close(); await sql.end(); process.exit(0);
