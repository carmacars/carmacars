// The full simulation of CarmaCars (REQ-1516) on the local stack with made-up people: every page type of every portal opened and
// scrolled, every button, link, menu and form pressed, filled and sent. tool.mjs does the walking, report.mjs says what is new.
//   DATABASE_URL=... BASE_URL=http://localhost:3000 node tests/simulate/run.mjs --who admin        (walk-day.mjs has run before)
// The repository is public: the pictures of the page types (SIM_PICTURES=1) leave the machine only encrypted, and names, addresses and long numbers are taken out of what is written down.
import { createRequire } from 'node:module'; import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import path from 'node:path';
import { account, PEOPLE, PW, sql } from '../../../apps/carmacars-native/scripts/local-people.mjs';
import { ADMIN_HUBS, ADMIN_SECTIONS, hubsFor, sectionItems, STAFF_HUBS } from '../../src/features/admin/hubs.ts';
import { privateName } from '../lint/private-names.mjs'; import { addresses, routes, typeOf } from './routes.mjs'; import { kind, simulate } from './tool.mjs';
process.env.SIM_NO_SHOTS = '1'; const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const site = process.env.BASE_URL ?? 'http://localhost:3000'; const out = process.env.SIM_OUT ?? 'reports/simulate'; const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--disable-3d-apis'] }); const PORTAL = '(account|owner|investor|admin|staff|field|settings|trip|two-step|sign(?!/(agreement|driver|owner)/))';
// every page type in the code, and what the copy's emails, texts and alerts link to
const list = routes(path.resolve(import.meta.dirname, '../../src/app')); const again = () => addresses(process.env.DATABASE_URL.replace(/\/[^/]*$/, ''), list); const more = again(); mkdirSync(out, { recursive: true }); writeFileSync(path.join(out, 'carmacars-routes.json'), JSON.stringify({ name: 'carmacars', routes: list })); console.log(`${list.length} page types, ${more.length} addresses of their own, from rows and from messages`);
const had = process.env.SIM_PRESSED && existsSync(process.env.SIM_PRESSED) ? new Set(JSON.parse(readFileSync(process.env.SIM_PRESSED, 'utf8'))) : null;
for (const who of arg('who', Object.keys(PEOPLE).join(',')).split(',')) {
  const p = PEOPLE[who]; const hubs = who === 'admin' ? ADMIN_HUBS : ['cs', 'sales', 'finance', 'fleet'].includes(who) ? hubsFor(STAFF_HUBS, [who]) : [];
  const also = [...(who === 'admin' ? ADMIN_SECTIONS.flatMap((s) => sectionItems(s, hubs)).map((x) => x.href) : []), ...hubs.flatMap((h) => [...h.tabs, ...(h.actions ?? [])].map((t) => t.href))];
  const email = who === 'public' ? '' : await account(who);
  // --parts 0,1,2/12: a portal of hundreds of pages is shared out; these parts run side by side in this browser
  const [mine, of] = arg('parts', '0/1').split('/'); await Promise.all(mine.split(',').map((k) => simulate({ forget: ['cc-view-as', 'cc-view-as-ui'] /* a preview that was pressed ends with its page: after it the Admin is the Admin again */, part: [Number(k), Number(of)], browser, site, routes: list, more, again, pictures: process.env.SIM_PICTURES === '1', pressed: had, name: 'carmacars', who, out, start: p.start, also, pages: who === 'public' ? 160 : 500, within: who === 'public' ? `^/(?!${PORTAL}(/|$))` : who === 'renter' ? '^/(account|trip)(/|$)' : `^${p.start}(/|$|\\?)`,
    signIn: email ? async (page) => { await page.goto(`${site}/sign-in`); await page.waitForTimeout(1500); const f = page.locator('form:has(input[type=password])').first(); await f.locator('input[type=email]').fill(email); await f.locator('input[type=password]').fill(PW); await f.locator('button[type=submit]').click(); await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 60000 }); } : undefined
  }).catch((e) => console.log(`carmacars ${who}: stopped, ${String(e.message).split('\n')[0].slice(0, 120)}`))));
}
// a person without an account opens the links that came with the emails and texts the presses above sent (a pay link, a document to sign)
const was = new Set(more.map((x) => x.p)); const sent = again().filter((x) => x.from.startsWith('sent:') && !was.has(x.p) && !new RegExp(`^/${PORTAL}(/|$)`).test(x.p) && /\d|[A-Za-z0-9_-]{16,}/.test(x.p));
if (sent.length) await simulate({ browser, site, routes: list, more: sent, pictures: process.env.SIM_PICTURES === '1', name: 'carmacars', who: 'guest', out, start: sent[0].p, pages: 1, within: '.', sizes: [process.env.SIM_SIZES?.split(',')[0] ?? 'phone'] }).catch((e) => console.log(`carmacars guest: ${String(e.message).split('\n')[0].slice(0, 120)}`));
const clean = (v) => (typeof v !== 'string' ? v : privateName(v) ? '(a name)' : v.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(email)').replace(/\$\s?[\d,.]+/g, '$0').replace(/\d{5,}/g, '0'));
for (const f of readdirSync(out).filter((x) => x.endsWith('.json'))) { const file = path.join(out, f); const r = JSON.parse(readFileSync(file, 'utf8')); for (const x of [...(r.faults ?? []), ...(r.once ?? [])]) { x.t = clean(x.t); x.at = clean(x.at); } if (r.refused) r.refused = r.refused.map((x) => ({ ...x, p: typeOf(x.p, list) || kind(x.p) })); writeFileSync(file, JSON.stringify(r)); }
await browser.close(); await sql.end(); process.exit(0);
