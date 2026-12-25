// The investor Updates page (release 29): the notes' format, the order, the search and filter, and the deny list run over
// the generated data (investor material: no fleet size, utilization, insurance, costs, pay, other businesses, names,
// personal data, security weak points or incident details).   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS, DENY, denyHits, filterUpdates, forPage, parseNote, type Update } from './updates.ts';
import { pickPopup, showFor, type WnData } from '../../lib/whats-new.ts';

const data = JSON.parse(readFileSync(new URL('./updates-data.json', import.meta.url), 'utf8')) as Update[];

test('nothing in the generated data is on the deny list', () => {
  const found: string[] = [];
  for (const u of data) for (const t of [u.title, u.summary, ...u.areas.flatMap((a) => a.items)]) for (const [w, why] of denyHits(t)) found.push(`${u.release}: "${w}" (${why}) in "${t}"`);
  assert.deepEqual(found, []);
});

test('no generated update names an owner (REQ-181, names from tests/lint/private-names.mjs)', async () => {
  const { privateName } = await import('../../../tests/lint/private-names.mjs');
  const hits = data.flatMap((u) => [u.title, u.summary, ...u.areas.flatMap((a) => a.items)].map((t) => privateName(t)).filter(Boolean));
  assert.deepEqual(hits, []);
});

test('the deny list catches what investor material must never say', () => {
  for (const t of ['Almash Auto cars', 'the Blind Spot agreement', 'cars from 01 Motors', 'Turo bookings', 'Karan and Max', 'A fleet of 12 cars', '42 cars on the road',
    'utilization rose', 'occupancy', 'the insurance premium', 'insurance policy details', 'our margin', 'internal costs', 'VA pay', 'salary bands', '$1,200 a month',
    'staff commission rates', 'reach us at someone@example.test', 'call 647 555 0100', 'an XSS vulnerability', 'how the exploit worked', 'the outage of Nov 6',
    'scraper load', 'the email backlog', 'migration 0533', 'Stripe holds', 'Cloudflare Email']) assert.ok(denyHits(t).length > 0, t);
  for (const t of ['The renter portal, redesigned', 'Security hardening', 'Reliability improvements to email delivery', 'The CarmaCars app on the app stores',
    'Credit card by default, with debit and prepaid allowed per booking', 'Live November 6, 2026']) assert.deepEqual(denyHits(t), [], t);
  assert.ok(DENY.length >= 15);
});

test('a note is read with its frontmatter, its records and its items by area; a bad one is refused', () => {
  const n = parseNote('---\nrelease: r99\ntitle: Release 99\ndate: 2026-12-01\nseq: 2\nsummary: One line.\nchanges:\n  - a.md\n  - b.md\n---\n\n## Owners\n\n- An item\n- Another\n\n## Renters\n- A third\n');
  assert.deepEqual([n.release, n.date, n.seq, n.changes, n.areas.map((a) => [a.area, a.items.length])], ['r99', '2026-12-01', 2, ['a.md', 'b.md'], [['Owners', 2], ['Renters', 1]]]);
  assert.throws(() => parseNote('---\nrelease: r1\ntitle: T\ndate: soon\nsummary: S\n---\n## Owners\n- x\n'), /date/);
  assert.throws(() => parseNote('---\nrelease: r1\ntitle: T\ndate: 2026-01-01\nsummary: S\n---\n## Fleet\n- x\n'), /not an area/);
  assert.throws(() => parseNote('---\nrelease: r1\ntitle: T\ndate: 2026-01-01\n---\n## Owners\n- x\n'), /summary/);
});

test('the page shows live releases only, newest first, same-day releases by their order, areas in the fixed order', () => {
  const mk = (release: string, date: string, seq = 0) => ({ release, title: release, date, seq, summary: 's', changes: [], areas: [{ area: 'Owners' as const, items: ['o'] }, { area: 'Renters' as const, items: ['r'] }] });
  const p = forPage([mk('a', '2026-10-30'), mk('b', '2026-11-01', 1), mk('c', '2026-11-01', 2), mk('d', 'pending')]);
  assert.deepEqual(p.map((u) => u.release), ['c', 'b', 'a']);
  assert.deepEqual(p[0]!.areas.map((a) => a.area), ['Renters', 'Owners']);
  assert.ok(!('changes' in p[0]!));
  assert.deepEqual(data.map((u) => u.date), [...data.map((u) => u.date)].sort().reverse(), 'the generated data is newest first');
  for (const u of data) for (const a of u.areas) assert.ok(AREAS.includes(a.area));
});

test('search and area filter', () => {
  const r = filterUpdates(data, '', 'Owners');
  assert.ok(r.length > 0 && r.every((u) => u.areas.every((a) => a.area === 'Owners')));
  const s = filterUpdates(data, 'deposit', '');
  assert.ok(s.length > 0 && s.every((u) => u.areas.every((a) => a.items.every((i) => /deposit/i.test(`${u.title} ${u.summary} ${u.date} ${i}`)))));
  assert.deepEqual(filterUpdates(data, 'zzqx nothing', ''), []);
  const total = data.reduce((n, u) => n + u.areas.reduce((m, a) => m + a.items.length, 0), 0);
  assert.equal(filterUpdates(data, '', '').reduce((n, u) => n + u.areas.reduce((m, a) => m + a.items.length, 0), 0), total);
});

test("What's new for investors: nothing on the deny list, from the committed whats-new.json", async () => {
  const { investorFeed } = await import('./updates.ts');
  const { feedFor } = await import('../../lib/whats-new.ts');
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(readFileSync(new URL('../../generated/whats-new.json', import.meta.url), 'utf8'));
  const feed = investorFeed(feedFor(data, 'investor'));
  assert.ok(feed.length > 0, 'the feed has releases');
  for (const f of feed) for (const t of f.items.length ? f.items : [f.summary]) assert.deepEqual(denyHits(t), [], t);
  const kept = investorFeed([{ items: ['A new screen', 'Paid $5 more to Almash'], summary: 'x' }, { items: [], summary: 'Turo trips import' }]);
  assert.deepEqual(kept.map((f) => f.items), [['A new screen']]);
});

// REQ-1303: What's new on the website and in the app shares one set of rules (features/whats-new/gate.ts)
test('staff read What\'s new to the end; the others close it at any time', async () => {
  const { endReached, mayDismiss, mustRead } = await import('../whats-new/gate.ts');
  assert.deepEqual(['staff', 'admin', 'owner', 'partner', 'investor', 'renter'].map(mustRead), [true, false, false, false, false, false]);
  assert.equal(endReached(0, 300, 300), true, 'a short list is on at once');
  assert.equal(endReached(0, 300, 900), false);
  assert.equal(endReached(599.4, 300, 900), true, 'a rounded pixel short of the end');
  assert.equal(endReached(0, 0, 0), false, 'closed: no size, not read');
  assert.equal(mayDismiss({ must: true, own: false, seenEnd: false }), false);
  for (const o of [{ must: false, own: false, seenEnd: false }, { must: true, own: true, seenEnd: false }, { must: true, own: false, seenEnd: true }]) assert.equal(mayDismiss(o), true);
});

test('What\'s new waits for a call, a check-in, a signature, the kiosk and the Academy', async () => {
  const { mustWait } = await import('../whats-new/gate.ts');
  for (const p of ['/staff', '/staff/field', '/staff/bookings/CC-1', '/staff/field/check-ins', '/staff/tasks/1?x=/sign']) assert.equal(mustWait(p), false, p);
  for (const p of ['/kiosk', '/staff/bookings/CC-1/handover/j1', '/staff/bookings/CC-1/sign-now', '/staff/field/jobs/j1', '/staff/field/jobs/j1/sign-now', '/staff/field/help/CC-1/sign',
    '/staff/check-ins/1', '/staff/sign/1', '/staff/welcome', '/staff/academy/cs/x?y=1', '/staff/no-access', '/staff/meetings/1']) assert.equal(mustWait(p), true, p);
  for (const ph of ['dialing', 'starting', 'calling', 'ringing_in', 'in_call']) assert.equal(mustWait('/staff', ph), true, ph);
  assert.equal(mustWait('/staff', 'problem'), false);
});

test('Got it covers other tabs and older releases, never a newer one', async () => {
  const { covers, seenMark } = await import('../whats-new/gate.ts');
  const m = seenMark('2026-12-23', 'u20261223');
  assert.deepEqual([covers(m, '2026-12-23', 'u20261223'), covers(m, '2026-12-22', 'u20261222'), covers(m, '2026-12-24', 'u20261224'), covers(null, '2026-12-22', 'u20261222')], [true, true, false, false]);
});

test('staff who missed several releases get every line in one list; a first day keeps the short one', async () => {
  const { pickPopup, MAX_POPUP_ITEMS } = await import('../../lib/whats-new.ts');
  const rel = (d: string, n: number) => ({ date: d, seq: 0, summary: d, sections: { staff: Array.from({ length: n }, (_, i) => `${d} ${i}`), admins: Array.from({ length: n }, (_, i) => `${d} ${i}`) } });
  const d = { releases: { u1: rel('2026-12-01', 5), u2: rel('2026-12-02', 9), u3: rel('2026-12-03', 9) } };
  assert.equal(pickPopup(d, 'staff', ['u1'])!.items.length, 18);
  assert.equal(pickPopup(d, 'staff', [])!.items.length, MAX_POPUP_ITEMS);
  assert.equal(pickPopup(d, 'admin', ['u1'])!.items.length, MAX_POPUP_ITEMS);
  assert.equal(pickPopup(d, 'staff', ['u3']), null);
});

test("What's new opens again when the same day gains lines, and only then (REQ-1042)", () => {
  const day = (date: string, staff: string[]) => ({ date, seq: 0, summary: 's', sections: { staff } });
  const data: WnData = { releases: { u20261223: day('2026-12-23', ['old']), u20261224: day('2026-12-24', ['a', 'b']) } };
  assert.deepEqual(pickPopup(data, 'staff', [])?.items, ['a', 'b', 'old']);
  assert.equal(pickPopup(data, 'staff', [])?.release, 'u20261224-2');
  assert.equal(pickPopup(data, 'staff', ['u20261224-2']), null);
  assert.equal(pickPopup(data, 'staff', ['u20261224']), null, 'a day seen before the number was kept');
  assert.deepEqual(pickPopup(data, 'staff', ['u20261224-1'])?.items, ['a', 'b'], 'not the day before it');
  assert.equal(showFor(data, 'u20261224-1', 'staff')?.release, 'u20261224-2', 'an open pop-up of an older build is still marked');
});
