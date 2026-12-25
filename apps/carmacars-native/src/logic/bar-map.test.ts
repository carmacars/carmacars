import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_SCREENS, barTitle, layBar, PORTAL_PAGES, portalPlan, screenPlan, type BarKey } from './bar-map.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const files = (dir: string, end: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => f.split(path.sep).join('/')).filter((f) => f.endsWith(end));
const words = (m: Record<string, string>) => Object.values(m).flatMap((v) => v.split(/\s+/).filter(Boolean));

// REQ-1323: a new screen or portal page names its header buttons in bar-map.ts, or this fails
test('REQ-1323: every screen of the app and every portal page has its header buttons, once', () => {
  const screens = files(path.join(ROOT, 'app'), '.tsx').map((f) => f.replace(/\.tsx$/, '')).filter((f) => !/(^|\/)(_layout|\+native-intent)$/.test(f));
  assert.deepEqual(screens.filter((s) => !screenPlan(s)), [], 'screens with no entry in APP_SCREENS');
  const web = path.resolve(ROOT, '../../web/src/app');
  const pages = ['admin', 'staff', 'owner', 'investor', 'account'].flatMap((p) => files(path.join(web, p), 'page.tsx').map((f) => `${p}/${f}`))
    .map((f) => f.split('/').filter((x) => !/^\(.*\)$/.test(x)).join('/').replace(/\/page\.tsx$/, ''));
  assert.ok(pages.length > 300);
  assert.deepEqual([...new Set(pages)].filter((p) => !portalPlan(`/${p.replace(/\[[^\]]+\]/g, 'x1')}`)), [], 'portal pages with no entry in PORTAL_PAGES');
  for (const m of [APP_SCREENS, PORTAL_PAGES]) { const all = words(m); assert.deepEqual(all.filter((x, i) => all.indexOf(x) !== i), [], 'named twice'); }
});

test('REQ-1323: Call is in sight wherever a screen has it, never in the menu', () => {
  const all = () => true;
  for (const p of words(PORTAL_PAGES)) for (const tab of [true, false]) assert.ok(!layBar(portalPlan(`/${p.replace(/\[[^\]]+\]/g, 'x1')}`)!, all, tab).more.some((k) => k === 'call' || k === 'callthem'), p);
  for (const s of words(APP_SCREENS)) for (const tab of [true, false]) assert.ok(!layBar(screenPlan(s)!, all, tab).more.some((k) => k === 'call' || k === 'callthem'), s);
  // a booking calls its renter; nothing that is not there leaves a hole
  const has = (...ks: BarKey[]) => (k: BarKey) => ks.includes(k);
  assert.deepEqual(layBar(portalPlan('/admin/bookings/CC-1?tab=money')!, has('callthem', 'message', 'page', 'alerts'), false), { lead: [], main: ['callthem', 'message'], more: ['alerts', 'page'] });
  assert.deepEqual(layBar(portalPlan('/admin')!, all, true), { lead: ['alerts'], main: ['search', 'call', 'create'], more: ['page', 'assistant', 'guide', 'bug'] });
  assert.deepEqual(['Check-ins and check-outs', 'Requests and offers', 'To do', 'Terms and tax'].map(barTitle), ['Check-ins', 'Requests', 'To do', 'Terms and tax']);
});
