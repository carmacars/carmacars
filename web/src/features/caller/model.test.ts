import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DISMISS_KEEP_MS, balanceWords, bookingHref, bookingWords, callState, callerTitle, depositWords, noteProblem, pruneDismissed, renterHref, visibleCalls,
  type CallerRenter, type LiveCall
} from './model.ts';
import { askOutcome, askView, type Ask } from '../ask/model.ts';

// The caller pop-up and renter notes (migration 0800): what the pop-up says about a call and a renter, which calls it
// shows, and that every portal frame and read is wired (the Admin's and customer service's).
const renter: CallerRenter = {
  id: 'r1', name: 'Maya Patel', identity_status: 'verified', is_blocked: false,
  booking: { number: 'CC-10482', status: 'on_rent', car: '2024 Mercedes-Benz C 300', pickup_at: '2026-11-07T15:00:00Z', return_at: '2026-11-10T15:00:00Z', active: true },
  balance: { owed_cents: 21240, rental_cents: 21240, charges_cents: 0, overdue: true },
  deposit: { required_cents: 100000, held_cents: 100000, how: 'card_hold', state: 'held' }, requests: [], notes: [], notes_count: 0
};
const call = (over: Partial<LiveCall> = {}): LiveCall => ({ id: 'a1', thread_id: 't1', number: '+14165550142', display: '416-555-0142', at: '2026-11-08T15:00:00Z',
  answered_at: null, ended_at: null, missed: false, live: true, kind: 'renter', who: 'Maya Patel', lead_id: null, owner_id: null, renter, ...over });

test('who is calling: the renter by name, an unknown number as Unknown caller', () => {
  assert.equal(callerTitle(call()), 'Maya Patel');
  assert.equal(callerTitle(call({ kind: 'unknown', renter: null, who: '416-555-0999' })), 'Unknown caller');
  assert.equal(callerTitle(call({ kind: 'lead', renter: null, who: 'Una Known' })), 'Una Known');
});

test('the state of the call', () => {
  assert.equal(callState(call()), 'Ringing now');
  assert.equal(callState(call({ answered_at: '2026-11-08T15:00:05Z' })), 'On the phone now');
  assert.equal(callState(call({ live: false, missed: true })), 'Missed call');
  assert.equal(callState(call({ live: false, ended_at: '2026-11-08T15:02:00Z' })), 'Call ended');
});

test('the renter lines: booking, balance, deposit', () => {
  assert.equal(bookingWords(renter), 'On rent: CC-10482, 2024 Mercedes-Benz C 300');
  assert.equal(bookingWords({ ...renter, booking: { ...renter.booking!, active: false } }), 'Next: CC-10482, 2024 Mercedes-Benz C 300');
  assert.equal(bookingWords({ ...renter, booking: null }), 'No active or upcoming booking');
  assert.equal(balanceWords(renter.balance), '$212.40 owed, overdue');
  assert.equal(balanceWords({ owed_cents: 0, rental_cents: 0, charges_cents: 0, overdue: false }), 'Nothing owed');
  assert.equal(depositWords(renter.deposit), '$1,000.00 held on the card');
  assert.equal(depositWords({ required_cents: 50000, held_cents: 0, how: null, state: 'not_taken' }), 'Not taken yet ($500.00)');
  assert.equal(depositWords({ required_cents: 0, held_cents: 0, how: null, state: 'none' }), 'None needed');
  assert.equal(depositWords(null), 'No booking');
});

test('closed calls stay hidden for two hours, newest call first', () => {
  const now = Date.parse('2026-11-08T15:00:00Z');
  const calls = [call({ id: 'a', at: '2026-11-08T14:00:00Z' }), call({ id: 'b', at: '2026-11-08T14:59:00Z' }), call({ id: 'c', at: '2026-11-08T14:30:00Z' })];
  assert.deepEqual(visibleCalls(calls, { c: now }).map((c) => c.id), ['b', 'a']);
  assert.deepEqual(Object.keys(pruneDismissed({ old: now - DISMISS_KEEP_MS - 1, fresh: now - 1000, bad: 'x' as unknown as number }, now)), ['fresh']);
});

test('links go to the person\'s own portal', () => {
  assert.equal(renterHref('admin', 'r1'), '/admin/renters/r1');
  assert.equal(renterHref('va', 'r1'), '/staff/renters?id=r1');
  assert.equal(bookingHref('va', 'CC-1'), '/staff/bookings/CC-1');
});

test('a note is 1 to 4,000 characters, as the database says', () => {
  assert.equal(noteProblem('   '), 'Write the note');
  assert.equal(noteProblem('x'.repeat(4001)), 'Keep a note under 4,000 characters');
  assert.equal(noteProblem(' Called about the return '), null);
  const sql = BASELINE_SQL;
  assert.match(sql, /renter_notes_body_check CHECK \(\(\(length\(btrim\(body\)\) >= 1\) AND \(length\(btrim\(body\)\) <= 4000\)\)\)/);
});

test('the pop-up is in the Admin frame and every office staff frame, live, and its reads go through the phone route', () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  // r48 (2995): every office role (Sales take incoming calls too), with the live topic of calls
  assert.match(src('../../app/admin/layout.tsx'), /<CallerPopup portal="admin" quiet=\{Boolean\(viewing\)\} topic=\{live\.calls\} \/>/);
  assert.match(src('../../app/staff/layout.tsx'), /\{office && user \? <CallerPopup portal="va" quiet=\{Boolean\(viewing\)\} topic=\{live\.calls\} \/>/);
  const route = src('../../app/api/staff/phone/route.ts');
  for (const n of ['caller_live', 'renter_notes', 'renter_note_add', 'renter_note_remove', 'caller_open']) assert.ok(route.includes(`'${n}'`), n);
  assert.match(src('../../app/admin/renters/[id]/page.tsx'), /<RenterNotes /);
  assert.match(src('../shared-pages/RentersPage.tsx'), /<RenterNotes /);
  assert.match(src('./CallerPopup.tsx'), /poller\(every\)/);
  assert.match(src('./CallerPopup.tsx'), /useLive\(/);
  // REQ-1307: a new hire still in onboarding is refused calls by the database: the pop-up stops asking, and My pay (open for the pay
  // details) does not ask for the hours, which showed "Our servers are busy" with no way on
  assert.match(src('./CallerPopup.tsx'), /Finish your onboarding\/\.test/);
  assert.match(src('../../app/staff/field/pay/page.tsx'), /roles\.onboarding_locked \? null : door<Hours>/);
});

test('r48: a car out with the deposit owed says pending and the amount', () => {
  assert.equal(depositWords({ required_cents: 50000, held_cents: 0, how: null, state: 'pending' }), 'Pending: the car is out and $500.00 is still owed');
});

// REQ-1178 (owner Dec 15: the guide pop-up is in the way or stuck behind other pop-ups during a call): the call panel and the
// phone sit above the guide card, and the guide offer moves out of the call panel's corner. node --test
import fs from 'node:fs';

const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const z = (css: string, sel: string) => Number(new RegExp(`${sel.replace(/[.]/g, '\\.')}\\s*\\{[^}]*?z-index:\\s*(\\d+)`).exec(css)?.[1]);

test('call panel and phone are above the guide card', () => {
  const guide = read('../guide-me/guide-me.css'), caller = read('./caller.css'), phone = read('../phone/phone.css');
  const g = z(guide, '.gm-card');
  assert.ok(g > 0);
  assert.ok(z(caller, '.cpop') > g, '.cpop above .gm-card');
  assert.ok(z(phone, '.vc') > g, '.vc above .gm-card');
  assert.ok(z(phone, '.vc-bar') > g, '.vc-bar above .gm-card');
});

test('the guide offer leaves the call corner while a call panel is open', () => {
  assert.match(read('../guide-me/guide-me.css'), /body:has\(\.cpop, \.vc\) \.gm-card--offer \{ display: none;/);
});

// REQ-1178: a dragged layer stays on the screen. node --test
import { clampOffset, freeCorner, readOff } from '../../lib/layer-drag.ts';

const box = { left: 900, top: 400, width: 400, height: 300 }; // at its home place plus the offset below
test('a layer dragged off the right or bottom comes back to 8px from the edge', () => {
  const o = clampOffset({ x: 500, y: 500 }, { ...box, left: 900 + 500, top: 400 + 500 }, 1440, 900);
  assert.equal(900 + o.x + 400, 1440 - 8);
  assert.equal(400 + o.y + 300, 900 - 8);
});
test('a layer dragged off the left or top comes back to 8px from the edge', () => {
  const o = clampOffset({ x: -2000, y: -2000 }, { ...box, left: 900 - 2000, top: 400 - 2000 }, 1440, 900);
  assert.equal(900 + o.x, 8);
  assert.equal(400 + o.y, 8);
});
test('during a call a dragged layer stays clear of the phone', () => {
  assert.deepEqual(freeCorner(1440, { right: 352, bottom: 884 }), { x: 360, y: 88 });
  assert.deepEqual(freeCorner(375, { right: 367, bottom: 64 }), { x: 8, y: 148 });
  const o = clampOffset({ x: -900, y: -400 }, { ...box, left: 0, top: 0 }, 1440, 900, 8, freeCorner(1440, { right: 352, bottom: 884 }));
  assert.equal(900 + o.x, 360);
});
test('an unreadable saved place is home', () => {
  assert.deepEqual(readOff('nope'), { x: 0, y: 0 });
  assert.deepEqual(readOff('{"x":-30,"y":12}'), { x: -30, y: 12 });
});

// REQ-1192: a new lead, visitor, chat or notification shows a line on screen even when its sound cannot play. node --test
import { cue, KIND_LABEL, show } from '../sounds/sounds.ts';
import { BASELINE_SQL } from '../../lib/db/baseline-sql.ts';

test('a new thing always shows its line, the sound only when the tab can play', () => {
  assert.deepEqual(cue('lead', true), { pill: KIND_LABEL.lead, sound: true });
  assert.deepEqual(cue('visitor', false), { pill: KIND_LABEL.visitor, sound: false });
  assert.deepEqual(cue(null, true), { pill: null, sound: false });
  // a muted browser still shows a new notification; the first read and an old one stay quiet
  const seen = { lead: 0, visitor: 0, chat: 0, alert: 5 };
  assert.equal(show(seen, { alert: { at: 6, kind: 'alert' } }, null), 'alert');
  assert.equal(show(seen, { alert: { at: 5, kind: 'alert' } }, null), null);
  assert.equal(show(seen, { visitor: 9 }, null), null);
  assert.equal(show(null, { alert: { at: 6, kind: 'alert' } }, null), null);
});

// REQ-1560: a question an agent asks a person, over the whole screen
test('an agent\'s question: full screen, one line while the person is busy, back when its answer is needed', () => {
  const now = Date.parse('2027-01-02T15:00:00Z');
  const q = (id: string, over: Partial<Ask> = {}): Ask => ({ id, title: 'Give the Yukon a day longer?', options: [{ key: 'yes', label: 'Yes' }], asked_at: '2027-01-02T14:00:00Z', ...over });
  const s = { busy: false, aside: [] as string[], onPage: false };
  assert.deepEqual([askView([q('a'), q('b')], now, s).mode, askView([q('a'), q('b')], now, s).more], ['full', 1]);
  assert.equal(askView([q('a')], now, { ...s, busy: true }).mode, 'bar', 'typing or on a call: never over it');
  assert.equal(askView([q('a')], now, { ...s, busy: 'hold' }).mode, 'none', 'somebody signs or hands a car over: out of sight');
  // the marks AskScreen looks for stand on those screens
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const [mark, file] of [['esign-flow', 'signing/EsignFlow'], ['sign-doc-form', 'pdf-sign/SignDocument'], ['checklist', 'field/Checklist']] as const) assert.ok(src('../ask/AskScreen.tsx').includes(`[data-testid="${mark}"]`) && src(`../${file}.tsx`).includes(`data-testid="${mark}"`), mark);
  assert.match(src('../portal/SignaturePad.tsx'), /className={`sigpad/);
  assert.equal(askView([q('a')], now, { ...s, aside: ['a'] }).mode, 'bar', 'the record is open beside it');
  assert.equal(askView([q('a')], now, { ...s, onPage: true }).mode, 'none', 'its own page is open');
  const off = { off_until: '2027-01-02T17:00:00Z' };
  assert.equal(askView([q('a', off)], now, s).mode, 'none', 'put off');
  assert.equal(askView([q('a', off), q('b')], now, s).q?.id, 'b', 'the next one still opens');
  assert.equal(askView([q('a', off)], Date.parse('2027-01-02T17:00:01Z'), s).mode, 'full', 'back after the time');
  assert.equal(askView([q('b'), q('a')], now, { ...s, shown: 'a' }).q?.id, 'a', 'a newer one never takes its place');
  assert.deepEqual([askView([q('a'), q('b')], now, { ...s, aside: ['a'] }).mode, askView([q('a'), q('b')], now, { ...s, aside: ['a'] }).q?.id], ['full', 'b'], 'one set aside holds back no other');
  assert.equal(askView([q('a', { status: 'answered' })], now, s).mode, 'none', 'a settled one never opens');
  assert.equal(askOutcome([q('a', { status: 'answered', answered_by: 'Jo', answer_text: 'Yes' })], 'a', now), 'Jo answered this first: Yes');
  assert.equal(askOutcome([q('a', { status: 'answered', mine: true, answer_text: 'Yes' })], 'a', now), 'Sent. The agent gets on with it now.');
  assert.equal(askOutcome([q('a')], 'a', now), null, 'still open: nothing to say');
  for (const f of ['admin', 'staff']) assert.match(readFileSync(new URL(`../../app/${f}/layout.tsx`, import.meta.url), 'utf8'), /<AskScreen /, `${f} portal shows it`);
});

import { desktopNotice } from '../sounds/desktop.ts';
import { popupHelp } from '../sounds/sounds.ts';

test('REQ-1192: a sound never comes with nothing on the computer', async () => {
  const shown: string[] = [];
  class N { static permission = 'granted'; onclick = null; constructor(title: string) { shown.push(title); } close() {} }
  const g = globalThis as unknown as Record<string, unknown>;
  const had = { window: g.window, Notification: g.Notification, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator')! };
  g.window = { Notification: N }; g.Notification = N;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({}) } }) } } });
  try {
    await desktopNotice('An alert the site pushes', 'a');
    await desktopNotice('A new website visitor', 'b', false);
  } finally {
    g.window = had.window; g.Notification = had.Notification; Object.defineProperty(globalThis, 'navigator', had.navigator);
  }
  assert.deepEqual(shown, ['A new website visitor'], 'push on: what no push carries is still shown');
  // refused or never asked: the line says how to turn the pop-up on
  assert.equal(popupHelp('granted'), null);
  assert.match(popupHelp('denied')!, /Allow notifications/);
  assert.match(popupHelp('default')!, /turn alerts on/);
});

// notify.ts as the browser loads it: the pill is not drawn in Node, and its imports carry no file ending
import { registerHooks } from 'node:module';

test('REQ-1192: with push on, an alert whose words cannot be read pops up once, by the push', async () => {
  registerHooks({ resolve: (spec, ctx, next) => spec === '@/lib/pill' ? { url: 'data:text/javascript,export const showPill=()=>({update(){}})', shortCircuit: true }
    : next(ctx.parentURL?.includes('/features/sounds/') && spec.startsWith('./') && !spec.endsWith('.ts') ? `${spec}.ts` : spec, ctx) });
  const { notify } = await import('../sounds/notify.ts');
  const shown: string[] = [];
  class N { static permission = 'granted'; onclick = null; constructor(title: string) { shown.push(title); } close() {} }
  const names = ['window', 'document', 'Notification', 'navigator', 'fetch'] as const;
  const had = names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
  const set = (n: string, value: unknown) => Object.defineProperty(globalThis, n, { configurable: true, writable: true, value });
  set('window', { Notification: N }); set('Notification', N); set('document', { visibilityState: 'visible', hasFocus: () => true });
  set('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({}) } }) } });
  set('fetch', async () => ({ ok: false })); // the lookup of the alert's words fails
  try {
    await notify({ kind: 'alert', sound: false, id: 'a', alertAt: 5 });
    await notify({ kind: 'visitor', sound: false, id: 'b', alertAt: null });
    await new Promise((r) => setTimeout(r, 0));
  } finally {
    for (const [n, d] of had) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as unknown as Record<string, unknown>)[n]; }
  }
  assert.deepEqual(shown, [KIND_LABEL.visitor]);
});
