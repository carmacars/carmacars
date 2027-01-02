import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeupSeq, nextDamage, clockProblem, elapsed, emptyDraft, firstProblem, reportPayload, sections, type Draft, type JobFacts } from './field.ts';
import { createPhotoQueue, TOO_OLD, type QueuedPhoto, type Saves, type Sent } from './photo-queue.ts';
import { finishSave, pathOf, sendDocument } from './photo-finish.ts';
import { createSaved, mayKeep, type Cipher, type SavedFiles } from './saved.ts';
import { mapsTo, parkedOf } from './trip.ts';
import { heldMessage, holdsSales, homeTab, portalPath, tabsFor, staffTabs } from './roles.ts';
import type { Roles } from '../shared.ts';

const pickup: JobFacts = { kind: 'pickup', unattended: false, detailsLater: false, odometerOutKm: null };
const ret: JobFacts = { kind: 'return', unattended: false, detailsLater: false, odometerOutKm: 42_000 };
const done = (o: Partial<Draft> = {}): Draft => ({ ...emptyDraft(), odometer_km: '42,180', fuel_pct: 88, keys_count: 2, cleanliness: 'clean', licence_seen: true, card_seen: true,
  renter_signature_ref: 'bookings/b/pickup/signature_renter-1.png', staff_signature_ref: 'bookings/b/pickup/signature_staff-1.png', photos: 1, ...o });

test('handover: a pickup needs photos in any order, the readings, the licence and card checks, and both signatures', () => {
  const start = sections(pickup, emptyDraft());
  assert.deepEqual(start.map((s) => [s.key, s.done]), [['photos', false], ['readings', false], ['damage', true], ['checks', false], ['signatures', false]]);
  assert.equal(firstProblem(pickup, emptyDraft()), 'Add photos of the car.');
  assert.equal(firstProblem(pickup, done()), null);
  assert.equal(firstProblem(pickup, done({ photos: 0 })), 'Add photos of the car.');
  assert.equal(firstProblem(pickup, done({ odometer_km: '42.5' })), 'Enter the odometer in whole kilometres.');
  assert.equal(firstProblem(pickup, done({ fuel_pct: null })), 'Pick the fuel level.');
  assert.equal(firstProblem(pickup, done({ licence_seen: false })), 'Check the driver\'s licence.');
  assert.equal(firstProblem(pickup, done({ renter_signature_ref: null })), 'The renter signs.');
  assert.equal(firstProblem(pickup, done({ staff_signature_ref: null })), 'Sign as CarmaCars staff.');
});

test('handover: a booking with no card asks for no look at a card', () => {
  assert.ok(sections(pickup, done({ card_seen: false })).some((s) => s.problems.includes('Check the card.')));
  assert.equal(sections({ ...pickup, noCard: true }, done({ card_seen: false })).some((s) => s.problems.includes('Check the card.')), false);
});
test('handover: an unattended pickup asks for no renter signature and no licence check', () => {
  const j = { ...pickup, unattended: true };
  assert.equal(sections(j, emptyDraft()).some((s) => s.key === 'checks'), false);
  assert.equal(firstProblem(j, done({ renter_signature_ref: null, licence_seen: false, card_seen: false })), null);
  assert.equal(reportPayload(j, done()).renter_present, false);
});

test('handover: a return checks the odometer against the pickup, and takes "would not sign" with a reason', () => {
  assert.equal(firstProblem(ret, done({ odometer_km: '41900' })), 'The odometer is lower than at pickup (42,000 km). Check it.');
  assert.equal(firstProblem(ret, done({ renter_signature_ref: null })), 'The renter signs, or say why not.');
  assert.equal(firstProblem(ret, done({ renter_signature_ref: null, renter_declined_to_sign: true, renter_decline_reason: ' ' })), 'The renter signs, or say why not.');
  assert.equal(firstProblem(ret, done({ renter_signature_ref: null, renter_declined_to_sign: true, renter_decline_reason: 'Left before the walk-around' })), null);
  assert.equal(firstProblem(ret, done({ renter_signature_ref: null, renter_present: false })), null);
});

test('handover: damage needs where and what; what is sent has numbers, no blanks', () => {
  const dmg = { label: '', location: 'rear bumper', description: '', kind: 'scratch', size_cm: 4, position: null, is_new: true };
  assert.equal(firstProblem(ret, done({ damages: [dmg] })), 'Damage 1: say where it is and describe it.');
  // the server takes no new damage without its close-up; the damage's own name never changes with its words
  const d1 = { ...dmg, label: nextDamage([]), description: 'scratch' };
  assert.equal(firstProblem(ret, done({ damages: [d1] })), 'Damage 1: photograph it.'); assert.equal(firstProblem(ret, done({ damages: [d1], closeups: ['D1'] })), null);
  assert.equal(firstProblem(ret, done({ damages: [{ ...d1, is_new: false }] })), null); assert.deepEqual([nextDamage([{ label: 'D1' }, { label: 'D3' }]), closeupSeq('D1')], ['D4', 20]);
  const p = reportPayload(pickup, done({ damages: [{ ...dmg, description: '4 cm scratch, left of the plate' }], notes: '  ' }));
  assert.equal(p.odometer_km, 42180);
  assert.equal(p.fuel_or_charge_ok, true);
  assert.equal('notes' in p, false);
  assert.equal((p.damages as unknown[]).length, 1);
  assert.equal(reportPayload(pickup, done({ fuel_pct: 50 })).fuel_or_charge_ok, false);
  assert.equal('fuel_or_charge_ok' in reportPayload(ret, done()), false);
  assert.equal('return_confirmed' in reportPayload(ret, done()), false);
  assert.equal(reportPayload(ret, done(), true).return_confirmed, true, 'REQ-1546: the tick that answers an early or late return');
  assert.equal('return_confirmed' in reportPayload(pickup, done(), true), false);
});

test('handover: an interrupted job opens where it was left (the server\'s report fills the draft)', () => {
  const d = emptyDraft({ odometer_km: 42180, fuel_pct: 75, keys_count: 2, cleanliness: 'clean', photos: [{ shot: 'other' }, { shot: 'other' }, { shot: 'damage_closeup' }], damages: [{ location: 'hood', description: 'chip' }] }, { odometer_km: 1, fuel_pct: 1 });
  assert.equal(d.odometer_km, '42180');
  assert.equal(d.photos, 2, 'a close-up of damage is not one of them');
  assert.equal(d.damages[0]!.kind, 'other');
  assert.equal(emptyDraft(null, { odometer_km: 42000, fuel_pct: 100 }).odometer_km, '42000');
});

test('clock: the phone\'s location, or the reason it cannot give it', () => {
  assert.equal(clockProblem({ lat: 43.65, lng: -79.38, accuracy: 12, located_at: '2026-11-20T14:00:00Z' }, ''), null);
  assert.equal(clockProblem(null, 'no'), 'Location is off. Turn it on, or say why this phone cannot share it.');
  assert.equal(clockProblem(null, 'Underground garage, no signal'), null);
  assert.equal(elapsed('2026-11-20T14:00:00Z', Date.parse('2026-11-20T16:05:30Z')), '2 h 05 min');
});

// ---------------------------------------------------------------- roles
const roles = (o: Partial<Roles> = {}): Roles => ({ admin: false, va: null, field: false, owner: false, renter: false, investor: false, staff: false, two_step_required: false, name: null, ...o });
test('tabs: one app for every role, each person sees what their account holds', () => {
  assert.deepEqual(tabsFor(null), ['home', 'explore', 'more', 'profile']);
  assert.deepEqual(tabsFor(roles({ admin: true, staff: true, owner: true })), ['todo', 'bookings', 'fleet', 'inbox', 'more']);
  assert.deepEqual(tabsFor(roles({ renter: true })), ['home', 'explore', 'trips', 'rewards', 'profile']);
  assert.deepEqual(tabsFor(roles()), ['home', 'explore', 'trips', 'rewards', 'profile']);
  // REQ-1132: owners get Earnings, Cars, Messages, Rewards
  assert.deepEqual(tabsFor(roles({ owner: true })), ['owner', 'ocars', 'inbox', 'rewards', 'profile']);
  // REQ-844: staff tabs are the website staff top bar of their function (features/top-bar/links.ts), then More
  assert.deepEqual(tabsFor(roles({ field: true, staff: true })), ['w1', 'w2', 'w3', 'w4', 'more']);
  assert.deepEqual(staffTabs(roles({ field: true, staff: true })).map((l) => l.href), ['/staff/field', '/staff/field/camera', '/staff/field/check-in', '/staff/field/shifts']);
  assert.deepEqual(tabsFor(roles({ va: 'sales', staff: true, va_functions: ['sales'] })), ['w1', 'w2', 'w3', 'w4', 'more']);
  assert.deepEqual(staffTabs(roles({ va: 'finance', staff: true, va_functions: ['finance'] })).map((l) => l.label), ['To do', 'Money', 'Insurance', 'Owners']);
  assert.deepEqual(tabsFor(roles({ owner: true, renter: true })), ['owner', 'ocars', 'trips', 'rewards', 'profile']);
  // REQ-844: an investor has the Investments tab, first when they hold nothing else; with My cars it sits after it
  assert.deepEqual(tabsFor(roles({ investor: true })), ['investor', 'imodel', 'idocs', 'iupdates', 'profile']);
  assert.deepEqual(tabsFor(roles({ investor: true, owner: true, renter: true })), ['owner', 'ocars', 'investor', 'trips', 'profile']);
  // REQ-1131: the investor portal picked on Choose a portal shows the investor menu, never the public car search
  assert.deepEqual(tabsFor(roles({ investor: true, owner: true, renter: true }), 'investor'), ['investor', 'imodel', 'idocs', 'iupdates', 'profile']);
  assert.equal(homeTab(roles({ investor: true })), 'investor');
  assert.equal(homeTab(roles({ field: true, staff: true })), 'w1');
  assert.equal(homeTab(roles({ renter: true })), 'home');
});
test('tabs: Finance and Fleet staff have no leads; staff who are held get their portal home only and are told why', () => {
  assert.equal(holdsSales(roles({ va: 'finance', staff: true, va_functions: ['finance', 'fleet'] })), false);
  assert.equal(holdsSales(roles({ va: 'finance', staff: true, va_functions: ['finance', 'cs'] })), true);
  // held staff: their portal home only, which takes them to their next onboarding step
  assert.deepEqual(tabsFor(roles({ field: true, staff: true, onboarding_locked: true })), ['w1', 'more']);
  assert.deepEqual(staffTabs(roles({ va: 'cs', staff: true, academy_locked: true })).map((l) => l.href), ['/staff']);
  assert.match(heldMessage(roles({ field: true, staff: true, onboarding_locked: true }))!, /onboarding/);
  assert.match(heldMessage(roles({ field: true, staff: true, inactive_locked: true }))!, /locked/);
  assert.equal(heldMessage(roles({ renter: true })), null);
});
test('the long tail opens on the site: the Admin portal for an Admin, the staff portal for staff, none for a renter or an investor', () => {
  assert.equal(portalPath(roles({ admin: true, staff: true })), '/admin');
  assert.equal(portalPath(roles({ va: 'finance', staff: true })), '/staff');
  assert.equal(portalPath(roles({ investor: true })), null);
  assert.equal(portalPath(roles({ renter: true })), null);
});

// ---------------------------------------------------------------- no signal (REQ-1321)
const flush = () => new Promise((r) => setTimeout(r, 0));
const until = async (ok: () => boolean) => { for (let i = 0; i < 50 && !ok(); i++) await flush(); assert.ok(ok()); };

test('REQ-1321: a photo taken with no signal waits, survives a restart and is sent once; a retake replaces it', async () => {
  const disk: { list: QueuedPhoto[]; gone: string[] } = { list: [], gone: [] };
  const sent: string[] = []; let online = false;
  const make = () => createPhotoQueue({ load: async () => structuredClone(disk.list), save: (x) => { disk.list = structuredClone(x); }, drop: (f) => { disk.gone.push(f); },
    send: async (x): Promise<Sent> => { if (!online) return { ok: false, code: 'offline', message: 'No connection.' }; sent.push(x.file); return { ok: true, key: `k/${x.file}` }; } });
  const photo = (file: string, shot = 'front', seq = 1) => ({ job: 'j1', seq, shot, mode: 'photo' as const, file, type: 'image/jpeg', fields: {} });
  const a = make(); a.as('u1');
  a.add(photo('one.jpg')); await until(() => a.waiting('j1')[0]?.state === 'failed');
  a.add(photo('two.jpg')); a.add(photo('three.jpg', 'rear', 2));
  assert.deepEqual(disk.gone, ['one.jpg'], 'the photo that was taken again is dropped');
  assert.equal(a.has('j1', 'front', 1), true); assert.equal(a.arrived('j1', 'front', 1), false);
  // the app is closed and opened again, first by somebody else on the same phone
  const b = make(); b.as('u2'); await b.load(); online = true; await b.run();
  assert.deepEqual(sent, [], 'never sent as another person'); assert.equal(b.waiting().length, 0);
  b.as('u1'); await until(() => sent.length === 2);
  await until(() => disk.list.length === 0);
  assert.deepEqual(sent, ['two.jpg', 'three.jpg']); assert.equal(b.arrived('j1', 'front', 1), true);
  // REQ-1371: many of the car at once, in no set order: none replaces another, and they survive a restart too
  online = false; for (const f of ['x.jpg', 'y.jpg', 'z.jpg']) b.add({ ...photo(f, 'other', 0), mode: 'add' });
  assert.equal(b.waiting('j1').length, 3); assert.equal(disk.list.length, 3); await flush();
  online = true; await until(() => b.waiting('j1').some((x) => x.state === 'failed')); await b.run();
  assert.deepEqual(b.added('j1'), ['k/x.jpg', 'k/y.jpg', 'k/z.jpg']);
});

test('REQ-1321: a refused photo stops with the reason and does not hold the others; a signature answers when it arrives', async () => {
  let online = false; let saves: QueuedPhoto[] = [];
  const q = createPhotoQueue({ load: async () => [], save: (x) => { saves = x; }, drop: () => undefined,
    send: async (x): Promise<Sent> => (!online ? { ok: false, code: 'offline', message: '' } : x.shot === 'front' ? { ok: false, code: 'invalid', message: 'This job is closed.' } : { ok: true, key: `k/${x.shot}` }) });
  const p = (shot: string, seq: number) => ({ job: 'j', seq, shot, file: `${shot}.jpg`, type: 'image/jpeg', fields: {} });
  assert.equal((await q.addAndWait(p('signature_staff', 901))).ok, false, 'nobody signed in');
  q.as('u'); q.add({ ...p('front', 1), mode: 'photo' });
  const sig = q.addAndWait(p('signature_staff', 901));
  await until(() => q.waiting().some((x) => x.state === 'failed'));
  assert.equal(saves.some((x) => x.shot === 'signature_staff'), false, 'a signature nobody waits for is not kept');
  online = true; await q.run();
  assert.deepEqual(await sig, { ok: true, key: 'k/signature_staff' });
  assert.equal(q.waiting()[0]!.error, 'This job is closed.'); assert.equal(q.has('j', 'front', 1), false, 'it must be taken again');
  const again = q.addAndWait(p('signature_staff', 901)); q.as('other'); assert.equal((await again).ok, false, 'never waits for ever after a change of person');
  q.as('u'); q.remove(q.waiting()[0]!.id); assert.equal(q.waiting().length, 0);
});

test('REQ-1370: several files of one group are all kept; the save waits for every one and gets what arrived', async () => {
  let online = false; const calls: Array<[string, unknown]> = []; let disk: Saves = { finishes: [], arrived: [] };
  const q = createPhotoQueue({ load: async () => [], save: () => undefined, drop: () => undefined,
    send: async (x): Promise<Sent> => (!online ? { ok: false, code: 'offline', message: '' } : x.file === 'bad' ? { ok: false, code: 'refused', message: 'Not a photo.' } : { ok: true, key: `k/${x.file}` }),
    more: { load: async () => ({ finishes: [], arrived: [] }), save: (x) => { disk = structuredClone(x); },
      finish: (f, got) => finishSave(f, got, async (_kind, action, p) => { calls.push([action, p]); return { ok: true }; }) } });
  q.as('u');
  for (const file of ['a', 'b', 'bad']) q.add({ job: 'j', seq: 500, shot: 'tools', mode: 'photo', many: true, file, type: 'image/jpeg', fields: { tag: 'step:tools' } });
  assert.equal(q.waiting('j').length, 3, 'one does not take another\'s place');
  q.finishWhenSent('j', 'job-photos', { job: 'j', done: true, answers: {} });
  await until(() => q.waiting('j')[0]?.state === 'failed'); assert.equal(calls.length, 0);
  assert.equal(disk.finishes.length, 1, 'the save is kept on the phone');
  online = true; await q.run(); await until(() => !!q.waiting('j')[0]?.error);
  assert.equal(calls.length, 0, 'never saved while a file did not arrive');
  q.remove(q.waiting('j')[0]!.id); await until(() => !q.saveOf('j'));
  assert.deepEqual(calls.map((c) => c[0]), ['sfield.act', 'sfield.act']);
  assert.deepEqual((calls[0]![1] as { p: unknown }).p, { job: 'j', answers: { tools: { photos: ['k/a', 'k/b'] } } });
  assert.equal((calls[1]![1] as { action: string }).action, 'complete_job');
});

test('REQ-1370: a form saves with the photos that arrived; a refusal is said once and tried again only when asked', async () => {
  let refuse = true; let tries = 0; const calls: Array<[string, Record<string, unknown>]> = [];
  const q = createPhotoQueue({ load: async () => [], save: () => undefined, drop: () => undefined,
    send: async (x): Promise<Sent> => ({ ok: true, key: `k/${x.file}` }),
    more: { load: async () => ({ finishes: [], arrived: [] }), save: () => undefined,
      // an answer with no code is the website's own refusal
      finish: (f, got) => finishSave(f, got, async (_k, action, p) => { tries++; if (refuse) return { ok: false, message: 'The odometer is too low.' }; calls.push([action, p]); return { ok: true }; }) } });
  q.as('u');
  q.add({ job: 'g', seq: 0, shot: 'front', mode: 'photo', many: true, file: 'a', type: 'image/jpeg', fields: { tag: 't1' } });
  q.finishWhenSent('g', 'form', { call: 'route', action: 'trip.checkin', p: { km: 5, photos: [{ path: pathOf('t1') }, { path: pathOf('removed') }, { path: 'k/old' }] } });
  await until(() => !!q.saveOf('g')?.error); await q.run();
  assert.equal(tries, 1, 'not repeated by itself'); assert.equal(q.saveOf('g')!.error, 'The odometer is too low.');
  refuse = false; q.retry('g'); await until(() => !q.saveOf('g'));
  assert.deepEqual(calls, [['trip.checkin', { km: 5, photos: [{ path: 'k/a' }, { path: 'k/old' }] }]]);
  const f = (kind: string, args: object) => ({ group: 'g', who: 'u', kind, args: args as Record<string, unknown> });
  const got = ['m1', 'm2'].map((tag) => ({ group: 'g', who: 'u', tag, shot: '', seq: 0, key: `k/${tag}` }));
  const say = async (_k: string, action: string, p: Record<string, unknown>) => { calls.push([action, p]); return { ok: true }; };
  const selfie = await finishSave(f('form', { call: 'ops', action: 'x', p: { selfie: pathOf('removed') } }), got, say);
  assert.equal(selfie.ok, false, 'never saved without a photo it needs'); assert.equal(calls.length, 1);
  const more: Array<Record<string, unknown>> = [];
  await finishSave(f('accident-media', { number: 'N', incident: 'I', files: [pathOf('m1')] }), got, async (_k, _a, p) => { more.push(p as Record<string, unknown>); return { ok: true }; });
  assert.deepEqual(more.map((x) => 'save_key' in x), [false], 'a kept answer would leave out the photos added since');
  await finishSave(f('messages', { side: 'customer', action: 'send', p: {}, words: 'Here', files: ['m1', 'm2'], once: 'o', notEmailed: '' }), got, say);
  assert.deepEqual(calls.slice(1).map(([, c]) => { const p = c.p as Record<string, unknown>; return [p.body, p.file_id, p.once]; }), [['', 'k/m1', 'm1'], ['Here', 'k/m2', 'm2']]);
});

test('REQ-1370: a save never goes without a photo: not while files are being added, nor after one grew too old, nor because it was closed', async () => {
  const saved: string[][] = []; let refuse = false; const now = 100 * 86_400_000; const dropped: string[] = [];
  const old: QueuedPhoto = { id: 'o', who: 'u', job: 'old', seq: 0, shot: 'a', mode: 'photo', many: true, file: 'old.jpg', type: 'image/jpeg', fields: { tag: 'o' }, at: now - 15 * 86_400_000, state: 'waiting' };
  const q = createPhotoQueue({ now: () => now, load: async () => [old], save: () => undefined, drop: (f) => { dropped.push(f); },
    send: async (x): Promise<Sent> => (x.file === 'broken' ? { ok: false, code: 'busy', message: '' } : { ok: true, key: x.file }),
    more: { load: async () => ({ finishes: [{ group: 'old', who: 'u', kind: 'form', args: {} }], arrived: [] }), save: () => undefined,
      finish: async (_f, got) => { if (refuse) return { ok: false, code: 'refused', message: 'The odometer is too low.' }; saved.push(got.map((x) => x.key)); return { ok: true, key: '' }; } } });
  const put = (file: string, job = 'g') => q.add({ job, seq: 0, shot: 's', mode: 'photo', many: true, file, type: 'image/jpeg', fields: { tag: file } });
  q.as('u'); await q.load(); await flush();
  assert.equal(q.saveOf('old')!.error, TOO_OLD); assert.deepEqual([dropped, saved], [['old.jpg'], []]);
  // one the server fails on is tried again and does not hold the others
  put('broken', 'other'); await q.hold('g', async () => {
    put('a'); q.finishWhenSent('g', 'form', {}); await until(() => q.arrivedOf('g').length === 1); await flush();
    assert.deepEqual(saved, [], 'the second file is not in the queue yet'); put('b');
  });
  await until(() => saved.length === 1); assert.deepEqual(saved, [['a', 'b']]); assert.equal(q.went('g')!.n, 1);
  assert.equal(q.waiting('other')[0]!.error, undefined, 'a busy server is not a refusal');
  refuse = true; put('c'); q.finishWhenSent('g', 'form', {}); await until(() => !!q.saveOf('g')?.error);
  assert.equal(q.went('g')!.n, 1, 'not told as saved'); q.dropSave('g');
  assert.deepEqual([q.saveOf('g'), q.arrivedOf('g').map((x) => x.key)], [undefined, ['c']], 'closed: the form still has its photo');
});

test('REQ-1370: an owner\'s document whose record got no answer is recorded again, not stored twice; a refused file is said', async () => {
  let starts = 0; let lost = true; let status: number | null = 200; const kept: { ticket?: string } = {};
  const d = { start: async () => ({ ok: true as const, data: { url: '/u', headers: {}, ticket: `t${++starts}` } }), put: async () => status,
    done: async () => (lost ? { ok: false as const, code: 'offline', message: '' } : { ok: true as const, data: null }) };
  assert.equal((await sendDocument(d, kept)).ok, false); lost = false;
  assert.deepEqual([await sendDocument(d, kept), starts], [{ ok: true, key: 't1' }, 1]);
  const codeAt = async (s: number | null) => { status = s; const r = await sendDocument(d, {}); return r.ok ? 'ok' : r.code; };
  assert.deepEqual([await codeAt(null), await codeAt(503), await codeAt(413)], ['offline', 'busy', 'refused']);
});

test('REQ-1321: kept reads are sealed, one person\'s, a week old at most, and never the Admin\'s or money pages', async () => {
  const disk = new Map<string, Uint8Array>(); let key = 1; let t = 1_000_000;
  const files: SavedFiles = { read: async (n) => disk.get(n) ?? null, write: (n, b) => { disk.set(n, b); }, wipe: () => disk.clear() };
  const cipher: Cipher = { seal: async (x) => new TextEncoder().encode(`${key}|${Buffer.from(x).toString('base64')}`), forget: async () => { key++; },
    open: async (b) => { const [k, x] = new TextDecoder().decode(b).split('|'); if (Number(k) !== key) throw new Error('key'); return Buffer.from(x!, 'base64').toString(); } };
  const s = createSaved({ files, cipher, version: '1', now: () => t });
  s.as(null); await s.put('renter.home', { a: 1 }, s.turn()); assert.equal(disk.size, 0, 'nobody signed in, or previewing: nothing is kept');
  s.as('u1'); await s.put('renter.booking:CC-1', { n: 1 }, s.turn()); await s.put('screen:/admin/money', { n: 2 }, s.turn()); await s.put('screen:/staff/pay', { n: 3 }, s.turn());
  assert.equal(disk.size, 1); assert.deepEqual(await s.get('renter.booking:CC-1'), { at: 1_000_000, data: { n: 1 } });
  const asked = s.turn(); s.as('u2'); assert.equal(await s.get('renter.booking:CC-1'), null, 'another person');
  await s.put('renter.home', { a: 1 }, asked); assert.equal(disk.size, 1, 'an answer the last person asked for is not kept as the next one\'s');
  s.as('u1'); const newer = createSaved({ files, cipher, version: '2', now: () => t }); newer.as('u1'); assert.equal(await newer.get('renter.booking:CC-1'), null);
  t += 8 * 86_400_000; assert.equal(await s.get('renter.booking:CC-1'), null, 'a week old');
  const late = s.put('renter.home', { a: 1 }, s.turn()); await s.wipe(); await late; assert.equal(disk.size, 0, 'signed out while it was being sealed');
  for (const k of ['account:incident:', 'field.job:x', 'screen:/staff/field/jobs/a-1', 'screen:/staff/schedule?d=1']) assert.ok(mayKeep(k), k);
  for (const k of ['screen:/staff/fieldpay', 'screen:/staff', 'owner.money', 'link:pay:t', 'renter.pay:CC-1']) assert.equal(mayKeep(k), false, k);
});

test('REQ-1322: the parked spot: walking directions, and nothing from a broken note', () => {
  assert.equal(parkedOf(null), null); assert.equal(parkedOf('{"lat":"x"}'), null);
  const p = parkedOf('{"lat":43.65,"lng":-79.38,"at":"2026-12-24T15:00:00Z"}')!;
  assert.match(mapsTo(p, true), /^https:\/\/maps\.apple\.com\/\?daddr=43\.65,-79\.38/); assert.match(mapsTo(p, false), /destination=43\.65,-79\.38&travelmode=walking/);
});

test('REQ-1323: every native counterpart is kept under the name its website part has today', async () => {
  // Dec 24: the site renamed eight parts (REQ-1234) and the app drew nothing in their place: the owner invoice form, Sign my
  // agreement now, the countdown on Requests, Print, the recruit link
  const { readFileSync, readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { join } = await import('node:path');
  const ui = fileURLToPath(new URL('../ui', import.meta.url).href), web = fileURLToPath(new URL('../../../../web/src', import.meta.url).href);
  const gone: string[] = [];
  let seen = 0;
  for (const f of readdirSync(ui, { recursive: true }).map(String).filter((x) => /\.tsx?$/.test(x))) {
    for (const [, file, name] of readFileSync(join(ui, f), 'utf8').matchAll(/'((?:features|components|app)\/[^'#]+\.tsx?)#(\w+)'/g)) {
      seen++;
      let src = '';
      try { src = readFileSync(join(web, file!), 'utf8'); } catch { /* no such file: gone */ }
      if (!src || (name !== 'default' && !new RegExp(`export (async )?(function|const|class) ${name}\\b|export \\{[^}]*\\b${name}\\b`).test(src))) gone.push(`${file}#${name}`);
    }
  }
  assert.ok(seen > 300);
  assert.deepEqual(gone, []);
});
