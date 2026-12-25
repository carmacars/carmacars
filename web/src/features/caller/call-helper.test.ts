import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cardFromParam, handCall, isHand, searchDesk, type DeskInsurer } from './desk.ts';
import {
  HELP_PAGES, bookingStatusWords, callTimer, callerHref, callTimerWords, callerFirstName, faqSearch, greetingFor, greetingKey, helpParts, helperHref, splitCalls,
  claimGroups, claimHref, claimStanding, rateRowWords,
  type CallHelp, type CallerRenter, type InsurerCard, type InsurerClaim, type LiveCall
} from './model.ts';

// r43 (migration 2720): the caller pop-up minimized to a chip, and the Call helper inside it: the greeting with the
// names, the links of a step in each portal, the search over the quick answers, and the scripts the migration seeds.
const renter: CallerRenter = {
  id: 'r1', name: 'Maya Patel', identity_status: 'verified', is_blocked: false,
  booking: { number: 'CC-10482', status: 'on_rent', car: '2024 Mercedes-Benz C 300', pickup_at: '2026-11-07T15:00:00Z', return_at: '2026-11-10T15:00:00Z', active: true },
  balance: { owed_cents: 0, rental_cents: 0, charges_cents: 0, overdue: false }, deposit: null, requests: [], notes: [], notes_count: 0
};
const call = (over: Partial<LiveCall> = {}): LiveCall => ({ id: 'a1', thread_id: 't1', number: '+14165550142', display: '(416) 555-0142', at: '2026-11-08T15:00:00Z',
  answered_at: null, ended_at: null, missed: false, live: true, kind: 'renter', who: 'Maya Patel', lead_id: null, owner_id: null, renter, ...over });
const help: CallHelp = {
  staff: 'Robin', can_edit: false,
  greetings: {
    unknown: 'Thank you for calling CarmaCars, this is {staff}, how can I help?',
    renter_booking: 'Thank you for calling CarmaCars, this is {staff}. Hi {caller}, are you calling about your booking {booking}?',
    renter: 'Thank you for calling CarmaCars, this is {staff}. Hi {caller}, how can I help?',
    lead: 'This is {staff}. Am I speaking with {caller}?', owner: 'This is {staff}. Hi {caller}, how can I help with your car today?'
  },
  situations: [], faq: [
    { code: 'faq_deposit', q: 'How much is the deposit?', a: 'A hold on the card, not a charge.', keywords: 'security hold' },
    { code: 'faq_deposit_back', q: 'When do I get my deposit back?', a: 'Within 7 business days after the return.', keywords: 'release refund' },
    { code: 'faq_late', q: 'What happens if I return the car late?', a: 'Nothing up to 30 minutes late. Open [Bookings](/bookings).', keywords: 'late return fee grace overdue' }]
};

test('the timer counts from the answer (the first ring before it) and stops when the call ends', () => {
  const t = (s: string) => Date.parse(s);
  assert.equal(callTimer(call(), t('2026-11-08T15:00:09Z')), '0:09');
  assert.equal(callTimer(call({ answered_at: '2026-11-08T15:00:10Z' }), t('2026-11-08T15:02:15Z')), '2:05');
  assert.equal(callTimer(call({ answered_at: '2026-11-08T15:00:00Z' }), t('2026-11-08T16:02:05Z')), '1:02:05');
  assert.equal(callTimer(call({ answered_at: '2026-11-08T15:00:00Z', ended_at: '2026-11-08T15:01:00Z' }), t('2026-11-08T18:00:00Z')), '1:00', 'frozen at the end');
  assert.equal(callTimer(call(), t('2026-11-08T14:59:00Z')), '0:00', 'never negative (a clock a little off)');
  assert.equal(callTimerWords('2:05'), '2 minutes 5 seconds');
  assert.equal(callTimerWords('0:01'), '1 second');
  assert.equal(callTimerWords('1:02:05'), '1 hour 2 minutes 5 seconds');
});

test('a minimized call is a chip, the others stay open; a new call opens by itself', () => {
  const calls = [call({ id: 'new' }), call({ id: 'min' })];
  const s = splitCalls(calls, { min: 1 });
  assert.deepEqual([s.open.map((c) => c.id), s.chips.map((c) => c.id)], [['new'], ['min']]);
});

test('the greeting fits the caller and carries both first names', () => {
  assert.equal(greetingKey(call()), 'renter_booking');
  assert.equal(greetingFor(call(), help), 'Thank you for calling CarmaCars, this is Robin. Hi Maya, are you calling about your booking CC-10482?');
  assert.equal(greetingFor(call({ renter: { ...renter, booking: null } }), help), 'Thank you for calling CarmaCars, this is Robin. Hi Maya, how can I help?');
  assert.equal(greetingFor(call({ kind: 'lead', renter: null, who: 'Una Known' }), help), 'This is Robin. Am I speaking with Una?');
  assert.equal(greetingFor(call({ kind: 'owner', renter: null, who: 'Omar Owner' }), help), 'This is Robin. Hi Omar, how can I help with your car today?');
  assert.equal(greetingFor(call({ kind: 'unknown', renter: null, who: '(416) 555-0199' }), help), 'Thank you for calling CarmaCars, this is Robin, how can I help?');
});

test('a caller with no name, or a greeting that is off, gets the greeting for a caller we do not know', () => {
  // a lead known only by its number is never greeted with digits
  const lead = call({ kind: 'lead', renter: null, who: '(416) 555-0142' });
  assert.equal(callerFirstName(lead), null);
  assert.equal(greetingFor(lead, help), 'Thank you for calling CarmaCars, this is Robin, how can I help?');
  // the staff greeting is off (not in the read)
  assert.equal(greetingFor(call({ kind: 'staff', renter: null, who: 'Sam Staff' }), help), 'Thank you for calling CarmaCars, this is Robin, how can I help?');
  // nothing read at all: the owner's sentence, and never a brace on the screen
  assert.equal(greetingFor(call(), { staff: 'Robin', greetings: {} }), 'Thank you for calling CarmaCars, this is Robin, how can I help?');
  assert.doesNotMatch(greetingFor(call({ renter: { ...renter, booking: null } }), { staff: 'Robin', greetings: { renter: 'Hi {caller}, about the {car}?', unknown: 'Hello from {staff} {car}' } }), /[{}]/);
});

test('a link in a step goes to the reader\'s own portal, or is plain words where that portal has no such page', () => {
  assert.equal(helperHref('admin', '/offers/new'), '/admin/offers/new');
  assert.equal(helperHref('va', '/offers/new'), '/staff/offers/new');
  assert.equal(helperHref('va', '/card-coverage'), '/staff/card-coverage');
  assert.equal(helperHref('admin', '/card-coverage'), '/admin/settings/card-coverage');
  assert.equal(helperHref('admin', '/hiring'), '/admin/hiring');
  assert.equal(helperHref('va', '/hiring'), null);
  assert.equal(helperHref('va', '/settings/program'), null);
  assert.equal(helperHref('va', 'https://example.test/policy'), 'https://example.test/policy');
  for (const bad of ['javascript:alert(1)', '//example.test', 'http://example.test', '/../admin', '/Bookings', '']) assert.equal(helperHref('admin', bad), null, bad);
  assert.deepEqual(helpParts('va', 'Open [Bookings](/bookings) and tell [Hiring](/hiring).'),
    [{ text: 'Open ' }, { text: 'Bookings', href: '/staff/bookings' }, { text: ' and tell ' }, { text: 'Hiring' }, { text: '.' }]);
  assert.deepEqual(helpParts('admin', 'See [the policy](https://example.test/p)'), [{ text: 'See ' }, { text: 'the policy', href: 'https://example.test/p', outside: true }]);
});

test('every page a step may link to is a real folder of that portal', () => {
  const app = fileURLToPath(new URL('../../app/', import.meta.url));
  for (const p of HELP_PAGES.admin) assert.ok(existsSync(`${app}admin/${p}`), `admin/${p}`);
  for (const p of HELP_PAGES.va) assert.ok(existsSync(`${app}staff/${p}`), `staff/${p}`);
});

test('the search finds a quick answer by any of its words, the question first, and nothing for nothing typed', () => {
  assert.deepEqual(faqSearch(help.faq, ''), []);
  assert.deepEqual(faqSearch(help.faq, ' a '), []);
  assert.deepEqual(faqSearch(help.faq, 'deposit').map((f) => f.code), ['faq_deposit', 'faq_deposit_back']);
  assert.deepEqual(faqSearch(help.faq, 'DEPOSIT back').map((f) => f.code), ['faq_deposit_back']);
  assert.deepEqual(faqSearch(help.faq, 'overdue').map((f) => f.code), ['faq_late'], 'by a search word');
  assert.deepEqual(faqSearch(help.faq, 'refund').map((f) => f.code), ['faq_deposit_back']);
  assert.deepEqual(faqSearch(help.faq, 'bookings').map((f) => f.code), ['faq_late'], 'the words of a link, not its address');
  assert.deepEqual(faqSearch(help.faq, 'helicopter'), []);
  assert.equal(faqSearch(help.faq, 'the', 1).length, 1);
});

test('the scripts the migration seeds: the owner\'s greeting, ten situations of 3 to 6 steps, links that open in both portals, no typed policy number', () => {
  const sql = readFileSync(new URL('../../../../supabase/migrations/2720_r43_call_helper.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes("'Thank you for calling CarmaCars, this is {staff}, how can I help?'"));
  const seed = sql.slice(sql.indexOf('7. the first scripts'), sql.indexOf('8. privileges'));
  const situations = [...seed.matchAll(/\('situation', '([a-z_]+)', '([^']+)',\n '((?:[^']|'')+)', \d+\)/g)];
  assert.equal(situations.length, 10);
  for (const [, code, , body] of situations) {
    const steps = body!.split('\n').filter((l) => l.trim());
    assert.ok(steps.length >= 3 && steps.length <= 6, `${code}: ${steps.length} steps`);
  }
  const links = [...seed.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
  assert.ok(links.length >= 8);
  for (const l of links) assert.ok(helperHref('admin', l), `admin: ${l}`);
  // customer service has every page but Hiring (an Admin's), which is then plain words
  assert.deepEqual([...new Set(links.filter((l) => !helperHref('va', l)))], ['/hiring']);
  // amounts, days and percentages come from the settings ({tokens}), never typed: no dollar sign and no percent sign
  assert.doesNotMatch(seed, /\$\d|\d\s?%/);
  // plain words: no long dash in what staff read
  assert.doesNotMatch(seed, /[–—]/);
});

test('the helper is wired: its read goes through the phone route, the Admin page is in Settings, both layouts keep the pop-up', () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.ok(src('../../app/api/staff/phone/route.ts').includes("'call_helper'"));
  assert.match(src('./CallerPopup.tsx'), /phoneRead<CallHelp>\('call_helper'\)/);
  assert.match(src('../../app/admin/settings/sections.ts'), /\['call-helper', 'Call helper'/);
  assert.match(src('../../app/admin/settings/call-helper/page.tsx'), /call_helper_admin/);
  // minimize, never close, on Esc and on a click outside; the cross still closes
  const pop = src('./CallerPopup.tsx');
  for (const id of ['caller-minimize', 'caller-close', 'caller-chip', 'caller-chip-timer']) assert.ok(pop.includes(`data-testid="${id}"`), id);
  assert.match(pop, /e\.key !== 'Escape'/);
  assert.match(pop, /addEventListener\('pointerdown'/);
});

// 7362 (REQ-1264 to 1267): an insurance company on the phone
const claim = (over: Partial<InsurerClaim> = {}): InsurerClaim => ({ booking_number: 'CC-10900', claim_number: 'C-77', renter: 'Rae Example', car: '2024 Kia Sorento', plate: null,
  pickup_at: '2026-12-01T15:00:00Z', return_at: '2026-12-10T15:00:00Z', stage: 'on_rent', adjuster: 'Jane Doe', mine: false, claim_status: null, claim_status_at: null, claim_status_note: null,
  authorized_daily_rate_cents: 7500, authorized_days: 10, invoice_number: null, balance_cents: null, last_note: null, ...over });
const card = (adjuster: InsurerCard['adjuster']): InsurerCard => ({ insurer: { id: 'i1', name: 'Intact Insurance', claims_phone: null, billing_phone: null, claims_email: null, notes: null },
  adjuster, claims: [], rates: { adjuster: [], insurer: [] }, log: [], last_contact_at: null });

test('an insurance call is greeted by the adjuster\'s first name, never the company\'s', () => {
  const adj = { id: 'a1', name: 'Jane Doe', email: null, phone: null, notes: null };
  assert.equal(callerFirstName(call({ kind: 'insurer', renter: null, who: 'Jane Doe (Intact Insurance)', insurer: card(adj) })), 'Jane');
  const company = call({ kind: 'insurer', renter: null, who: 'Intact Insurance', insurer: card(null) });
  assert.equal(callerFirstName(company), null);
  assert.equal(greetingFor(company, help), 'Thank you for calling CarmaCars, this is Robin, how can I help?');
});

test('claims: the adjuster\'s own first, each with where it stands and its page in the reader\'s portal', () => {
  const g = claimGroups([claim({ mine: true }), claim({ booking_number: 'CC-10901' })]);
  assert.deepEqual([g.mine.length, g.others.length], [1, 1]);
  assert.equal(claimStanding(claim({ claim_status: 'call_back', claim_status_note: 'ask about the cheque' })), 'Call back needed: ask about the cheque');
  assert.equal(claimStanding(claim({ stage: 'negotiating' })), 'negotiating');
  assert.equal(claimHref('admin', 'CC-10900'), '/admin/insurance-replacements/CC-10900');
  assert.equal(claimHref('va', 'CC-10900'), '/staff/insurance-replacements/CC-10900');
});

test('the rates authorized before read as the last rate and the range, by class', () => {
  assert.equal(rateRowWords({ class_code: 'suv', class_label: 'SUV', lines: 3, bookings: 2, min_rate_cents: 7000, max_rate_cents: 8000, last_rate_cents: 7500, last_on: null }),
    'SUV: last $75.00 a day (lowest $70.00, highest $80.00), 2 rentals');
  assert.equal(rateRowWords({ class_code: null, class_label: null, lines: 1, bookings: 1, min_rate_cents: 6000, max_rate_cents: 6000, last_rate_cents: 6000, last_on: null }),
    'Class not recorded: last $60.00 a day, 1 rental');
});

// REQ-1233 (Dec 16): the caller's name opens their page, every booking number is a link, and the pop-up has no Edit button
test('REQ-1233: the name opens the renter, lead or owner page; statuses read in words; no Edit link in the helper', () => {
  assert.equal(callerHref('admin', call()), '/admin/renters/r1');
  assert.equal(callerHref('va', call()), '/staff/renters?id=r1');
  assert.equal(callerHref('admin', call({ kind: 'lead', renter: null, lead_id: 'L1' })), '/admin/sales-leads/L1');
  assert.equal(callerHref('va', call({ kind: 'lead', renter: null, lead_id: 'L1' })), '/staff/sales-leads/L1');
  assert.equal(callerHref('admin', call({ kind: 'owner', renter: null, owner_id: 'O1' })), '/admin/owners/O1');
  assert.equal(callerHref('va', call({ kind: 'unknown', renter: null })), null);
  assert.equal(bookingStatusWords('pending_payment'), 'Waiting for payment');
  assert.ok(!/settings\/call-helper/.test(readFileSync(fileURLToPath(new URL('./CallHelper.tsx', import.meta.url)), 'utf8')), 'the helper links nowhere to its settings from a live call');
});

// REQ-1324, REQ-1328: the Insurance tab's search, and the link in the "On the phone with" alert that opens the claims card.
const DI = '11111111-1111-4111-8111-111111111111', DA = '22222222-2222-4222-8222-222222222222';
const desk: DeskInsurer[] = [
  { id: DI, name: 'Example Mutual', phone: '+18005550100', shown: '1-800-555-0100', email: null, open_claims: 2, last_contact_at: null,
    adjusters: [{ id: DA, name: 'Jane Doe', phone: '+14165550101', shown: '416-555-0101', email: null, open_claims: 1 }, { id: 'b', name: 'Sam Poe', phone: null, shown: null, email: null, open_claims: 0 }] },
  { id: 'x', name: 'Other Insurance', phone: null, shown: null, email: null, open_claims: 0, last_contact_at: null, adjusters: [] }];

test('REQ-1324: the desk is searched by company, adjuster or number', () => {
  assert.equal(searchDesk(desk, '').length, 2);
  assert.deepEqual(searchDesk(desk, 'mutual').map((i) => i.adjusters.length), [2]);
  assert.deepEqual(searchDesk(desk, 'jane').map((i) => i.adjusters.map((a) => a.name)), [['Jane Doe']]);
  assert.deepEqual(searchDesk(desk, '416-555-0101').map((i) => i.id), [DI]);
  assert.equal(searchDesk(desk, 'nobody').length, 0);
});
test('REQ-1328: the alert link opens one company, or its adjuster; anything else opens nothing', () => {
  assert.deepEqual(cardFromParam(DI), { insurer_id: DI, adjuster_id: null });
  assert.deepEqual(cardFromParam(`${DI}.${DA}`), { insurer_id: DI, adjuster_id: DA });
  for (const v of [null, '', 'x', `${DI}.x`, `${DI}&a=b`]) assert.equal(cardFromParam(v), null);
});
test('REQ-1324: a card opened by hand is not a call', () => {
  const c = handCall({ insurer: { id: DI, name: 'Example Mutual', claims_phone: '1-800-555-0100', billing_phone: null, claims_email: null, notes: null }, adjuster: null, claims: [], rates: { adjuster: [], insurer: [] }, log: [], last_contact_at: null }, '2026-12-24T15:00:00Z');
  assert.ok(isHand(c)); assert.equal(c.live, false); assert.equal(c.who, 'Example Mutual');
});
