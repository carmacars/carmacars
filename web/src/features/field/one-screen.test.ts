import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeAnswers, odometerDoubt, prefill, sourceHint, stillNeeded, toEighths, withVideo, type HandoverDefaults } from './one-screen.ts';
import { missingAtDoor, moneyLines } from './ready.ts';
import { checkGroups, checkRows, type CheckRow } from './check-list.ts';

const d = (o: Partial<HandoverDefaults> = {}): HandoverDefaults => ({ odometer_km: 48210, odometer_from: 'tracker', fuel_pct: 74, fuel_from: 'tracker', keys_count: 2, keys_from: 'last_report', cleanliness: null, tracker_at: '2026-11-12T15:00:00Z', ...o });

test('the fuel is the nearest eighth, as the gauge reads', () => {
  assert.equal(toEighths(74), 75);
  assert.equal(toEighths(100), 100);
  assert.equal(toEighths(12), 13);
  assert.equal(toEighths(-4), 0);
  assert.equal(toEighths(140), 100);
});

test('a pickup starts with the odometer, the fuel and the keys that are known', () => {
  assert.deepEqual(prefill(d(), 'pickup', true), { odometer_km: 48210, fuel_pct: 75, keys_count: 2 });
  assert.deepEqual(prefill(null, 'pickup', true), {});
  assert.deepEqual(prefill(d({ odometer_km: null, fuel_pct: null, keys_count: null }), 'pickup', true), {});
});

test('a return also starts as standard cleanliness with the renter present; not present when the car was left', () => {
  assert.deepEqual(prefill(d({ odometer_km: null }), 'return', true), { fuel_pct: 75, keys_count: 2, cleanliness: 'clean', renter_present: true });
  assert.equal(prefill(d(), 'return', false).renter_present, undefined);
});

test('what the server has wins over the prefill, and a missing value never hides a filled one', () => {
  assert.deepEqual(mergeAnswers<{ odometer_km?: number; fuel_pct?: number; notes?: string }>({ odometer_km: 100, fuel_pct: 75 }, { odometer_km: 140, fuel_pct: undefined, notes: '' }), { odometer_km: 140, fuel_pct: 75 });
  assert.deepEqual(mergeAnswers({ a: 1 }, null, undefined), { a: 1 });
});

test('a prefilled field says where it came from until staff change it', () => {
  assert.match(sourceHint('odometer', d(), 48210) ?? '', /from the Tracker/);
  assert.equal(sourceHint('odometer', d(), 48300), null);
  assert.match(sourceHint('odometer', d({ odometer_from: 'last_report' }), 48210) ?? '', /last report/);
  assert.match(sourceHint('fuel', d({ fuel_pct: 100, fuel_from: 'full' }), 100) ?? '', /Set to full/);
  assert.match(sourceHint('fuel', d({ fuel_pct: 50, fuel_from: 'pickup' }), 50) ?? '', /level at pickup/);
  assert.equal(sourceHint('fuel', d(), 50), null);
  assert.match(sourceHint('keys', d({ keys_from: 'pickup' }), 2) ?? '', /handed over at pickup/);
  assert.equal(sourceHint('keys', d({ keys_count: 1, keys_from: 'one' }), 1), null);
  assert.equal(sourceHint('odometer', null, 5), null);
});

test('what is still needed: in the order of the screen, never an optional part', () => {
  const parts = [{ id: 'ready', title: 'Ready check', ok: true }, { id: 'readings', title: 'Readings', ok: false, need: 'Odometer' },
    { id: 'notes', title: 'Notes', ok: false, optional: true }, { id: 'sign', title: 'Review and sign', ok: false }];
  assert.deepEqual(stillNeeded(parts), [{ id: 'readings', label: 'Odometer' }, { id: 'sign', label: 'Review and sign' }]);
  assert.deepEqual(stillNeeded(parts.map((p) => ({ ...p, ok: true }))), []);
});

// REQ-412: Airwallex saves no card without a payment, so a "save the card" request at the handover always failed (rentals over 7 days)
test('the deposit at the check-in is a hold, whatever the length of the rental', () => {
  const src = readFileSync(new URL('./ReadyResolve.tsx', import.meta.url), 'utf8');
  assert.match(src, /startCardRequest\(\{[^}]*kind: 'hold'/);
  assert.doesNotMatch(src, /'setup'/);
});

// REQ-235: "Take the deposit" at the top of a started check-in went to the help page, which has the card hold only, and the app had no cash choice
test('the cash deposit is reachable on the check-in: on the website and in the app', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('./ReadyCard.tsx'), /m\.key === 'deposit' && j\.job\.status === 'in_progress' && j\.resolve \? <a [^>]*href="#fix-deposit"/);
  assert.match(read('./ReadyResolve.tsx'), /id="fix-deposit"/);
  assert.match(read('../../../../apps/carmacars-native/src/ui/clients/booking/checklist.tsx'), /action: 'deposit_offline', p: \{ job: jobId, method: 'cash' \}/);
});

const all = { signed: true, drivers_accepted: true, coverage: true, calendar: true, identity: true, deposit: 'taken' };
const door = { match: true, stopped: false, unattended: false };
const keys = (r: Partial<typeof all>, d: Partial<typeof door> = {}) => missingAtDoor({ ...all, ...r }, { ...door, ...d }).map((m) => m.key);

test('REQ-1367: good to go only with nothing missing', () => {
  assert.deepEqual(keys({}), []);
  assert.deepEqual(keys({ deposit: 'waived' }), []);
});
test('REQ-1367: an ID approved earlier still needs the match at the door, except unattended', () => {
  assert.deepEqual(keys({}, { match: false }), ['id']);
  assert.deepEqual(keys({}, { match: false, unattended: true }), []);
  assert.deepEqual(keys({ identity: false }), ['id']);
});
test('REQ-1367: only what is missing is listed', () => {
  assert.deepEqual(keys({ signed: false, deposit: 'declined' }), ['agreement', 'deposit']);
  assert.deepEqual(keys({ calendar: false, coverage: false, drivers_accepted: false }), ['drivers', 'payment', 'coverage']);
});
test('REQ-1367: not a match stops everything', () => {
  assert.deepEqual(keys({ deposit: 'not_taken' }, { stopped: true }), ['stopped']);
});
test('REQ-1367: unpaid money is listed with its amount; reported, pay later and insurer are not "unpaid"', () => {
  const m = { open_cents: 87950, deposit_cents: 100000, pay_later: false, insurer: false, reported: null };
  const k = (over: object) => missingAtDoor(all, door, { ...m, ...over }).map((x) => x.text);
  assert.deepEqual(k({}), ['Rental not paid: $879.50']);
  for (const over of [{ reported: 'rental' }, { pay_later: true }, { insurer: true }, { plan: true }, { open_cents: 0 }]) assert.deepEqual(k(over), []);
  assert.deepEqual(moneyLines({ ...m, open_cents: 0 }, 'taken'), ['Rental: paid', 'Deposit: $1,000.00 taken']);
});
test('REQ-1367: a silent tracker is not good to go', () => {
  assert.deepEqual(missingAtDoor(all, { ...door, tracker: false }).map((x) => x.key), ['tracker']);
});
test('REQ-1390: the Check-in search finds by name, plate or booking number', () => {
  const row = { id: '1', renter: 'Ana Li', plate: 'ABCD 123', booking_number: 'CC-1' } as CheckRow;
  for (const q of ['', 'ana', 'abcd123', 'cc1']) assert.equal(checkRows([row], q).length, 1);
  assert.equal(checkRows([row], 'bo').length, 0);
});

test('BR-507: the Check-in page starts with today, then the newest late one, then what is coming up', () => {
  const row = (id: string, at: string, due: boolean, late: boolean) => ({ id, at, due, late }) as CheckRow;
  const g = checkGroups([row('old', '2026-11-20T20:00:00Z', true, true), row('late', '2026-12-24T01:00:00Z', true, true), row('today2', '2026-12-27T03:00:00Z', true, false),
    row('today1', '2026-12-26T20:00:00Z', true, false), row('next', '2026-12-28T15:30:00Z', false, false)]);
  assert.deepEqual(g.map((x) => [x.title, ...x.rows.map((r) => r.id)]), [['Today', 'today1', 'today2'], ['Late', 'late', 'old'], ['Coming up', 'next']]);
  assert.deepEqual(checkGroups([]), []);
});

test('REQ-1300: a reading that cannot be right is confirmed first', () => {
  const back = (km: number | undefined, days = 3) => odometerDoubt({ kind: 'return', km, last: 41000, days })?.kind ?? null;
  assert.equal(back(41800), null);
  assert.equal(back(45500), null, '1,500 km a day is still believed');
  assert.equal(back(410000), 'far');
  assert.equal(back(40000), 'below');
  assert.equal(back(undefined), null);
  assert.equal(back(42600, 0.2), 'far', 'part of a day counts as one');
  assert.match(odometerDoubt({ kind: 'return', km: 410000, last: 41000, days: 3 })!.text, /^369,000 km more than at check-in \(41,000 km\), in 3 days\.$/);
  const out = (km: number) => odometerDoubt({ kind: 'pickup', km, last: 41000, days: 0 })?.kind ?? null;
  assert.deepEqual([out(41000), out(45000), out(47000), out(4100)], [null, null, 'far', 'below']);
  assert.equal(odometerDoubt({ kind: 'pickup', km: 12, last: null, days: 0 }), null, 'nothing to compare it with');
});

test('REQ-1370: a check-out finished while its cleanliness video was sending is saved with the video', () => {
  const p = { job: 'j', report: { fuel_pct: 50, clean_video_ref: 'old' } };
  assert.deepEqual(withVideo(p, [{ path: 'a.jpg', tag: null }, { path: 'v.mp4', tag: 'clean_video' }]), { job: 'j', report: { fuel_pct: 50, clean_video_ref: 'v.mp4' } });
  assert.equal(withVideo(p, [{ path: 'a.jpg' }]), p);
});
