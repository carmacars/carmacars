// The Sales lead list (0950): the claim line, the lead's state, contact links, the list query and the dashboard words.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { age, CALL_RESULTS, followUpAt, followUpFor, BEFORE_TODAY_FILTER, bulkFilter, bulkWords, claimPaceWords, claimWords, contactLinks, contextLine, heatWords, holdWords, HISTORY_LABEL, listQuery, minutes, owedWords, pct, phoneMasked, phoneOwner, signalGroup, stateOf, type LeadClaim, type LeadHold } from './model.ts';
import { taskHref, adminTaskHref, type Task } from '../va/tasks.ts';
import { intentChips } from '../intent/model.ts';

const now = Date.parse('2026-11-08T15:00:00Z');
const claim = (mine: boolean, min = 10): LeadClaim => ({ by: 'u', name: 'Val Sales', since: '2026-11-08T14:55:00Z', until: new Date(now + min * 60_000).toISOString(), cap: new Date(now + 55 * 60_000).toISOString(), mine });

test('claim line: mine says until when and that contacts add time; another person\'s locks the buttons', () => {
  const m = claimWords(claim(true), now);
  assert.equal(m.mine, true); assert.equal(m.locked, false);
  assert.match(m.text ?? '', /^Yours until 10:10 am \(10 min\)\. Each call, text, email, note or visit to this page adds time\.$/);
  const o = claimWords(claim(false), now);
  assert.deepEqual([o.mine, o.locked, o.text], [false, true, 'Val Sales is on it until 10:10 am']);
});

test('claim line: a claim that ran out is no claim', () => {
  assert.deepEqual(claimWords(claim(false, -1), now), { text: null, mine: false, locked: false });
  assert.deepEqual(claimWords(null, now), { text: null, mine: false, locked: false });
});

test('state: won and lost first, then handled, the outcome, new or open', () => {
  assert.equal(stateOf({ outcome: 'won', handled_at: 'x', status: 'converted', new: false }), 'Won');
  assert.equal(stateOf({ outcome: null, handled_at: null, status: 'closed', new: false }), 'Lost');
  assert.equal(stateOf({ outcome: null, handled_at: 'x', status: 'contacted', new: false }), 'Handled');
  assert.equal(stateOf({ outcome: 'call_booked', handled_at: null, status: 'contacted', new: false }), 'Call booked');
  assert.equal(stateOf({ outcome: null, handled_at: null, status: 'new', new: true }), 'New');
});

test('contact links: tel, sms and mailto, or none', () => {
  assert.deepEqual(contactLinks({ phone: '+1 (416) 555-0142', email: 'a@example.test' }), { call: 'tel:+14165550142', text: 'sms:+14165550142', email: 'mailto:a@example.test' });
  assert.deepEqual(contactLinks({ phone: null, email: null }), { call: null, text: null, email: null });
  // REQ-1280: no staff Email opens the person's own mail app: the lead's sends from CarmaCars, the tables open the lead
  for (const f of ['LeadActions.tsx', '../games/GameLeads.tsx', '../capture/CapturedContacts.tsx', '../../app/staff/owners/[id]/page.tsx'])
    assert.doesNotMatch(readFileSync(join(import.meta.dirname, f), 'utf8'), /mailto:\$\{|href=\{links\.email\}/, f);
});

test('list query: only known values reach the database; the fixed type wins', () => {
  assert.deepEqual(listQuery({ type: 'owner', status: 'claimed', age: '7', mine: '1', q: 'sam', sort: 'oldest', page: '2' }),
    { type: 'owner', status: 'claimed', age: 7, mine: true, q: 'sam', sort: 'oldest', offset: 50, limit: 50 });
  assert.deepEqual(listQuery({ type: 'nope', status: 'drop table', age: 'x', assigned: 'nobody', sort: 'random' }), { limit: 50 });
  assert.equal(listQuery({ type: 'renter' }, 'owner').type, 'owner');
});

test('words: age, percentages and minutes', () => {
  assert.equal(age(new Date(now - 30_000).toISOString(), now), 'just now');
  assert.equal(age(new Date(now - 12 * 60_000).toISOString(), now), '12 min ago');
  assert.equal(age(new Date(now - 3 * 3_600_000).toISOString(), now), '3 h ago');
  assert.equal(age(new Date(now - 3 * 86_400_000).toISOString(), now), '3 days ago');
  assert.equal(pct(33, 3), '33%'); assert.equal(pct(0, 0), '-');
  assert.equal(minutes(null), '-'); assert.equal(minutes(4), '4 min'); assert.equal(minutes(75), '1 h 15 min');
});

test('tasks about a lead open that lead (the new owner program enquiry and the others)', () => {
  const t = { id: 't', task_type: 'owner_lead', title: 'New owner program enquiry', queue: 'sales', priority: 'normal', status: 'open', due_at: null, created_at: '2026-11-08T00:00:00Z', related_table: 'leads', related_id: 'abc' } as Task;
  assert.equal(taskHref(t), '/staff/sales-leads/abc');
  assert.equal(adminTaskHref(t), '/admin/sales-leads/abc');
  assert.equal(taskHref({ ...t, task_type: 'enquiry' }), '/staff/sales-leads/abc');
});

test('the alerts and pages use the same lead address', () => {
  const sql = readFileSync(join(import.meta.dirname, '../../../../supabase/migrations/0950_r35y_sales_leads.sql'), 'utf8');
  assert.match(sql, /'\/admin\/sales-leads' else '\/staff\/sales-leads'/);
  for (const p of ['admin/sales-leads/[id]/page.tsx', 'staff/sales-leads/[id]/page.tsx']) assert.ok(readFileSync(join(import.meta.dirname, '../../app', p), 'utf8').includes('SalesLead'), p);
  // REQ-152: the old owner leads page opens All leads
  assert.ok(readFileSync(join(import.meta.dirname, '../../app/staff/owner-leads/page.tsx'), 'utf8').includes("'/staff/sales-leads'"));
});

test('1152: the claiming limits in words: held of the most, and the next claim in mm:ss', () => {
  const at = Date.parse('2026-11-09T15:00:00Z');
  assert.equal(claimPaceWords({ held: 1, max: 3, nextAt: '2026-11-09T15:04:05Z', cooldown: 5, paced: true }, at), 'you hold 1 of 3 · next claim in 4:05');
  assert.equal(claimPaceWords({ held: 0, max: 3, nextAt: null, cooldown: 5, paced: true }, at), 'you hold 0 of 3 · one claim every 5 min');
  assert.match(claimPaceWords({ held: 3, max: 3, nextAt: null, cooldown: 5, paced: true }, at), /^you hold 3 of 3 \(the most: close or unclaim one/);
  assert.equal(claimPaceWords({ held: 4, max: 3, nextAt: '2026-11-09T15:04:05Z', cooldown: 5, paced: false }, at), 'you hold 4');
  assert.equal(claimPaceWords({ held: 2, max: 4, nextAt: null, cooldown: 0, paced: true, winsToNext: 1 }, at), 'you hold 2 of 4 · 1 more win for one more');
  assert.equal(claimPaceWords({ held: 2, max: 4, nextAt: null, cooldown: 0, paced: true, winsToNext: 3 }, at), 'you hold 2 of 4 · 3 more wins for one more');
});

const hold = (mine: boolean, locked: boolean, min = 10): LeadHold => ({ by: 'u', name: 'Sam Cs', first_name: 'Sam', role: 'cs', role_label: 'Customer service', since: '2026-11-08T14:55:00Z', until: new Date(now + min * 60_000).toISOString(), mine, locked });

test('2320: the hold line names the first name, the role and the time; it locks Sales, not the holder', () => {
  assert.deepEqual(holdWords(hold(false, true), now), { text: 'Being handled by Sam (Customer service) until 10:10 am', mine: false, locked: true });
  assert.deepEqual(holdWords({ ...hold(false, true), role: 'fleet', role_label: 'Fleet' }, now).text, 'Being handled by Sam (Fleet) until 10:10 am');
  const m = holdWords(hold(true, false), now);
  assert.equal(m.mine, true); assert.equal(m.locked, false); assert.match(m.text ?? '', /^You are handling this lead until 10:10 am/);
  assert.equal(holdWords(hold(false, false), now).locked, false);   // other customer service staff and Admins may still work it
});

test('2320: an ended or missing hold is no hold; the log words exist', () => {
  assert.deepEqual(holdWords(hold(false, true, -1), now), { text: null, mine: false, locked: false });
  assert.deepEqual(holdWords(null, now), { text: null, mine: false, locked: false });
  assert.deepEqual(holdWords(undefined, now), { text: null, mine: false, locked: false });
  for (const a of ['hold', 'hold_extend', 'hold_end']) assert.ok(HISTORY_LABEL[a], a);
});

// ---------------------------------------------------------------- 2411: the person behind the lead, bulk assignment
test('2411: the person in one line: account, bookings, licence verified (never a number), leads', () => {
  const account = { renter: true, has_sign_in: true, email_confirmed: true, identity_status: 'verified', licence_verified: true, blocked: false, since: null };
  assert.equal(contextLine({ account, counts: { bookings: 2, leads: 1 } }), 'Has an account · 2 bookings · licence verified · 1 lead');
  assert.equal(contextLine({ account: { ...account, has_sign_in: false, licence_verified: false, blocked: true }, counts: { bookings: 1, leads: 3 } }), 'Known renter · 1 booking · licence not verified · blocked · 3 leads');
  assert.equal(contextLine({ account: { ...account, renter: false, has_sign_in: false }, counts: { bookings: 0, leads: 1 } }), 'Not a renter yet · 0 bookings · 1 lead');
});

test('2411: money owed in words, or nothing', () => {
  const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
  assert.equal(owedWords(null, fmt), null);
  assert.equal(owedWords({ owed_cents: 0, rental_cents: 0, charges_cents: 0, overdue: false }, fmt), null);
  assert.equal(owedWords({ owed_cents: 15000, rental_cents: 10000, charges_cents: 5000, overdue: true }, fmt), '$150.00 owed ($100.00 rental, $50.00 charges after a rental), overdue');
});

test('2411: signals fall in groups (talk, site, money, lead); an unknown kind is a site signal', () => {
  for (const t of ['call', 'text', 'whatsapp', 'chat', 'email']) assert.equal(signalGroup(t), 'talk', t);
  for (const t of ['visit', 'car_view', 'quote_seen', 'offer_viewed', 'pay_viewed', 'email_link_opened']) assert.equal(signalGroup(t), 'site', t);
  for (const t of ['booking', 'rented', 'cancelled', 'review']) assert.equal(signalGroup(t), 'money', t);
  assert.equal(signalGroup('lead'), 'lead'); assert.equal(signalGroup('something_new'), 'site');
});

test('2411: the bulk filter is the list filter without the page, sort or Mine; the one press is unassigned and before today', () => {
  assert.deepEqual(bulkFilter({ status: 'unclaimed', source: 'Live chat', age: '30', assigned: 'none', q: 'suv', sort: 'oldest', page: '3', mine: '1' }),
    { status: 'unclaimed', source: 'Live chat', age: 30, assigned: 'none', q: 'suv' });
  assert.deepEqual(bulkFilter({ type: 'renter' }, 'owner'), { type: 'owner' });
  assert.deepEqual({ ...BEFORE_TODAY_FILTER }, { before_today: true, assigned: 'none', status: 'unclaimed' });
});

test('2411: bulk results in words: preview, assigned, already assigned, left for the next press, the pool', () => {
  assert.equal(bulkWords({ preview: true, matched: 0, cap: 500 }), 'No open lead matches.');
  assert.equal(bulkWords({ preview: true, matched: 3, cap: 500 }), '3 leads match.');
  assert.equal(bulkWords({ preview: true, matched: 620, cap: 500 }), '620 leads match. 500 go each time you press; press again for the rest.');
  assert.equal(bulkWords({ matched: 620, changed: 499, unchanged: 1, left: 120, cap: 500, to_name: 'Val Sales' }), '499 leads assigned to Val Sales. 1 lead already was. 120 leads left: press again.');
  assert.equal(bulkWords({ matched: 1, changed: 1, cap: 500, pool: true }), '1 lead back in the pool.');
  assert.equal(HISTORY_LABEL.assign, 'Assigned by an Admin to');
});

test('2411: the lead page and the cards carry the person; the database never sends a licence number', () => {
  const pages = readFileSync(join(import.meta.dirname, 'pages.tsx'), 'utf8');
  assert.match(pages, /'lead_context'/);
  assert.match(readFileSync(join(import.meta.dirname, 'LeadList.tsx'), 'utf8'), /<RenterToggle /);
  const sql = readFileSync(join(import.meta.dirname, '../../../../supabase/migrations/2411_r40_leads.sql'), 'utf8');
  const ctx = sql.slice(sql.indexOf('create or replace function app.lead_context('), sql.indexOf('create or replace function app.lead_context_open('));
  for (const banned of ['licence_number', 'date_of_birth', 'card_last4', 'payment_methods', 'sin']) assert.ok(!new RegExp(`\\b${banned}\\b`).test(ctx), banned);
});

// 2870: an Admin shows a lead's phone to its salesperson (the claim holder when nobody is assigned); masked means the dots
test('lead phone: masked, and who Show the phone goes to', () => {
  assert.equal(phoneMasked('(905) \u2022\u2022\u2022-\u2022\u202271'), true);
  assert.equal(phoneMasked('905-555-0171'), false);
  assert.equal(phoneMasked(null), false);
  const claim = { by: 'c1', name: 'Cora', since: '', until: '', cap: '', mine: false } as LeadClaim;
  assert.deepEqual(phoneOwner({ assigned_to: 'a1', assigned_name: 'Ana', claim }), { id: 'a1', name: 'Ana' });
  assert.deepEqual(phoneOwner({ assigned_to: null, assigned_name: null, claim }), { id: 'c1', name: 'Cora' });
  assert.equal(phoneOwner({ assigned_to: null, assigned_name: null, claim: null }), null);
  // the lead page, the cards and the To do of the ask all carry it
  assert.match(readFileSync(join(import.meta.dirname, 'LeadActions.tsx'), 'utf8'), /<LeadPhoneAccess /);
  assert.match(readFileSync(join(import.meta.dirname, 'LeadList.tsx'), 'utf8'), /<PhoneValue /);
  assert.match(readFileSync(join(import.meta.dirname, '../admin/todo/registry.tsx'), 'utf8'), /lead_phone_ask:/);
  assert.match(readFileSync(join(import.meta.dirname, '../../app/admin/renters/ExpiredOfferLeads.tsx'), 'utf8'), /<LeadPhoneAccess /);
});

test('REQ-152: the merged lead pages open All leads, the type chip set and the old filters kept', async () => {
  const { movedLeads } = await import('./model.ts');
  assert.equal(movedLeads('/admin/sales-leads', { view: 'leads', q: 'Jane', status: 'new' }, 'owner'), '/admin/sales-leads?type=owner&q=Jane&status=new');
  assert.equal(movedLeads('/staff/sales-leads', {}), '/staff/sales-leads');
  assert.equal(movedLeads('/staff/sales-leads', { tab: 'x', type: 'renter' }, 'owner'), '/staff/sales-leads?type=owner');
  const { STAFF_HUBS, ADMIN_HUBS } = await import('../admin/hubs.ts');
  const hrefs = [...STAFF_HUBS, ...ADMIN_HUBS].flatMap((h) => h.tabs.map((t) => t.href));
  for (const gone of ['/staff/leads', '/staff/owner-leads', '/admin/owners?view=leads']) assert.ok(!hrefs.includes(gone), gone);
  const t = { id: 't', task_type: 'owner_intake' } as unknown as Task;
  assert.equal(taskHref(t), '/staff/owner-pipeline');
  assert.equal(taskHref({ ...t, task_type: 'lost_property' }), '/staff/sales-leads');
});

import { isBusy } from './busy.ts';
import { GAMES, JAR_MAX, JAR_MIN, jarCookies, jarRound, jarVerdict } from '../games/rules.ts';
import { bucketLabel, listDays, rangeOf, share } from '../leads-dashboard/model.ts';
import { LEAD_SORTS } from './model.ts';
import { LISTS, isListId } from '../../lib/lists.ts';
import { addressSort, listFields, newestFirst, resolveSort, sortItems, sortOptions, sortRows, sqlOrder, valuesOf, withSort } from '../../lib/sort.ts';
import { unfilteredCarLists, unorderedLists } from '../../../tests/lint/component-rules.mjs';
test('BR-460: a busy database is not a missing lead', () => {
  assert.equal(isBusy(new Error('The system was busy and nothing was changed. Try again in a moment. If it happens again, tell the office: reference E-02AGOT.')), true);
  assert.equal(isBusy(new Error('Timed out acquiring connection from connection pool.')), true);
  assert.equal(isBusy(new Error('Lead not found')), false);
  assert.equal(isBusy('x'), false);
});

test('BR-460: the lead page starts its three reads together, and only a missing lead is a 404', () => {
  const src = readFileSync(join(import.meta.dirname, 'pages.tsx'), 'utf8');
  const lead = src.slice(src.indexOf('export async function SalesLeadPage'));
  const all = lead.slice(lead.indexOf('Promise.all(['), lead.indexOf(']);'));
  for (const read of ["'sales_lead'", "'intent'", "'lead_context'"]) assert.ok(all.includes(read), `${read} is read inside the one Promise.all`);
  assert.ok(lead.includes('isBusy(e)'), 'a busy database is rethrown, not turned into notFound');
});

test('REQ-215 (7041): each intent chip names where it came from; a score made before 7041 shows the chip alone', () => {
  const chips = intentChips({ signals: { budget: { amount_cents: 50000, per: 'week' }, car_class: 'suv', duration_days: 14 },
    from: { budget: { from: 'call' }, car_class: { from: 'site' }, duration_days: { from: 'call' } } });
  assert.deepEqual(chips.map((c) => `${c.text} ${c.from}`), ['$500/week from a call', 'SUV from cars viewed on the site', '2 weeks from a call']);
  assert.deepEqual(intentChips({ signals: { car_class: 'suv' } }).map((c) => c.from), [null]);
});

test('REQ-716: a busy read keeps the person\'s last good list (5 minutes), any other error still fails', async () => {
  const { keptReader } = await import('./busy.ts');
  let t = Date.parse('2026-12-03T07:20:00Z');
  const read = keptReader<string[]>(() => t);
  const busy = () => Promise.reject(new Error('The system was busy and nothing was changed. Try again in a moment.'));
  assert.deepEqual(await read('u1:all', async () => ['a', 'b']), { data: ['a', 'b'], keptAt: null });
  t += 60_000;
  assert.deepEqual(await read('u1:all', busy), { data: ['a', 'b'], keptAt: Date.parse('2026-12-03T07:20:00Z') });
  await assert.rejects(read('u2:all', busy), /busy/);
  await assert.rejects(read('u1:all', () => Promise.reject(new Error('Lead not found'))), /not found/);
  t += 5 * 60_000;
  await assert.rejects(read('u1:all', busy), /busy/);
});

// REQ-1250 (cookie jar) and REQ-1249/1254 (Leads dashboard ranges): folded here, the unit file budget is full.

// 7343 (REQ-1250): the cookie jar. Every guess wins the drawn prize, so the rules only fix what is shown.
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

test('the cookie jar is a game of its own, after the gas pump, as the database lists it', () => {
  assert.equal(GAMES[GAMES.length - 1], 'jar');
  assert.equal(new Set(GAMES).size, GAMES.length);
});

test('a jar holds between the minimum and the maximum, and the three guesses are different, in order, with the right one among them', () => {
  for (let s = 1; s <= 500; s++) {
    const r = jarRound(seeded(s));
    assert.ok(r.count >= JAR_MIN && r.count <= JAR_MAX, `count ${r.count}`);
    assert.equal(r.choices.length, 3);
    assert.ok(r.choices[0]! < r.choices[1]! && r.choices[1]! < r.choices[2]!, r.choices.join(','));
    assert.ok(r.choices.includes(r.count));
    assert.ok(r.choices[0]! > 0);
  }
  assert.equal(jarRound(() => 0).count, JAR_MIN);
  assert.equal(jarRound(() => 0.999999).count, JAR_MAX);
});

test('the words after a guess: spot on, close (within 10 percent) or not quite', () => {
  assert.equal(jarVerdict(60, 60), 'spot');
  assert.equal(jarVerdict(64, 60), 'close');
  assert.equal(jarVerdict(54, 60), 'close');
  assert.equal(jarVerdict(40, 60), 'off');
  assert.equal(jarVerdict(26, 24), 'close');
});

test('one cookie for each in the count, all inside the jar', () => {
  for (const n of [JAR_MIN, 50, JAR_MAX]) {
    const c = jarCookies(n, seeded(n));
    assert.equal(c.length, n);
    for (const k of c) assert.ok(k.x >= 6 && k.x <= 94 && k.y >= 0 && k.y <= 100, `${k.x},${k.y}`);
  }
});


// REQ-1249: today, 7, 30, 90 days and all time. The database falls back to 30 for anything else, so does the page.
test('the range comes from the query string, and anything else is 30 days', () => {
  for (const r of ['today', '7', '30', '90', 'all']) assert.equal(rangeOf(r), r);
  for (const r of [undefined, '', '365', 'week', '7; drop table']) assert.equal(rangeOf(r), '30');
});
test('the claim list follows the range', () => {
  assert.deepEqual(['today', '7', '30', '90', 'all'].map((r) => listDays(rangeOf(r))), [1, 7, 30, 90, 730]);
});
test('bucket labels: the hour, the day, the month', () => {
  assert.equal(bucketLabel('2026-12-03T00:00', 'hour'), '12 am');
  assert.equal(bucketLabel('2026-12-03T14:00', 'hour'), '2 pm');
  assert.equal(bucketLabel('2026-12-03T12:00', 'hour'), '12 pm');
  assert.equal(bucketLabel('2026-12-03T00:00', 'day'), 'Dec 3');
  assert.equal(bucketLabel('2026-02-01T00:00', 'month'), 'Feb 2026');
});
test('a share is a whole percent, and a dash when there is nothing to divide by', () => {
  assert.equal(share(1, 3), '33%');
  assert.equal(share(0, 0), '-');
});

// ---------------------------------------------------------------- REQ-1336: every list newest first, and the choice remembered
test('lists: each of them opens newest first by its own date, whatever order the rows came in, and offers Oldest first', () => {
  assert.ok(Object.keys(LISTS).length > 150);
  for (const [list, by] of Object.entries(LISTS)) {
    const rows = ['2026-03-02', '2026-01-05', '2026-06-30', '2026-02-11'].map((d, i) => ({ id: i, [by]: d, name: `n${i}` }));
    const f = listFields(rows, by), options = sortOptions(f);
    assert.ok(options.includes('newest') && options.includes('oldest'), list);
    const shown = (address: string | null, saved = {}) => sortItems(rows, resolveSort(address, saved, list, options, 'newest'), (r) => valuesOf(r, f)).map((r) => r.id);
    assert.deepEqual(shown(null), [2, 0, 3, 1], list);
    assert.deepEqual(shown(null, { [list]: 'oldest' }), [1, 3, 0, 2], `${list}: the saved choice`);
    assert.deepEqual(shown('newest', { [list]: 'oldest' }), [2, 0, 3, 1], `${list}: the address wins`);
  }
  assert.equal(isListId('payments'), true);
  for (const x of ['toString', 'nope', 7, null]) assert.equal(isListId(x), false);
});
test('lists: the address sorts the page or one list; a sort the list does not offer is ignored', () => {
  assert.equal(addressSort('oldest', 'payments'), 'oldest');
  assert.equal(addressSort('oldest.refunds_az', 'refunds'), 'oldest');
  assert.equal(addressSort('oldest.refunds', 'payments'), null);
  assert.equal(withSort('oldest.refunds_az.payments', 'payments', 'newest'), 'oldest.refunds_newest.payments');
  assert.equal(withSort('az', 'payments', 'oldest'), 'az_oldest.payments');
  assert.equal(withSort('drop.x', 'payments', 'oldest'), 'oldest.payments');
  assert.equal(resolveSort('priority', { payments: 'active' }, 'payments', ['newest', 'oldest'], 'newest'), 'newest');
  assert.deepEqual(sqlOrder('oldest', { created: 'opened_at' }), { order: 'opened_at', asc: true });
  assert.deepEqual(sqlOrder('newest', { created: 'opened_at' }), { order: 'opened_at', asc: false });
});
test('lists: rows without the date go last, ties and the usual order stay as the server gave them', () => {
  assert.deepEqual(newestFirst([{ id: 1, at: null }, { id: 2, at: '2026-01-01' }, { id: 3, at: '2026-01-02' }], 'at').map((r) => r.id), [3, 2, 1]);
  assert.deepEqual(sortRows([{ id: 1, created_at: '2026-01-01' }, { id: 2, created_at: '2026-01-01' }], 'newest').map((r) => r.id), [1, 2]);
  assert.deepEqual(sortRows([{ id: 1, created_at: '2026-01-01' }, { id: 2, created_at: '2026-01-02' }], 'usual').map((r) => r.id), [1, 2]);
});
test('lists of work open in the order the database gives (what waits longest or is due first), not newest first', () => {
  const src = join(import.meta.dirname, '..', '..');
  const work: Record<string, string[]> = {
    'features/chauffeur/ChauffeurRequests.tsx': ['chauffeur-requests'], 'features/insurance/InsuranceList.tsx': ['insurance-rentals'],
    'app/admin/tolls/page.tsx': ['tolls'], 'app/staff/tolls/page.tsx': ['tolls'], 'features/tolls/ReadQueue.tsx': ['toll-reads'],
    'features/deposit-review/ReviewList.tsx': ['deposit-reviews'], 'features/reviews/ReviewsDashboard.tsx': ['reviews-held'],
    'app/admin/listings/page.tsx': ['admin-listings'], 'app/staff/listings/page.tsx': ['staff-listings'], 'app/admin/call-flags/page.tsx': ['call-flags'],
    'app/admin/owners/rewards/page.tsx': ['owner-rewards-open'], 'app/admin/shift-claims/page.tsx': ['shift-claims'],
    'app/admin/money/commissions/page.tsx': ['commission-claims'], 'features/payouts/PayoutBoard.tsx': ['partner-banks'],
    'features/partners-section/PartnerPortalCards.tsx': ['partner-cars-review', 'partner-policies'], 'features/tracking/TrackerEvents.tsx': ['tracker-pound'],
    'features/field-pay/HoursBoard.tsx': ['clocked-in'] };
  for (const [file, ids] of Object.entries(work)) for (const id of ids) assert.match(readFileSync(join(src, file), 'utf8'), new RegExp(`list="${id}" order=`), `${id} in ${file}`);
});
test('leads: Newest first, Hottest first and Oldest first; newest is the default', () => {
  assert.deepEqual(LEAD_SORTS, ['newest', 'priority', 'oldest']);
  assert.equal(resolveSort(undefined, {}, 'leads', LEAD_SORTS, 'newest'), 'newest');
  assert.equal(resolveSort(undefined, { leads: 'priority' }, 'leads', LEAD_SORTS, 'newest'), 'priority');
});
test('lint: a list added with neither a newest-first order nor a reason fails', () => {
  const lines = (jsx: string) => unorderedLists(`const a = <div>${jsx}</div>;`).length;
  assert.equal(lines('<Table rows={r} cols={c} />'), 1);
  assert.equal(lines('<Table<R> rows={r} cols={c} />'), 1);
  assert.equal(lines('<Table list="payments" rows={r} cols={c} />') + lines('<Table order="rates by season" rows={r} cols={c} />'), 0);
  assert.equal(lines('<ul>{rows.map((r) => <li key={r.id}>{day(r.created_at)}</li>)}</ul>'), 1);
  assert.equal(lines('<ul>{rows.length ? rows.map((r) => <li key={r.id}>{day(r.sent_on)}</li>) : null}</ul>'), 1);
  assert.equal(lines("<ul>{newestFirst(rows, 'created_at').map((r) => <li key={r.id}>{day(r.created_at)}</li>)}</ul>"), 0);
  assert.equal(lines('<ul>{/* order: the next pickup first */ rows.map((r) => <li key={r.id}>{day(r.pickup_at)}</li>)}</ul>'), 0);
  assert.equal(lines('<ul>{/* order: */ rows.map((r) => <li key={r.id}>{day(r.pickup_at)}</li>)}</ul>'), 1);
  assert.equal(lines('<ul>{rows.map((r) => <li key={r.created_at}>{r.name}</li>)}</ul>'), 0);
});

// REQ-1356: every staff list that shows a car has the car filter
test('lint: a staff list that shows a car without the car filter, and no reason, fails', () => {
  const lines = (jsx: string) => unfilteredCarLists(`const a = <div>${jsx}</div>;`).length;
  assert.equal(lines('<ul>{rows.map((r) => <li key={r.id}>{r.vehicle_name}</li>)}</ul>'), 1);
  assert.equal(lines('<ul>{rows.length ? rows.map((r) => (<li key={r.id}>{r.car?.name}</li>)) : null}</ul>'), 1);
  assert.equal(unfilteredCarLists('const row = (r) => <li key={r.id}>{r.vehicle}</li>; const a = <ul>{rows.map(row)}</ul>;').length, 1);
  assert.equal(lines('<CarItems rows={rows}>{(r) => <li key={r.id}>{r.vehicle_name}</li>}</CarItems>'), 0);
  assert.equal(lines("<ul>{/* cars: one owner's cars */ rows.map((r) => <li key={r.id}>{r.vehicle_name}</li>)}</ul>"), 0);
  assert.equal(lines('<ul>{/* cars: */ rows.map((r) => <li key={r.id}>{r.plate}</li>)}</ul>'), 1);
  assert.equal(lines('<ul>{rows.map((r) => <li key={r.vehicle_id}>{r.name}</li>)}</ul>'), 0);
  assert.equal(unorderedLists('const a = <ul><CarItems rows={rows}>{(r) => <li key={r.id}>{day(r.created_at)}</li>}</CarItems></ul>;').length, 1);
});

// REQ-1337: why a lead is hot. The database writes the words; the page only moves the time on.
test('hot lead reasons: at most three, the time moves on, a cold lead does not repeat its age', () => {
  const since = '2026-11-08T14:56:00Z';
  const r = (code: string, label: string, since?: string) => ({ code, label, since });
  const on = r('on_site', 'On the site now'), wait = r('unanswered', 'Unanswered 4 min', since);
  assert.equal(heatWords({ hot: true, reasons: [on, wait] }), 'On the site now \u00b7 Unanswered 4 min');
  assert.equal(heatWords({ hot: true, reasons: [wait] }, now + 5 * 60_000), 'Unanswered 9 min');
  assert.equal(heatWords({ hot: true, reasons: [wait] }, now + 116 * 60_000), 'Unanswered 2 h');
  assert.equal(heatWords({ hot: true, reasons: [on, wait, r('a', 'A'), r('b', 'B')] }).split(' \u00b7 ').length, 3);
  assert.equal(heatWords({ hot: false, reasons: [r('came_in', 'Came in 3 days ago')] }), '');
  assert.equal(heatWords({ hot: false }), '');
});

test('REQ-1299: a call result starts with its follow-up; days are 10 a.m. in Toronto, winter and summer', () => {
  assert.deepEqual(CALL_RESULTS.map(([r]) => followUpFor(r)), ['none', '3h', 'tomorrow', 'none', 'none']);
  const winter = Date.parse('2026-12-24T22:30:00Z'), summer = Date.parse('2026-07-10T02:30:00Z');   // 5:30 p.m. Dec 24; 10:30 p.m. Jul 9
  assert.equal(followUpAt('none', null, winter), null);
  assert.equal(followUpAt('3h', null, winter), '2026-12-25T01:30:00.000Z');
  assert.equal(followUpAt('tomorrow', null, winter), '2026-12-25T15:00:00.000Z');
  assert.equal(followUpAt('tomorrow', null, summer), '2026-07-10T14:00:00.000Z');
  assert.equal(followUpAt('3d', null, winter), '2026-12-27T15:00:00.000Z');
  assert.equal(followUpAt('pick', null, winter), null);
  assert.equal(followUpAt('pick', '2026-12-30T16:00:00.000Z', winter), '2026-12-30T16:00:00.000Z');
});

test('REQ-1299: the lead and request pages never open the staff member\'s own mail app, and the queue opens the offer form', () => {
  const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
  for (const f of ['pages.tsx', '../offers/RequestClaim.tsx']) assert.doesNotMatch(read(f), /mailto:/, f);
  assert.match(read('../bookings-now/RequestsQueue.tsx'), /label: 'Turn into offer', href: `\$\{href\}\?tab=review#rv-send`/);
  // the phone app may save a call result too
  assert.match(read('../mobile-api/contract.ts'), /'lead_log_call'/);
});
