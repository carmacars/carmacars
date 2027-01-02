// The odometer and fuel reading (release 35, 0910): the model's answer checked, the eighths, the question, the live selfie,
// what is still missing, and what the server refuses.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUEL_EIGHTHS, confirmQuestion, dashFromModel, eighthsToPct, emptyReading, fuelWords, pctToEighths, readingPayload, readingPhotos, readingProblem,
  readingValues, selfieLive, serverReadingProblem, pickDash } from './reading.ts';

test('the fuel in eighths: nine levels, stored as whole percentages that round back', () => {
  assert.equal(FUEL_EIGHTHS.length, 9);
  for (let e = 0; e <= 8; e++) assert.equal(pctToEighths(eighthsToPct(e)), e);
  assert.equal(fuelWords(6), '3/4');
  assert.equal(fuelWords(8), 'Full');
});

test('the question after the photo is read', () => {
  assert.equal(confirmQuestion(45210, 6), 'Odometer 45,210 km, fuel 3/4: correct?');
});

test('the model answer is checked: km, miles converted, fractions, percent, unreadable', () => {
  assert.deepEqual(dashFromModel({ odometer: 45210, unit: 'km', fuel_eighths: 6 }), { odometer_km: 45210, fuel_eighths: 6 });
  assert.deepEqual(dashFromModel({ odometer: '12,000 mi', unit: 'mi', fuel: '1/2' }), { odometer_km: 19312, fuel_eighths: 4 });
  assert.deepEqual(dashFromModel({ odometer: 30000, fuel_percent: '80%' }), { odometer_km: 30000, fuel_eighths: 6 });
  assert.deepEqual(dashFromModel({ odometer: 30000, fuel: 'Full' }), { odometer_km: 30000, fuel_eighths: 8 });
  assert.deepEqual(dashFromModel({ odometer: 99999999, fuel_eighths: 12 }), { odometer_km: null, fuel_eighths: null });
  assert.deepEqual(dashFromModel({ odometer: 1000, fuel_eighths: 4, readable: false }), { odometer_km: null, fuel_eighths: null });
  assert.deepEqual(dashFromModel(null), { odometer_km: null, fuel_eighths: null });
});

test('a selfie is live when the camera took it in the last 10 minutes', () => {
  const now = Date.parse('2026-11-08T12:00:00Z');
  assert.equal(selfieLive(now - 60_000, now), true);
  assert.equal(selfieLive(now - 3 * 86_400_000, now), false);
  assert.equal(selfieLive(null, now), false);
});

test('confirmed values are sent as read; otherwise what was typed; each missing piece is named', () => {
  const s = emptyReading();
  assert.match(readingProblem(s)!, /dashboard/);
  s.dash = { bucket: 'condition-photos', path: 'a.jpg' };
  s.ai = { odometer_km: 45210, fuel_eighths: 6, model: '@cf/x' };
  assert.match(readingProblem(s)!, /odometer/);
  s.confirmed = true;
  assert.deepEqual(readingValues(s), { odometer_km: '45210', fuel_pct: '75', source: 'read_confirmed' });
  assert.match(readingProblem(s)!, /selfie/);
  s.selfie = { bucket: 'condition-photos', path: 'b.jpg', taken_at: '2026-11-08T12:00:00Z', live: true, latitude: null, longitude: null };
  assert.equal(readingProblem(s), null);
  assert.deepEqual(readingPhotos(s).map((p) => p.angle), ['dashboard', 'selfie']);
  assert.equal(readingPayload(s).source, 'read_confirmed');
  s.confirmed = false; s.km = '45,300'; s.fuel = '63';
  assert.deepEqual(readingValues(s), { odometer_km: '45300', fuel_pct: '63', source: 'typed' });
  s.fuel = '60';
  assert.match(readingProblem(s)!, /fuel/);
});

test('the server refuses a check-out or check-in without the dashboard photo, the readings or the selfie', () => {
  assert.match(serverReadingProblem({ odometer_km: '1', fuel_pct: '100', photos: [] })!, /dashboard/);
  assert.match(serverReadingProblem({ odometer_km: '', fuel_pct: '100', photos: [{ angle: 'dashboard' }] })!, /odometer/);
  assert.match(serverReadingProblem({ odometer_km: '10', fuel_pct: '70', photos: [{ angle: 'dashboard' }] })!, /fuel/);
  assert.match(serverReadingProblem({ odometer_km: '10', fuel_pct: '75', photos: [{ angle: 'dashboard' }] })!, /selfie/);
  assert.equal(serverReadingProblem({ odometer_km: '10', fuel_pct: '75', photos: [{ angle: 'dashboard' }, { angle: 'selfie' }] }), null);
});

test('the dashboard photo of a side: its own tag first, then odometer or fuel, then the cluster shot', () => {
  const ps = [{ angle: null, shot: 'instrument_cluster', id: 1 }, { angle: 'odometer', shot: 'instrument_cluster', id: 2 }, { angle: 'dashboard', shot: 'instrument_cluster', id: 3 }];
  assert.equal(pickDash(ps)?.id, 3);
  assert.equal(pickDash(ps.slice(0, 2))?.id, 2);
  assert.equal(pickDash(ps.slice(0, 1))?.id, 1);
  assert.equal(pickDash([{ angle: 'front', shot: 'front' }]), null);
});

// REQ-1120: the handover photo catch-up (old-photos/catchup.ts, group.ts, exif.ts)
import { actionWords, checkWords, flagPills, pickerGps, readyForAll, type Option, type Suggestion } from '../old-photos/catchup.ts';
import { groupByTime } from '../old-photos/group.ts';
import { captureGps } from '../old-photos/exif.ts';
import { compareRows, missingLine, parseAngle, sortEach } from './compare.ts';

test('catch-up: sessions split by time and by a GPS jump, middle time, weak when every time is a file date', () => {
  const t = (m: number) => new Date(Date.UTC(2026, 11, 9, 15, m)).toISOString();
  const here = { lat: 43.65, lng: -79.38 }, there = { lat: 43.75, lng: -79.38 };
  const g = groupByTime([{ id: 'a', at: t(0), gps: here }, { id: 'b', at: t(5), gps: here }, { id: 'c', at: t(10), gps: there }, { id: 'd', at: t(55), weak: true }, { id: 'e', at: null }], 30);
  assert.deepEqual(g.map((x) => x.items.map((i) => i.id).join('')), ['ab', 'c', 'd', 'e']);
  assert.equal(g[0]!.mid, t(0));
  assert.deepEqual(g.map((x) => x.weak), [false, false, true, true]);
});

test('catch-up: GPS read from a TIFF block (N and W)', () => {
  const b = new Uint8Array(200);
  const put16 = (o: number, v: number) => { b[o] = v & 255; b[o + 1] = v >> 8; };
  const put32 = (o: number, v: number) => { put16(o, v & 0xffff); put16(o + 2, v >>> 16); };
  b.set([0x45, 0x78, 0x69, 0x66, 0, 0], 0); const t = 6;
  b.set([0x49, 0x49, 0x2a, 0], t); put32(t + 4, 8);
  put16(t + 8, 1); put16(t + 10, 0x8825); put16(t + 12, 4); put32(t + 14, 1); put32(t + 18, 26);
  put16(t + 26, 4);
  const e = (k: number, tag: number, type: number, n: number, v: number) => { const o = t + 28 + k * 12; put16(o, tag); put16(o + 2, type); put32(o + 4, n); put32(o + 8, v); };
  e(0, 1, 2, 2, 'N'.charCodeAt(0)); e(1, 2, 5, 3, 80); e(2, 3, 2, 2, 'W'.charCodeAt(0)); e(3, 4, 5, 3, 104);
  const rat = (o: number, vals: number[]) => vals.forEach((v, i) => { put32(t + o + i * 8, v); put32(t + o + i * 8 + 4, 1); });
  rat(80, [43, 39, 0]); rat(104, [79, 22, 48]);
  assert.deepEqual(captureGps(b), { lat: 43.65, lng: -79.38 });
});

test('catch-up: flags, Check words, the button and Add all', () => {
  const o: Option = { booking_id: 'b1', booking_number: 'CC-1', kind: 'pickup', at: '', car: null, plate: null, renter: null, minutes_off: 5, needs_record: true,
    flags: { checkin_not_recorded: true, due_back_days: 2, other_open: 1, insurer: true, deposit: 'failed' }, report: { photos: 0, readings_missing: true, tagged_to: null } };
  assert.equal(flagPills(o).map((f) => f.text).join(' | '), 'Check-in not recorded | Due back 2d ago | 1 other open on this car | Insurance replacement | Deposit failed | Readings missing');
  assert.equal(actionWords(o, 3), 'Record the check-in and add 3 photos');
  assert.equal(actionWords({ ...o, needs_record: false }, 1), 'Add 1 photo to CC-1');
  assert.equal(checkWords('weak_time'), 'Time from the file date, not the camera');
  const s = (i: number, check: boolean): Suggestion => ({ i, plate: null, plate_matched: false, check, options: [o] });
  const sugg = { 0: s(0, false), 1: s(1, true), 2: s(2, true), 3: { ...s(3, false), options: [] } };
  assert.deepEqual(readyForAll([{ i: 0 }, { i: 1 }, { i: 2 }, { i: 3 }], sugg, {}, { 2: true }, {}), [0, 2]);
  assert.deepEqual(readyForAll([{ i: 0 }, { i: 1 }], sugg, { 1: 0 }, {}, { 0: true }), [1]);
});

test('catch-up: the app picker GPS (iOS {GPS}, Android GPSLatitude with refs, none)', () => {
  assert.deepEqual(pickerGps({ '{GPS}': { Latitude: 43.65, LatitudeRef: 'N', Longitude: 79.38, LongitudeRef: 'W' } }), { lat: 43.65, lng: -79.38 });
  assert.deepEqual(pickerGps({ GPSLatitude: 43.65, GPSLatitudeRef: 'N', GPSLongitude: 79.38, GPSLongitudeRef: 'W' }), { lat: 43.65, lng: -79.38 });
  assert.equal(pickerGps({}), null);
});

// REQ-1371: photos line up by angle, old numbered-box photos included.  npm run test:unit

test('old shots and sorted angles share a row; a missing side is one line', () => {
  const before: Array<{ shot: string; angle: string | null }> = [{ shot: 'front', angle: null }, { shot: 'instrument_cluster', angle: null }];
  const after = [{ shot: 'front', angle: 'front' }, { shot: 'instrument_cluster', angle: 'dashboard' }, { shot: 'other', angle: 'selfie' }];
  assert.deepEqual(compareRows(before, after).map((r) => [r.angle, r.before.length, r.after.length]), [['front', 1, 1], ['dashboard', 1, 1]]);
  assert.equal(missingLine([{ shot: 'front', angle: null }, { shot: 'other', angle: 'rear_left' }]), 'No photo of the right side.');
  assert.equal(parseAngle({ angle: 'Front Left' }), 'front_left');
  assert.equal(parseAngle({ angle: 'roofish' }), 'other');
});

// REQ-1371 (8039, Jan 1 2027): one failed answer left 35 photos of a return under Other
test('sorting photos: one that fails does not stop the rest, and each try is counted', async () => {
  const run = async (answers: Record<string, string>, allowance = 99) => {
    const filed: string[] = [], tried: string[] = []; let left = allowance;
    const n = await sortEach(Object.keys(answers), { open: async (p) => (answers[p] === 'broken' ? null : p), take: async () => left-- > 0, tried: async (p) => { tried.push(p); },
      ask: async (p) => (['timeout', 'quota'].includes(answers[p]!) ? { ok: false as const, reason: answers[p]! } : { ok: true as const, data: { angle: answers[p] } }), file: async (p, a) => { filed.push(`${p}=${a}`); } });
    return { n, filed: filed.join(' '), tried: tried.join('') };
  };
  assert.deepEqual(await run({ a: 'front', b: 'timeout', c: 'broken', d: 'rear' }), { n: 2, filed: 'a=front d=rear', tried: 'abcd' });
  assert.deepEqual(await run({ a: 'timeout', b: 'timeout', c: 'timeout', d: 'rear' }), { n: 0, filed: '', tried: 'abc' });
  assert.deepEqual(await run({ a: 'quota', b: 'rear' }), { n: 0, filed: '', tried: 'a' });
  assert.deepEqual(await run({ a: 'front', b: 'rear' }, 1), { n: 1, filed: 'a=front', tried: 'a' });
});

test('REQ-931: a photo the AI read and billed without a usable answer stays under Other and is not asked again', async () => {
  const filed: string[] = [];
  await sortEach(['a', 'b'], { open: async (p) => p, take: async () => true, tried: async () => {},
    ask: async (img) => (img === 'a' ? { ok: false as const, reason: 'invalid_output', usage: {} } : { ok: false as const, reason: 'invalid_output' }),
    file: async (p, angle) => { filed.push(`${p} ${angle}`); } });
  assert.deepEqual(filed, [`a ${parseAngle(null)}`]);
});
