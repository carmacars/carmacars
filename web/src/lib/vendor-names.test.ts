import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error a plain script, no types
import { VENDOR, BOARD_VENDOR, check, sentences } from '../../../scripts/check-vendor-names.mjs';
// @ts-expect-error a plain script, no types
import { neutral } from '../../scripts/requirements-board.mjs';
// @ts-expect-error a plain script, no types
import { safeSqlDetail } from '../../../scripts/req-live-safe.mjs';

// REQ-1296: the live audit's log is public, so no database value reaches it.
test('live audit: a database check prints true, false, null or an error code, never a value', () => {
  assert.equal(safeSqlDetail('error: invalid input syntax for type integer: "Sam Example $1,647.26"'), 'error (its text is hidden: this log is public)');
  assert.equal(safeSqlDetail('returned Sam Example'), 'error (its text is hidden: this log is public)');
  for (const d of ['returned false', 'returned null', 'error 42703']) assert.equal(safeSqlDetail(d), d);
  assert.match(readFileSync(new URL('../../../scripts/req-live-audit.mjs', import.meta.url), 'utf8'), /detail: safeSqlDetail\(o\.detail\)/);
});

// REQ-198: customers and staff never read the name of a software vendor.
test('vendor names: flags the company, not the verb', () => {
  for (const s of ['Sent with Resend', 'Your emails go through Cloudflare', 'We are on Supabase', 'Resend emails are paused']) assert.ok(VENDOR.test(s), s);
  for (const s of ['Resend email', 'Please resend a document', 'Resend the invoice to the owner']) assert.ok(!VENDOR.test(s), s);
});
test('vendor names: code inside a template literal is not a sentence', () => {
  assert.deepEqual(sentences('const u = `${env.SUPABASE_URL}/auth/v1`;'), []);
  assert.equal(sentences('const m = "Hosted on Supabase today";').length, 1);
});
test('vendor names: no email template or screen text in the repository names a vendor', () => {
  assert.deepEqual(check(), []);
});
test('vendor names: the progress board writes neutral words for the services', () => {
  assert.equal(neutral('Every text goes from our company number through Quo'), 'Every text goes from our company number through the phone service');
  assert.equal(neutral('Stripe dispute pack'), 'Card processor dispute pack');
  assert.equal(neutral('Stop paying for hosted Supabase'), 'Stop paying for hosted database');
  assert.equal(neutral('web integrations/photos/gemini.ts reports it'), 'web integrations/photos/ai-model.ts reports it');
  assert.equal(neutral('Quote Desk shows current quotes'), 'Quote Desk shows current quotes');
  assert.equal(neutral('iCal invites'), 'iCal invites');
  for (const s of ['Find why Gemini fails', 'Google review points', 'A Twilio line', 'Helcim only is rejected', 'via Resend', 'Cloudflare Workers', 'Airwallex account', 'Amazon SES'])
    assert.ok(!BOARD_VENDOR.test(neutral(s)), s);
});

// REQ-1149: the live audit reads every Asked line, and lists each request not started a day after it was asked
// @ts-expect-error a plain script, no types
import { askedAt, staleReqs, staleLine } from '../../../scripts/req-asked.mjs';
// @ts-expect-error a plain script, no types
import { fleetCarSlug } from '../../../scripts/req-live-car.mjs';
test('owner requests: every Asked date format parses, and stale requests are listed', () => {
  const iso = (s: string) => (askedAt(s) as Date | null)?.toISOString() ?? null;
  assert.equal(iso('Dec 13 2026 21:18 UTC (Abbas, via the coordinator)'), '2026-12-13T21:18:00.000Z');
  assert.equal(iso('Nov 25'), '2026-11-25T00:00:00.000Z');
  assert.equal(iso('Oct 31 (chat turns 1820, 1822)'), '2026-10-31T00:00:00.000Z');
  assert.equal(iso('Dec 4 3:31 PM (thread "Add partner inventory to Sales")'), '2026-12-04T15:31:00.000Z');
  assert.equal(iso('early Nov (chat turn 3002)'), '2026-11-01T00:00:00.000Z');
  assert.equal(iso('Oct 2026 (T2, T12)'), '2026-10-01T00:00:00.000Z');
  assert.equal(iso('marked later'), null);
  assert.equal(iso('soon'), null);
  const now = new Date('2026-12-13T22:00:00Z');
  const items = [
    { id: 'REQ-1', title: 'a', status: 'not started', asked: 'Dec 10 2026 10:00 UTC', live_checks: [] },
    { id: 'REQ-2', title: 'b', status: 'not started', asked: 'Dec 13 2026 21:18 UTC', live_checks: [] },
    { id: 'REQ-3', title: 'c', status: 'in progress', asked: 'Dec 1', live_checks: [] },
    { id: 'REQ-4', title: 'd', status: 'in progress', asked: 'Dec 1', live_checks: [] },
    { id: 'REQ-5', title: 'e', status: 'in progress', asked: 'Dec 1', live_checks: ['owner sign the lease'] },
    { id: 'REQ-6', title: 'f', status: 'done', asked: 'Dec 1', live_checks: [] }];
  const changed = new Map([['REQ-3', new Date('2026-12-11T00:00:00Z')], ['REQ-4', new Date('2026-12-13T12:00:00Z')], ['REQ-5', new Date('2026-12-01T00:00:00Z')]]);
  assert.deepEqual(staleReqs(items, now, changed).map(staleLine), ['STALE REQ-3 in progress 12d unchanged 2d', 'STALE REQ-1 not started 3d']);
});

// REQ-306, REQ-697 (Dec 14): "{car}" in a live check is a car of the fleet, never a make page such as /cars/alfa-romeo
test('live audit: {car} is the first car of the fleet, not a make', () => {
  const ld = '<script type="application/ld+json">{"@graph":[{"@type":"BreadcrumbList"},{"@type":"ItemList","name":"CarmaCars fleet","itemListElement":[{"@type":"ListItem","position":1,"url":"https://carmacars.ca/cars/2022-toyota-corolla-le","name":"2022 Toyota Corolla"}]}]}</script>';
  const makes = '<a href="/cars/alfa-romeo">Alfa Romeo</a><a href="/cars/land-rover">Land Rover</a>';
  assert.equal(fleetCarSlug(makes + ld), '2022-toyota-corolla-le');
  assert.equal(fleetCarSlug(makes + '<a href="/cars/2021-honda-civic">Civic</a>'), '2021-honda-civic');
  assert.equal(fleetCarSlug(makes), null);
});

// Almash REQ-042: no document the partner reads names the owner's other businesses.
// @ts-expect-error a plain script, no types
import { hitsIn, check as checkPartnerDocs } from '../../../scripts/check-partner-docs.mjs';
test('partner docs: the brand names and domains are found, the English words are not', () => {
  for (const s of ['the Almash kit', 'see boook.ca', 'Ajar uRent', 'a BuyBack offer', 'buybackprogram.ca', 'Clean Guys crew', 'TokenRocket', 'piggybank.cards', 'AdRunners', 'zillions.ink', 'ajar.rent'])
    assert.equal(hitsIn(s).length, 1, s);
  for (const s of ['the door was ajar', 'the owner buyback of the car'])
    assert.equal(hitsIn(s).length, 0, s);
});
test('partner docs: no document in the scanned set names another business', () => {
  assert.deepEqual(checkPartnerDocs(), []);
});

// REQ-530: the progress board lists every requirement, and no not-done item lacks a reason. The 21 below had none on Dec 22
// 2026; the list only shrinks (give the item a Proof line that says why it is not done, then delete its id here).
const NO_REASON_YET = new Set(['REQ-120', 'REQ-122', 'REQ-125', 'REQ-212', 'REQ-270', 'REQ-291', 'REQ-302', 'REQ-334', 'REQ-526', 'REQ-527', 'REQ-529', 'REQ-538',
  'REQ-1237']);
test('progress board: lists every requirement; each not-done item has a reason (REQ-530)', () => {
  const board = JSON.parse(readFileSync(new URL('../generated/requirements-board.json', import.meta.url), 'utf8')) as Array<{ id: string; status: string; reason: string }>;
  const reqs = JSON.parse(readFileSync(new URL('../../../docs/owner/requirements.json', import.meta.url), 'utf8')) as Array<{ id: string }>;
  const ids = new Set(board.map((b) => b.id));
  assert.deepEqual(reqs.filter((r) => !ids.has(r.id)).map((r) => r.id), []);
  const bare = board.filter((b) => b.status !== 'done' && !String(b.reason ?? '').trim()).map((b) => b.id);
  assert.deepEqual(bare.filter((id) => !NO_REASON_YET.has(id)), [], 'a new not-done item has no reason: add a Proof line');
  assert.deepEqual([...NO_REASON_YET].filter((id) => !bare.includes(id)), [], 'these now have a reason: delete them from NO_REASON_YET');
});

// REQ-286: each click on the owner's laptop list says the page, the button and what happens after it
test('laptop list: every owner click names its page, its button and what happens after (REQ-286)', () => {
  const md = readFileSync(new URL('../../../docs/owner/laptop.md', import.meta.url), 'utf8');
  const clicks = (md.split(/^## /m).find((x) => x.startsWith('Abbas clicks')) ?? '').split('\n').filter((l) => /^\d+\. /.test(l));
  assert.ok(clicks.length > 0, 'the list "Abbas clicks" is missing');
  const unclear = clicks.filter((l) => !/Page: https:\/\//.test(l) || (l.match(/\*\*[^*]+\*\*/g) ?? []).length < 2 || !/After: /.test(l));
  assert.deepEqual(unclear.map((l) => l.slice(0, 60)), []);
});
