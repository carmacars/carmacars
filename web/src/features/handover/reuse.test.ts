// REQ-684 (5520): reusing the other side's photos on a check-in or check-out, and REQ-713's selfie rule for it.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchShots, reuseAngles, reuseFuel, reuseNote, heldPreview } from './reuse.ts';
import { emptyReading, readingProblem, serverReadingProblem } from './reading.ts';

const ph = (shot: string, angle: string | null) => ({ bucket: 'condition-photos', path: `bookings/x/one-screen/${shot}-${angle}.jpg`, shot, angle });

test('the source\'s dashboard photo becomes the dashboard photo, once; the other angles are kept', () => {
  assert.deepEqual(reuseAngles([ph('front', 'front'), ph('instrument_cluster', 'dashboard'), ph('other', 'rear')]), ['front', 'dashboard', 'rear']);
  // a field checklist report has no angles: its instrument cluster shot is the dashboard
  assert.deepEqual(reuseAngles([ph('front', null), ph('instrument_cluster', null)]), [null, 'dashboard']);
  // never two dashboard photos
  assert.deepEqual(reuseAngles([ph('a', 'dashboard'), ph('b', 'dashboard')]), ['dashboard', null]);
  assert.deepEqual(reuseAngles([ph('front', 'front')]), ['front']);
});

test('the fuel lands on the form\'s eighths', () => {
  assert.equal(reuseFuel(74), '75');
  assert.equal(reuseFuel(100), '100');
  assert.equal(reuseFuel(null), '');
});

test('the note says where the photos came from (the audit mark)', () => {
  const day = () => 'Tue, Dec 1';
  assert.match(reuseNote('pickup', { booking_number: 'CC-10600', completed_at: '2026-12-01T15:00:00Z' }, day), /last check-out \(CC-10600\) of Tue, Dec 1/);
  assert.match(reuseNote('return', { completed_at: '2026-12-01T15:00:00Z' }, day), /this booking's check-in of Tue, Dec 1/);
});

test('a reused reading needs no selfie; a new one still does', () => {
  const r = { ...emptyReading(), dash: { bucket: 'condition-photos', path: 'p' }, km: '45210', fuel: '75' };
  assert.match(readingProblem(r) ?? '', /selfie/);
  assert.equal(readingProblem({ ...r, reused: true }), null);
  const sent = { odometer_km: '45210', fuel_pct: '75', photos: [{ angle: 'dashboard' }] };
  assert.match(serverReadingProblem(sent) ?? '', /selfie/);
  assert.equal(serverReadingProblem({ ...sent, reused: true }), null);
  // reused still needs photos and the readings, but none has to be tagged as the dashboard
  assert.match(serverReadingProblem({ ...sent, photos: [], reused: true }) ?? '', /dashboard/);
  assert.equal(serverReadingProblem({ ...sent, photos: [{ angle: null }], reused: true }), null);
  assert.equal(readingProblem({ ...r, dash: null, reused: true }), null);
  assert.match(serverReadingProblem({ ...sent, photos: [{ angle: null }] }) ?? '', /dashboard/);
  assert.match(serverReadingProblem({ ...sent, photos: [{ angle: null }], reused: true, odometer_km: '' }) ?? '', /odometer/);
});

test('matchShots fills each fixed shot from the same shot, never close-ups or other photos', () => {
  const p = (shot: string, path: string) => ({ bucket: 'condition-photos', path, shot, angle: null });
  const m = matchShots([{ seq: 1, shot: 'front' }, { seq: 2, shot: 'rear' }, { seq: 3, shot: 'damage_closeup' }, { seq: 4, shot: 'front' }],
    [p('front', 'a'), p('other', 'b'), p('front', 'c')]);
  assert.deepEqual(m.map((x) => [x.seq, x.photo.path]), [[1, 'a'], [4, 'c']]);
});

test('the app preview says a check-in is already in, and only the preview', () => {
  const src = { found: false, held: 'review' as const };
  assert.deepEqual(heldPreview(src, true, true), { ok: true, held: 'review' });
  assert.equal(heldPreview(src, true, false), null);
  assert.equal(heldPreview(src, false, true), null);
  assert.equal(heldPreview({ found: false }, true, true), null);
});
