import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxesForSave, decidePlate, type FoundPlate } from './plate-auto.ts';
import { autoShown, autoText } from './plate-auto-view.ts';
import { plateAuto, type WorkerDeps } from './worker.ts';
import { decodeImage, encodeJpeg, upright } from './showroom.ts';
import { blurPlates } from './r45.ts';
import { imageSize } from '../drive-import/image-size.ts';
import { embedMeta } from '../photos-meta/image-meta.ts';
import type { Rgba } from './subject-frame.ts';

// r41 (2530), REQ-1393: the automatic plate check: what our own finder answers, decided, covered and recorded.
const at = (x: number, y: number, w: number, h: number, score: number, sure = true): FoundPlate => ({ x, y, w, h, score, sure });

test('REQ-1393: every plate the finder is sure of is covered with room around it; one it is not sure of waits for a person', () => {
  const d = decidePlate([at(0.42, 0.7, 0.16, 0.06, 0.88), at(0.02, 0.6, 0.04, 0.02, 0.3)]);
  assert.equal(d.decision, 'cover'); assert.equal(d.confidence, 88); assert.equal(d.boxes.length, 2);
  assert.ok(d.boxes[0]!.x < 0.42 && d.boxes[0]!.x + d.boxes[0]!.w > 0.58 && d.boxes[0]!.y < 0.7 && d.boxes[0]!.y + d.boxes[0]!.h > 0.76);
  assert.equal(decidePlate([at(0.3, 0.3, 0.4, 0.2, 0.9, false)]).decision, 'unsure', 'a wide box with no car: a dashboard screen, or a plate close up');
  assert.equal(decidePlate([at(0.4, 0.7, 0.1, 0.05, 0.3)], 50).decision, 'unsure', 'under the setting');
  assert.equal(decidePlate([]).decision, 'not_visible');
  assert.deepEqual(boxesForSave([{ x: 0.123456, y: 0.98, w: 0.2, h: 0.1 }]), [{ x: 0.1235, y: 0.9, w: 0.2, h: 0.1 }]);
});

/** A photo with a plate: light, with dark characters made of bars that differ by seed. */
function plated(W: number, plateW: number, seed: number): { img: Rgba; box: { x: number; y: number; w: number; h: number } } {
  const H = Math.round(W * 0.75), pw = plateW, ph = Math.round(pw / 2), x0 = Math.round((W - pw) / 2), y0 = Math.round((H - ph) / 2);
  const d = new Uint8ClampedArray(W * H * 4).fill(90);
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const c = Math.floor((x / pw) * 7), fx = Math.floor((((x / pw) * 7) % 1) * 4), fy = Math.floor((y / ph) * 6);
    const ink = fx < 3 && fy > 0 && fy < 5 && ((((c + 1) * 7919 * seed) >> (fx + (fy - 1) * 3)) & 1) === 1;
    d.fill(ink ? 20 : 235, ((y0 + y) * W + x0 + x) * 4, ((y0 + y) * W + x0 + x) * 4 + 3);
  }
  return { img: { width: W, height: H, data: d }, box: { x: x0 / W, y: y0 / H, w: pw / W, h: ph / H } };
}
test('REQ-1393: covered, two different plates look the same, a small one or one that fills the photo', () => {
  for (const [W, pw] of [[400, 40], [800, 200], [1000, 800]] as const) {
    const a = plated(W, pw, 3), b = plated(W, pw, 11), diff = () => {
      let worst = 0;
      for (let y = Math.ceil(a.box.y * a.img.height); y < (a.box.y + a.box.h) * a.img.height; y++) for (let x = Math.ceil(a.box.x * W); x < (a.box.x + a.box.w) * W; x++) worst = Math.max(worst, Math.abs(a.img.data[(y * W + x) * 4]! - b.img.data[(y * W + x) * 4]!));
      return worst;
    };
    assert.ok(diff() > 200, 'the plates differ before');
    blurPlates(a.img, [a.box], { cap: false }); blurPlates(b.img, [b.box], { cap: false });
    assert.ok(diff() < 45, `${pw} px: ${diff()}`);
  }
});

function shop(find: WorkerDeps['findPlates']) {
  const photo = plated(400, 200, 3), bytes = encodeJpeg(photo.img, 90);
  const pub = new Map([['partners/v1/a.jpg', bytes]]), priv = new Map<string, Uint8Array>(), saved: Array<Record<string, unknown>> = [];
  const run = () => plateAuto({ findPlates: find ?? (async () => ({ plates: [at(photo.box.x, photo.box.y, photo.box.w, photo.box.h, 0.9)], model: 'own' })),
    plateAutoApply: async (p) => { saved.push(p); return { applied: true, previous: ['partners/v1/a.jpg'] }; },
    files: { getPublic: async (p) => pub.get(p) ?? null, putPublic: async (p, b) => { pub.set(p, b); }, removePublic: async (p) => { pub.delete(p); }, putPrivate: async (p, b) => { priv.set(p, b); }, removePrivate: async (p) => { priv.delete(p); } } },
  { id: 'abcdef01-0000', input: { plate: { photo_id: 'p1', vehicle_id: 'v1', source: 'partners/v1/a.jpg' } } });
  return { run, pub, priv, saved, bytes };
}
test('REQ-1393: the photo is covered under a new name, the photo as it was is kept privately and leaves the public files', async () => {
  const s = shop(undefined), r = await s.run();
  assert.equal(r.ok, true);
  assert.equal(s.saved[0]!.decision, 'covered');
  assert.deepEqual([...s.pub.keys()], [s.saved[0]!.processed_path]);
  assert.deepEqual(s.priv.get(String(s.saved[0]!.uncovered_path)), s.bytes, 'undo puts back the very same file');
});
test('REQ-1393: the finder down or not set up changes nothing: the photo stays and is asked again', async () => {
  for (const find of [async () => null, async () => { throw new Error('down'); }]) {
    const s = shop(find), r = await s.run();
    assert.equal((r as { output?: { plate_auto?: { decision?: string } } }).output?.plate_auto?.decision, 'deferred');
    assert.equal(s.saved.length, 0); assert.deepEqual([...s.pub.keys()], ['partners/v1/a.jpg']); assert.equal(s.priv.size, 0);
  }
});

test('REQ-1393: a phone photo stored on its side comes out upright, and its turn survives our own details', async () => {
  // 2 by 3, numbered 1 to 6: turned a quarter to the right, the left column read from the bottom is the first row
  const px = (n: number[], w: number): Rgba => ({ width: w, height: n.length / w, data: new Uint8ClampedArray(n.flatMap((v) => [v, v, v, 255])) });
  const got = (o: number) => { const u = upright(px([1, 2, 3, 4, 5, 6], 2), o); return [u.width, ...Array.from({ length: 6 }, (_, i) => u.data[i * 4])]; };
  assert.deepEqual(got(6), [3, 5, 3, 1, 6, 4, 2]);
  assert.deepEqual(got(8), [3, 2, 4, 6, 1, 3, 5]);
  assert.deepEqual(got(3), [2, 6, 5, 4, 3, 2, 1]);
  const side = encodeJpeg(plated(400, 100, 3).img, 90);
  const exif = new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const phone = new Uint8Array([...side.subarray(0, 2), ...exif, ...side.subarray(2)]);
  assert.equal(imageSize(phone)?.orientation, 6);
  const meta = { title: 'Car', description: 'A car', keywords: ['car'], creator: 'CarmaCars', rights: 'CarmaCars' };
  const once = embedMeta(phone, 'image/jpeg', meta);
  assert.equal(imageSize(once)?.orientation, 6);
  assert.deepEqual(embedMeta(once, 'image/jpeg', meta), once);
  const img = await decodeImage(once);
  assert.deepEqual([img?.width, img?.height], [300, 400]);
  assert.equal(imageSize(embedMeta(side, 'image/jpeg', meta))?.orientation, 1);
});

test('the review shows an automatic decision only while it is the photo\'s current one', () => {
  const auto = { who: 'auto', decision: 'covered' as const, confidence: 88, path: 'vehicles/x/a.jpg' };
  assert.equal(autoShown({ plate_status: 'covered', processed_path: 'vehicles/x/a.jpg', plate_auto: auto }), true);
  assert.equal(autoShown({ plate_status: 'covered', processed_path: 'vehicles/x/b.jpg', plate_auto: auto }), false, 'a person covered it again since');
  assert.equal(autoShown({ plate_status: 'covered', processed_path: 'vehicles/x/a.jpg', plate_auto: auto, plate_checked_by: 'u' }), false);
  assert.equal(autoShown({ plate_status: 'covered', processed_path: 'vehicles/x/a.jpg', plate_auto: { ...auto, undone: true } }), false);
  assert.equal(autoText(auto), 'Covered automatically (88% sure)');
  assert.equal(autoText({ who: 'auto', decision: 'not_visible', confidence: null }), 'No plate seen automatically');
  assert.equal(autoText(null), null);
});
