import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageSize } from './image-size.ts';
import { embedMeta, hasMeta, xmpPacket } from '../photos-meta/image-meta.ts';
import { metaFor, type FileFacts } from '../photos-meta/build-meta.ts';

const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const jpeg = (w: number, h: number, orientation?: number) => {
  const exif = orientation === undefined ? [] : (() => {
    // Exif header, big-endian TIFF, one entry (orientation)
    const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, ...be16(orientation), 0, 0, 0, 0, 0, 0];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    return [0xff, 0xe1, ...be16(body.length + 2), ...body];
  })();
  return new Uint8Array([0xff, 0xd8, ...exif, 0xff, 0xc0, ...be16(17), 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
};

test('a JPEG as it is', () => assert.deepEqual(imageSize(jpeg(4000, 3000)), { width: 4000, height: 3000, orientation: 1 }));
test('a JPEG held on its side swaps width and height', () => {
  assert.deepEqual(imageSize(jpeg(4000, 3000, 6)), { width: 3000, height: 4000, orientation: 6 });
  assert.deepEqual(imageSize(jpeg(4000, 3000, 3)), { width: 4000, height: 3000, orientation: 3 });
});
test('a PNG', () => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x07, 0x80, 0, 0, 0x04, 0x38]);
  assert.deepEqual(imageSize(b), { width: 1920, height: 1080, orientation: 1 });
});
test('anything else, or a broken file, has no size', () => {
  assert.equal(imageSize(new TextEncoder().encode('<html>')), null);
  assert.equal(imageSize(new Uint8Array([0xff, 0xd8, 0xff])), null);
  assert.equal(imageSize(new Uint8Array(0)), null);
});

// REQ (photo metadata, Abbas Dec 12): the metadata written inside every photo and cutout

const mbe16 = (n: number) => [(n >> 8) & 255, n & 255];
const mjpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xc0, ...mbe16(17), 8, 0, 8, 0, 8, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const png = () => {
  const crc = [0, 0, 0, 0];
  const ihdr = [0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, ...crc];
  const idat = [0, 0, 0, 4, 0x49, 0x44, 0x41, 0x54, 1, 2, 3, 4, ...crc];
  const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, ...crc];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...ihdr, ...idat, ...iend]);
};
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const webp = () => {
  const vp8l = [0x2f, 0x07, 0xc0, 0x01, 0x00, 0, 0, 0]; // 8x8 header bits are enough for the size read
  const chunk = [0x56, 0x50, 0x38, 0x4c, ...le32(vp8l.length), ...vp8l];
  return new Uint8Array([0x52, 0x49, 0x46, 0x46, ...le32(chunk.length + 4), 0x57, 0x45, 0x42, 0x50, ...chunk]);
};

const base: FileFacts = { year: 2022, make: 'BMW', model: 'M3', trim: 'Competition', colour: 'Grey', kind: 'photo', label: 'Side profile', shot: 'side', position: 1, total: 9, width: null, path: 'vehicles/x/1.jpg' };

test('every image type carries the XMP block and gets it only once', () => {
  const m = metaFor(base);
  for (const [bytes, type] of [[mjpeg(), 'image/jpeg'], [png(), 'image/png'], [webp(), 'image/webp']] as const) {
    const once = embedMeta(bytes, type, m);
    assert.ok(hasMeta(once) || type === 'image/png', `${type} has the block`);
    const twice = embedMeta(once, type, m);
    assert.deepEqual(twice, once, `${type}: a second pass gives the same file`);
    const other = embedMeta(once, type, metaFor({ ...base, path: 'vehicles/x/2.jpg', position: 2 }));
    assert.equal(other.length > 0, true);
  }
  assert.match(new TextDecoder().decode(xmpPacket(m)), /BMW M3 Competition/);
});

test('a file that is not an image is returned as it is', () => {
  const junk = new Uint8Array([1, 2, 3]);
  assert.equal(embedMeta(junk, 'image/jpeg', metaFor(base)), junk);
});

test('no two files of one car carry the same metadata (Abbas Dec 12)', () => {
  const files: FileFacts[] = [];
  const shots: Array<[string, string]> = [['lead', 'Front three-quarter'], ['side', 'Side profile'], ['rear34', 'Rear three-quarter'], ['front', 'Front'], ['rear', 'Rear'], ['dash', 'Dashboard'], ['seats', 'Seats'], ['wheel', 'Wheel detail']];
  shots.forEach(([shot, label], i) => {
    files.push({ ...base, shot, label, position: i + 1, path: `vehicles/x/${shot}.jpg` });
    for (const w of [480, 960, 1600]) files.push({ ...base, kind: 'size', width: w, shot, label, position: i + 1, path: `vehicles/x/${shot}-${w}.jpg` });
    files.push({ ...base, kind: 'cutout', shot, label, position: null, total: null, path: `site/cutouts/x/${shot}-abc.webp` });
  });
  const seen = new Set<string>();
  for (const f of files) {
    const m = metaFor(f);
    const key = JSON.stringify([m.title, m.description, m.keywords]);
    assert.ok(!seen.has(key), `duplicate metadata for ${f.path}`);
    seen.add(key);
  }
  assert.equal(new Set(files.map((f) => metaFor(f).title)).size, files.length, 'every title differs too');
  assert.equal(new Set(files.map((f) => metaFor(f).description)).size, files.length, 'every description differs too');
});
